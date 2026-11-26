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
| `<member>/deploy` | a deployment that does nothing (`deployment/local.wait`, 0 s) |
| `<member>/pipeline` | the pipeline `fixture`: no triggers, one stage `it-stage` deploying `deploy` into the environment `it-stage` under the pipeline lock `it-stage`, with a stage test `smoke` that does nothing |

A build of it needs the members `bldr` (the build API), `debian-trixie`
(an image, e.g. `docker.io/library/debian:trixie-slim`) and this
repository. The suite's `src/fixtures/sources.ts` says which members a run
builds with.

Keep it tiny: every run of the suite may build it.
