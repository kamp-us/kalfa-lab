# Keep Remind running after you close the prompt

Use Node 26, pnpm 12, `patch` and a Unix machine. Run these commands from the checkout root. Choose a new directory you own, outside the checkout. One room process stays in the foreground. The prompts below are separate processes, not tabs sharing an input buffer.

For a script that accepts a public operation instead of a simulated scan, see [Send a comment to Overnight](../receive/README.md).

## Start the room

```sh
./fabsh --serve "$HOME/fabsh-test"
```

Wait for `ready`. The room builds the packed Lab packages in a temporary directory. It starts with two empty Notes instances, `@mine` and `@can`. They're local examples, not two authenticated people. The notebook data stays in `$HOME/fabsh-test`.

## Terminal 1

```sh
./fabsh --room "$HOME/fabsh-test"
```

At `fabsh>` enter:

```fab
remind with { book: @mine } as today
```

Press Ctrl-D on a blank line. You can close the terminal. Leave the room process running.

## Terminal 2

```sh
./fabsh --room "$HOME/fabsh-test"
```

```fab
@mine:save --text "./exports/mix.wav: lower the kick"
```

On a fresh notebook this saves note 7. No report yet. Press Ctrl-D. From the ordinary shell, simulate an export:

```sh
./fabsh --scan "$HOME/fabsh-test" ./exports/mix.wav
```

One report contains `ids:[7]`. The scan command prints only new forwarded events, not the private note text. Both prompts can be closed. `--scan` supplies a simulated change to every running [Watch](../watch/README.md). Each records the input, even for a nonmatching path. Only a direct child of its configured directory emits `scanned`. Nothing monitors your filesystem.

## Restart without starting Remind again

Press Ctrl-C in the room terminal. Run the same `--serve` command and wait for `ready`. Open another `--room` prompt. Try:

```fab
@mine:search --text "kick"
@mine:save --text "./exports/mix.wav: lower the kick"
```

Search returns 7. Saving the same text is a new command, so the next scan reports 7 and 8. Blank text returns `InvalidNote` without taking an ID. `@mine: save` has an extra space at column 7. Use `@mine:save`. Piped commands write one JSON reply per line to stdout. The interactive prompt renders the same replies for a person.

## Check Save answers after a disconnect

With the room running, use the ordinary shell, not `fabsh>`:

```sh
./fabsh --answers "$HOME/fabsh-test"
./fabsh --answers "$HOME/fabsh-test" | cat
```

The terminal shows a numbered list. After the two Saves above, the same text appears twice, with `Saved note 7` and `Saved note 8`. Piping or redirecting stdout gives one JSON array of `{book, text, request, reply}` records.

`./fabsh --answers DIR` checks every direct Save submitted from any prompt in this one-user room, in submission order, not just lost answers. It looks up each original request in its original notebook without resending it. A refusal shows `InvalidNote`; an unconfirmed answer doesn't tell you whether to retry. This is a Lab inspection switch, not new script syntax.

If an older server is running, stop it cleanly with Ctrl-C first, then start the updated `--serve` command and wait for `ready`. Saves made before this feature have no records here.

## Call a declared operation and check an old reply

Try these lines in a fresh room. The two `archive` commands look identical. The first removes the note and returns `{"edit":41}`. The second is a new request and returns `{"_tag":"NotActive","id":7}`. Undo takes the edit number, not the note number.

```fab
@mine:save --text kick
@mine:search --text kick
@mine:archive --id 7
@mine:archive --id 7
@mine:search --text kick
@mine:undoArchive --edit 41
```

Run `./fabsh --answers DIR --all` outside the prompt. Both searches are there, first with note 7 and then without it, even though the note is active again. The room asks the original instance about each saved request. If the instance or its answer is unavailable it reports uncertainty. It does not repeat the operation. Piping the result gives `{actor,operation,request,input,reply}` rows. Without `--all` the command still shows only Saves. Older Save receipts retain their IDs. Keep the newer server once you start making calls with it: the old server does not know the new `calls.json` file.

