# service-tests-fixture

The workspace member bldr-service's integration suite
([service-tests](https://github.com/bldr-project/service-tests)) builds and
deploys in the organization each run makes. It is public so that a fresh
organization can clone it over HTTPS with no credentials.

Its targets (`.bldr.ts`) build in seconds and have no effect outside the
build:

| target | what |
|---|---|
| `<member>/hello` | a pod on a small cache volume `runs`: log lines, a run count in the volume, `/out/hello.txt` |
| `<member>/unit` | a test target with one passing case |
| `<member>/coverage` | a coverage report of one file, three of its four lines covered |
| `<member>/slow` | a pod that writes 200 log lines at once, then one a second for two minutes: a running step with a long log, for whoever asks for it by name |
| `<member>/serve` | a runnable: one service writing a line every five seconds, no port, no network |
| `<member>/deploy` | a deployment that does nothing (`deployment/local.wait`, 0 s) |
| `<member>/pipeline` | the pipeline `fixture`: no triggers, one stage `it-stage` deploying `deploy` into the environment `it-stage` under the pipeline lock `it-stage`, with a stage test `smoke` that does nothing |

A build of it needs the members `bldr` (the build API), `debian-trixie`
(an image, e.g. `docker.io/library/debian:trixie-slim`) and this
repository. The suite's `src/fixtures/sources.ts` says which members a run
builds with.

Workspace options make one build differ from another: `fixtureGreeting` is
what `hello` writes to `/out/hello.txt`; `fixtureSlowRun` is a word `slow`
prints first, so a build that sets a new one runs the pod again;
`fixtureDeploy` makes `deploy`, which the stage deploys too, and
`fixtureSmoke` the pipeline's stage test `smoke`, pass at once (`pass`, the
default), wait ten minutes (`wait`) or fail (`fail`); 
`fixtureOrgLock=<name>` has the stage and its test take the organization
lock of that name too, which a person can hold by hand; and `fixtureWindow` gives the stage a
time window: `closed` never opens, and a day `MM-DD` opens on that day every
year, which a person can override until then; and
`fixtureApprove=on` approves a version that passes the stage, so a rollback
there has a version to go back to.

The console's UI suite
([service-ui-tests](https://github.com/bldr-project/service-ui-tests))
builds it too.

Keep it tiny: every run of either suite may build it, and neither names
`slow` among the targets of its run's build.
