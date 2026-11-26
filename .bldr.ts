// .bldr.ts — the service-tests fixture: the tiny workspace member that
// bldr-service's integration suite (github.com/bldr-project/service-tests,
// `src/fixtures/sources.ts`) builds and deploys in its run's organization.
// Every target builds in seconds and has no effect outside the build.
//
//   <member>/hello    one pod on a small cache volume: it writes log lines,
//                     counts its runs in the volume and leaves `/out`
//   <member>/unit     a test target with one passing case
//   <member>/deploy   a deployment that does nothing (`local.wait`, 0 s)
//   <member>/pipeline the pipeline `fixture`: no triggers, one stage `it-stage`
//                     deploying `deploy` into the environment `it-stage`,
//                     under the pipeline lock `it-stage`, with one stage
//                     test `smoke` that does nothing either
//
// The build needs the members `bldr` (the build API), `debian-trixie` (an
// image) and this repository.

import {
    CacheVolume,
    ContainerImage,
    Deployment,
    FlowSequence,
    Lock,
    MiB,
    Pipeline,
    Report,
    Stage,
    StageTest,
} from "bldr";
import debian from "debian-trixie";

const runs = new CacheVolume({ scope, name: "runs" });

const pod = new ContainerImage({ member: debian, arch: "amd64" })
    .pod({ scope, resources: { cpus: 1, memory: 128 * MiB, timeoutSecs: 120 } })
    .cache(runs, "/cache")
    .run(`
        set -eu
        echo "fixture: hello from the pod"
        n=$(( $(cat /cache/runs 2>/dev/null || echo 0) + 1 ))
        echo "$n" > /cache/runs
        echo "fixture: run $n on this cache volume"
        mkdir -p /out
        echo hello > /out/hello.txt
        cat > /out/results.json <<'JSON'
{"testResults":[{"name":"fixture","status":"passed","assertionResults":[{"title":"the fixture passes","fullName":"the fixture passes","ancestorTitles":[],"status":"passed"}]}]}
JSON
        echo "fixture: done"
    `);

const out = pod.capture({ path: "/out" });

scope.addOutputDirectory("hello", out);
scope.addTest("unit", new Report({ scope, source: out, format: "jest", paths: "results.json" }));
const deploy = new Deployment({ function: "deployment/local.wait/v0.0.0", options: { seconds: 0 } });
scope.addDeployment("deploy", deploy);

const stageLock = new Lock({ name: "it-stage", scope: "pipeline" });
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
                    tests: new StageTest({ name: "smoke", deployment: deploy }),
                    locks: [stageLock.exclusive()],
                }),
            ],
        }),
    }),
);