The [caller](calls.mjs) uses the Program declaration for named literal flags, input validation, successful replies and declared failures. `--id 7` is an integer; `--id "7"` is text. `--text 007` stays text. The room still mounts only `@mine` and `@can` for direct operations. No new access to children inside a script. The fixture uses synchronous field codecs and plain JSON storage. A plain error record identical to a host failure for the same request is treated conservatively as unconfirmed. The private request list includes searches and grows with each call.

## Answer a waiting question

[Start the decision example](../../../../examples/questions/README.md). `/questions` lists what is waiting. `/reply ID @desk:resolve --change CHANGE --decision keep` answers one question. A script or another terminal can use `./fabsh --questions DIR` and `./fabsh --reply DIR ID 'CALL'`. A reply needs the original question ID and its matching edit. A second answer cannot silently become a new command.

## Read the present or inspect earlier events

Start a fresh room. At `fabsh>`:

```fab
@mine:save --text same
@mine:archive --id 7
@mine:save --text same
@mine.active
```

Only note 8 is active. In another terminal, `./fabsh --history DIR '@mine#saved'` shows both 7 and 8 in the order they were saved. `./fabsh --history DIR '@mine#archived'` shows just 7. The terminal numbers occurrences. Piped JSON includes a stable ID per occurrence. Repeating a read does not create a new call or change delivery progress.

For Remind started `as today`, inspect `./fabsh --history DIR '@today#reported'`. Only an explicit `events reported @report#reported` makes that event public. The internal child `@report` is not an address in this prompt. This shows committed public events, not proof that every listener finished. No subscription is created. Output reads cover mounted Programs, not script output declarations. The fixture reads the complete local journal each time and assumes trusted room access.

`sh lab/flow/fom/composition/run --reads` compares output, public history and actual room files across archive, restore, two matching saves and restart. It also changes the script alias and internal child name and removes forwarding without disabling the handler.

## Listen from now on

In a fresh room:

```fab
@mine:save --text before
on @mine#saved -> @inbox:notify
@mine:save --text after
```

`./fabsh --history DIR '@inbox#received'` shows just 8. Repeat the `on` line in another prompt. It reports the original connection instead of adding a second notification. Close both prompts and restart the server. Save the same text again and 9 joins 8. An archive does not remove either event.

`disconnect @mine#saved -> @inbox:notify` removes this connection. A new one starts from the new end of history. Changing the mapping on a live connection is an error. An unfinished delivery must be resolved before removal. A missing source or missing history is reported on the server, not treated as a successful delivery. Check the receiver's history separately from the answer to Save.

This is one shared prompt flow, not a rule against repeating calls in a script. All clients have the same local user. `@inbox` is a separate mounted Program, not `@can` (a Notes notebook in this room). One handler can map fields from the event and call one other mounted Program with no declared refusal. No cycles, scheduling or general routing between running jobs. The server checks committed events at restart and after direct calls, not by polling arbitrary external journals.

`sh lab/flow/fom/composition/run --subscriptions` checks two clients, two sources, a repeated connection, removal, changed mappings and recovery after killing the process on either side of the notification. The transport probe also withholds history and moves the same destination to a different name. `sh packages/program/run --listeners` checks independent flows against the same Inbox implementation and compiler.

## Boundaries

