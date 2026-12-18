// .bldr.ts — the service-tests fixture: the tiny workspace member that
// bldr-service's integration suite (github.com/bldr-project/service-tests,
// `src/fixtures/sources.ts`) builds and deploys in its run's organization.
// Every target builds in seconds and has no effect outside the build.
//
//   <member>/hello    one pod on a small cache volume: it writes log lines,
//                     counts its runs in the volume and leaves `/out`
//   <member>/unit     a test target with one passing case
//   <member>/coverage a coverage report of one file, three of its four
//                     lines covered
//   <member>/slow     one pod that writes 200 log lines at once and then
//                     one a second for two minutes: a step that is still
//                     running when somebody looks, with a log longer than
//                     a window. No other target needs it.
//   <member>/deploy   a deployment that does nothing (`local.wait`, 0 s)
//   <member>/serve    a runnable: one service that writes a line every five
//                     seconds, with no port and no network, for an
//                     environment to keep running
//   <member>/pipeline the pipeline `fixture`: no triggers, one stage `it-stage`
//                     deploying `deploy` into the environment `it-stage`,
//                     under the pipeline lock `it-stage`, with one stage
//                     test `smoke` that does nothing either
//
//
// Two workspace options make one build differ from another, each a word of
// lower-case letters, digits and dashes:
//
//   fixtureGreeting   what `hello` writes to `/out/hello.txt` (default
//                     `hello`): another word gives another output
//   fixtureSlowRun    a word `slow` prints first (default `0`): another word
//                     is another step, which runs instead of being reused
//   fixtureDeploy     what `deploy`, the stage's deployment, does: `pass` (the
//                     default) at once, `wait` ten minutes before it passes,
//                     `fail` at once (its wait refuses an option it does not
//                     know)
//   fixtureSmoke      what the stage test `smoke` does, in the same words
//   fixtureOrgLock    the name of an organization lock the stage and its
//                     test take too (default: none), which a person can hold
//                     by hand
//   fixtureWindow     the stage's time window (default: none): `closed`, one
//                     that never opens; `MM-DD`, one that opens on that day
//                     every year, which a person can override until then
//   fixtureApprove    `on`: a version that passes the stage is approved in
//                     its environment (default: none), so a rollback there
//                     has a version to go back to
//
// The build needs the members `bldr` (the build API), `debian-trixie` (an
// image) and this repository.

import {
    ApprovePipelineEffect,
    CacheVolume,
    ContainerImage,
    Coverage,
    DatesPipelineCondition,
    Deployment,
    Duration,
    FlowSequence,
    Lock,
    type LockUse,
    MiB,
    Pipeline,
    Report,
    Runnable,
    Stage,
    StageTest,
    workspaceOption,
} from "bldr";
import debian from "debian-trixie";

/** The option `name` as a word safe in a script, `fallback` when unset. */
function wordOption(name: string, fallback: string): string {
    const word = workspaceOption(name) ?? fallback;
    if (!/^[a-z0-9-]{1,40}$/.test(word))
        throw new Error(`the option ${name} is ${JSON.stringify(word)}, not a word of a-z, 0-9 and -`);
    return word;
}

/** Where the coverage report says the fixture's source is. */
const COVERED_ROOT = "/src";

const runs = new CacheVolume({ scope, name: "runs" });
const image = new ContainerImage({ member: debian, arch: "amd64" });

/** What each of the fixture's pods declares: within a build node's
 *  per-execution grant (half a core and 256 MiB), so the node's resource
 *  gate puts it in its small lane, which never waits behind a large pod
 *  queued for memory. Above it, the pods of a run that tests a running step
 *  wait behind any multi-GiB pod on the node. */
const SMALL_POD = { cpus: 0.5, memory: 128 * MiB };

const pod = image
    .pod({ scope, resources: { ...SMALL_POD, timeout: Duration.minutes(2) } })
    .cache(runs, "/cache")
    .run(`
        set -eu
        echo "fixture: hello from the pod"
        n=$(( $(cat /cache/runs 2>/dev/null || echo 0) + 1 ))
        echo "$n" > /cache/runs
        echo "fixture: run $n on this cache volume"
        mkdir -p /out
        echo ${wordOption("fixtureGreeting", "hello")} > /out/hello.txt
        cat > /out/lcov.info <<'LCOV'
TN:
SF:${COVERED_ROOT}/.bldr.ts
FN:1,fixture
FNDA:1,fixture
FNF:1
FNH:1
DA:1,1
DA:2,1
DA:3,0
DA:4,1
LF:4
LH:3
end_of_record
LCOV
        cat > /out/results.json <<'JSON'
{"testResults":[{"name":"fixture","status":"passed","assertionResults":[{"title":"the fixture passes","fullName":"the fixture passes","ancestorTitles":[],"status":"passed"}]}]}
JSON
        echo "fixture: done"
    `);

const out = pod.capture({ path: "/out" });

scope.addOutputDirectory("hello", out);
scope.addTest("unit", new Report({ scope, source: out, format: "jest", paths: "results.json" }));
scope.addCoverage(
    "coverage",
    new Coverage({
        scope,
        source: out,
        format: "lcov",
        paths: "lcov.info",
        mappings: [{ prefix: COVERED_ROOT, member: member.name }],
    }),
);

