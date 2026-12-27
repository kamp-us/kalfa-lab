# How soon can someone get a useful result after restarting?

## Before the run

[PR 23](https://github.com/kamp-us/kalfa-lab/pull/23) counted journal entries. It didn't measure time. Use the same [tea candidate](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b), this time with its default checkpoint settings. This is a small Watch example directly on tea, not an installed room or a Program migration.

Watch imports two folders of interest from local files and lists changed paths in them with counts. Replay 266 real path changes from the Lab's first 24 main commits through [PR 23's merge](https://github.com/kamp-us/kalfa-lab/commit/605a11cc610f6e9d8756e8ef6f882a1bc0c913af), one message per path per commit. This is a catch-up batch, not an estimate of typical traffic. Keep repeated edits. Include changes both inside and outside the two folders.

Measure the restart **after saving the second answer** in all three schedules. In one, all updates predate the import. In the others they queue after saving the first answer, either before or after applying it. No unrelated updates remain to apply on the measured restart. Use a fresh copy of each crashed journal and a fresh Node process each time. Time from launch until the parent receives the first complete result, including startup and imports. Also time opening the local journal through producing that result within the child. Don't count fixture setup or teardown. Inspect checkpoints; do not set an interval. Run six rounds, each ordering once. Keep every observation. No pass/fail latency target.

I expect both folders to survive and the correct list to arrive without reading the files again. Earlier work may be faster, but process startup could hide the difference. Don't assume the previous entry counts imply any particular delay. One local machine, warm filesystem, no network or UI.

The closest miss was an omitted restart that left the final log unchanged. Check each crash boundary and the actual response received, not a later state. A ready signal alone, a wrong result missing the second folder and a repeated journal instead of independent restarts must not earn a timing. Accept copied values. A missing or failed trial makes the comparison incomplete.