- The foreground room accepts one running script. `--serve DIR [FILE]` offers [Remind](../remind/remind.fab) by default. The first successful start saves the script text and caller's binding. A second start cannot replace it. Reopening uses the saved copy. Pick a fresh room for another file or binding. The live room requires a handler for a Watch scan and forwards `reported` events. A Watch declaration by itself is not enough. An invalid start leaves the slot open for a corrected file. It is not a general interactive loader for every file.
- This is a trusted single-user Lab exercise. A private directory and local Unix socket, one writer, one line at a time. No shared account policy or remote server. Store sample data only. Private journals and diagnostic traces include text. Don't reuse an unrelated directory.
- Prefer clean shutdown. A current server can reopen after a kill. It holds an exclusive transaction on a local SQLite file for the lifetime of its Program scopes. The file is only a lock. Do not remove it. A clean older room upgrades only after the server accepts its saved job. If an old delivery is unconfirmed, the new server refuses the job, keeps the old version marker and releases its lock. This preserves access from the old server, not evidence that repeating the delivery is safe. An old occupied writer directory is not taken over. Do not downgrade an upgraded room.
- [The same launcher](../engine.ts) checks the file before starting its local Programs. Existing notebooks are not created by the script. The one-shot `./fabsh FILE` still runs in a disposable room with sample inputs. Both use the same dispatcher. The published tea 0.45.0 build and Program recovery patch live only in the temporary consumer.

## Recover a saved event

On restart the room checks the job’s original local instances and listener, then handles their outstanding events before accepting a fresh scan. If Watch saved A before the process died, no B is needed to wake it up. If Brief or the listener already applied A, the room looks up the original request. It does not send another one. Closing a prompt still does not cancel an accepted command.

If the room recorded an attempted delivery but the destination cannot confirm it, the room warns and blocks later scans. Direct calls still work. A lost reply does not permit a resend. Missing local instances, missing progress or an older job with unfinished events stop reopening rather than starting fresh. Keep the original room files together. These checks do not repair arbitrary journal damage or decide what happens when a supplied notebook moves.

`sh lab/flow/fom/composition/run --replay` interrupts the job after Watch, Brief or the listener commits. It reads the listener’s actual inbox before B and after B, and counts sends independently. It also kills the server after delivery, checks that a competing writer cannot start, and reopens twice. The test includes stops just before sending, where no answer is available. The guarantee begins at a committed event. A process loss while presenting one outside change to several Watches can leave some of them without that input. No filesystem catch-up or power-loss guarantee.

## Replay

`sh lab/flow/fom/composition/run --calls` runs a second Program with different fields, checks old Save records, and kills the client after Notes archives 7 but before the answer arrives. It checks that repeated inspection around restart returns edit 41 without another send. Another case fails a write before admission. The original builder check rejected a helpful error column. After correcting that assertion, both 18-step checks caught ten altered recordings each and accepted reordered lookups and object keys. Neither covered a broad error type accepting `OutcomeUnknown` as a refusal. A separate live check now covers both that case and a permissive record that could interrupt inspection.

`sh lab/flow/fom/composition/run --answers` checks Save recovery. Review found two gaps. The original blind check rejected reversed lookup scheduling at step 7 even though the user saw the correct history. Both checks now accept reversed reads within an inspection, but still reject a duplicate read replacing another or reversed display order. The [controls](answers/compare.mjs) alter recordings, not the server.

The other gap was a missing receipt in an available notebook. The [journal fault](answers/observe.mjs) refuses the first input write. [One check](answers/check.mjs) inspects before any other Save; another waits until a fresh Save with identical text succeeds in that notebook. The first answer must remain unknown, the second note 7. A scratch implementation that resent only on `OutcomeUnknown` failed both checks: an extra send in the first, a journal write during inspection in the second.

`sh lab/flow/fom/composition/run --prompt` stops a room during startup and after it is ready, refuses a second writer, then reopens the same directory. It also starts separate clients, checks two journals after each action, and compares two independent checks against altered recordings. The original checks missed an implementation that reopened the edited file, refused notebook calls before startup and always searched `@mine`. A separate check now changes the Watch path after launch, calls both notebooks before launch and searches them after restart. `sh packages/fabsh/run` checks the packed reader, including moved whitespace errors and existing edges. `sh lab/flow/fom/composition/run` checks the original mixed example and both Remind files. `sh check` runs the broad baseline separately.