/** How many lines `slow` writes at once, and how many more, one a second. */
const SLOW_BURST_LINES = 200;
const SLOW_PACED_LINES = 120;

const slow = image
    .pod({ scope, resources: { ...SMALL_POD, timeout: Duration.seconds(2 * SLOW_PACED_LINES + 60) } })
    .run(`
        set -eu
        echo "fixture: slow run ${wordOption("fixtureSlowRun", "0")}"
        i=1
        while [ $i -le ${SLOW_BURST_LINES} ]; do echo "fixture: line $i"; i=$((i+1)); done
        while [ $i -le ${SLOW_BURST_LINES + SLOW_PACED_LINES} ]; do
            sleep 1
            echo "fixture: line $i"
            i=$((i+1))
        done
        mkdir -p /out
        echo slow > /out/slow.txt
        echo "fixture: slow done"
    `);
scope.addOutputDirectory("slow", slow.capture({ path: "/out" }));
/** How long a step waits in `wait` mode: long enough to be seen running,
 *  aborted or cancelled by hand. */
const WAIT_SECS = 600;

/**
 * A deployment that does nothing, as the option `option` says: `pass` (the
 * default) at once; `wait` after {@link WAIT_SECS}; `fail` at once, the wait
 * given an option it does not know, which it refuses before it starts,
 * naming the option (no deployment function fails without running
 * something, and the fixture runs nothing).
 */
function noOp(option: string): Deployment {
    const mode = workspaceOption(option) ?? "pass";
    const wait = (options: Record<string, unknown>) =>
        new Deployment({ function: "deployment/local.wait/v0.0.0", options });
    switch (mode) {
        case "pass":
            return wait({ seconds: 0 });
        case "wait":
            return wait({ seconds: WAIT_SECS });
        case "fail":
            return wait({ seconds: 0, [`${option}Fails`]: true });
        default:
            throw new Error(`the option ${option} is ${JSON.stringify(mode)}, not pass, wait or fail`);
    }
}

/** `deploy`, and what the stage deploys (`fixtureDeploy`). */
const deploy = noOp("fixtureDeploy");
scope.addDeployment("deploy", deploy);

/** What the stage passing sets off: nothing, or with `fixtureApprove=on`
 *  the approval of its version in its environment, which a rollback there
 *  goes back to by default. */
function stageApproval(): { onSuccess?: ApprovePipelineEffect[] } {
    const approve = workspaceOption("fixtureApprove");
    if (approve === undefined) return {};
    if (approve !== "on") throw new Error(`the option fixtureApprove is ${JSON.stringify(approve)}, not on`);
    return { onSuccess: [new ApprovePipelineEffect({ stage: "it-stage" })] };
}

/** The stage's time windows: none; with `fixtureWindow=closed` one that
 *  holds only on a day long past, so the stage waits for it for good; with
 *  `fixtureWindow=<MM-DD>` one that holds on that day of every year, so a
 *  version waits until then unless a person overrides the window. */
function stageConditions(): { conditions?: DatesPipelineCondition[] } {
    const window = workspaceOption("fixtureWindow");
    if (window === undefined) return {};
    if (window === "closed")
        return { conditions: [new DatesPipelineCondition({ from: "2000-01-01", to: "2000-01-01" })] };
    if (/^[0-9]{2}-[0-9]{2}$/.test(window))
        return { conditions: [new DatesPipelineCondition({ from: window, to: window })] };
    throw new Error(`the option fixtureWindow is ${JSON.stringify(window)}, not closed or a day MM-DD`);
}

/** With `fixtureOrgLock=<name>`, the organization's lock of that name, which
 *  the stage's deployment and its test both take: a person holding it by
 *  hand makes the stage wait, and a test of one version that runs holding it
 *  makes the next version's deployment wait. */
function orgLock(): LockUse[] {
    const org = workspaceOption("fixtureOrgLock");
    if (org === undefined) return [];
    return [new Lock({ name: wordOption("fixtureOrgLock", org), scope: "organization" }).exclusive()];
}

/** The locks the stage test takes: the organization's lock, if any. */
function smokeLocks(): { locks?: LockUse[] } {
    const locks = orgLock();
    return locks.length === 0 ? {} : { locks };
}

/** The locks the stage takes: its own, and the organization's lock. */
function stageLocks(): LockUse[] {
    return [new Lock({ name: "it-stage", scope: "pipeline" }).exclusive(), ...orgLock()];
}

scope.addRunnable(
    "serve",
    new Runnable({
        services: {
            serve: {
                image,
                command: ["sh", "-c", "while :; do echo 'fixture: serving'; sleep 5; done"],
            },
        },
    }),
);

scope.addPipelineTarget(
    "pipeline",
    new Pipeline({
        name: "fixture",
        flow: new FlowSequence({
            items: [
                new Stage({
                    name: "it-stage",
                    environment: "it-stage",
                    deployment: deploy,
                    tests: new StageTest({ name: "smoke", deployment: noOp("fixtureSmoke"), ...smokeLocks() }),
                    locks: stageLocks(),
                    ...stageConditions(),
                    ...stageApproval(),
                }),
            ],
        }),
    }),
);
