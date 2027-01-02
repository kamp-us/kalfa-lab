# Two decisions about the same file

You exported `mix.wav` twice. The newer edit needs another pass, but you want to keep the first. Answer the newer question first, then try to answer it again. The older question should still be waiting.

From the repository root, choose a fresh directory. Start the server in one terminal:

```sh
./fabsh --serve /tmp/decision-room examples/questions/decision.fab
```

In another terminal:

```sh
printf 'decision as desk\n' | ./fabsh --room /tmp/decision-room
./fabsh --scan /tmp/decision-room ./exports/mix.wav
./fabsh --scan /tmp/decision-room ./exports/mix.wav
./fabsh --room /tmp/decision-room
```

Type `/questions`. Take the second question’s ID and `change` from the same entry. Replace `ID` and `CHANGE` below with those values.

```text
/reply ID @desk:resolve --change CHANGE --decision redo
/questions
```

Repeat the reply. It should fail, not answer the older question. Stop the server with Ctrl-C, start it again with the same directory and reconnect. You don't need to start `decision` again. Use the remaining question’s own ID and change with `--decision keep`.

A client can also read the list as JSON and submit the same operation without a prompt:

```sh
./fabsh --questions /tmp/decision-room | jq .
./fabsh --reply /tmp/decision-room ID '@desk:resolve --change CHANGE --decision keep'
./fabsh --answers /tmp/decision-room --all
```

`--questions` shows open questions. `--answers` looks up earlier calls, including answers you already submitted. Submitting a reply reserves that question before sending. If the room stops before you hear back, inspect the original call. An unconfirmed call isn't permission to send again.

## What the script does

```fab
operations resolve @right:answer
on @files#scanned -> @right:review
on @right#asks -> ? -> @right:answer
```

The [script](decision.fab) starts two reviewers. Watch takes simulated file changes. The right reviewer records each edit and asks for a decision. `?` waits for fresh input rather than feeding the file change straight into `answer`. The public name `resolve` must reach the exact operation that follows `?`. Try changing only the forwarding line to `@left:answer` in a fresh room. Both reviewers take the same fields. Only one has the pending edit.

The [Reviewer Program](../../lab/flow/fom/questions/programs.mjs) declares `change` and `decision`, accepts `keep` or `redo`, and saves the decision. It does not change files or run another export. A question is not a rule about who can respond. This is a single trusted room, not a permission system or a loop limit.

Run `sh lab/flow/fom/composition/run --questions` for real socket, restart and crash checks. `sh packages/program/run --fom` also checks the grammar and error locations.
