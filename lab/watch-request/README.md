# Can a wrapper leave out the listener?

[The caller](caller.fab) wants a rehearsal for request 41, then a normal watch for 42. [The wrapper](watch_request.fab) passes the request number to `watch`. It doesn't know about the sandbox or repeat `use @changes`.

```fab
from . use local_listener, watch_request

local_listener as sandbox
watch_request --request 41 with { changes: @sandbox } as trial
watch_request --request 42 as normal
```

```fab
from . use watch

args --request
watch --request $request as w
```

Run `sh packages/fabsh/run` from the repo root for the ordinary tests, including the [file replay](example.test.mjs). Add `--watch-request` to challenge the checks. Node 26 and pnpm 12. [Promise, prior work and prediction](prediction.md).

## What's real?

The packed `@kalfa/fabsh` reader reads both files. The [study](study.ts) uses its parsed lines to check the connections. A TypeScript map supplies the scripts and the declarations for the two native parts. `watch` needs `watch_reviews` from `changes`. The sandbox offers that operation and `watch_pushes`. The project supplies the listener for any remaining use. Each listener is a local callback, not a running Kalfa service. The callbacks return no information about who handled the request.

The caller can inspect a requirement for each path before running. `trial > w` has a local choice. `normal > w` still needs a project listener. If the sandbox offers only pushes, the file should be refused even with a working project listener. If only the project listener is inadequate, even the valid rehearsal should not start as part of that job.

The [law](watch.laws.mjs) compares actual sends and listener entries separately against expected calls. Run it on the live record and on its JSON copy. Switch just the recipients, duplicate one send, then break both records. Missing evidence is inconclusive. A known contradiction still fails. Two correct totals alone cannot tell who received 41.

## Limits

One trusted directory of small, acyclic scripts. The caller can start listeners and bind them to consumers. Wrappers forward one positive integer through named starts. Only the caller makes explicit choices in this study. Each operation name stands for a fixed contract. This does not compare arbitrary schemas, prove a provider tells the truth, run native Program handlers or check permissions, restarts, delivery over a network or replacement. No GitHub calls, new language syntax or package API.
