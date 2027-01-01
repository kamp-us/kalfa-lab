# Try a mix export

From the checkout root run `./play` with Node 26 and pnpm. First run builds local packages. No Ableton connection. The host supplies a simulated scan, a real in-memory Notes Program and a demo Brief that takes rows in the request. Your notes reset on quit. Use sample data: the receiver gets all active notes before filtering by filename.

1. The first export shows notes 7 and 9. Type `archive 7`, `save Check bar 35 instead`, then `export`. Expect 9 and 10. `export sunrise.wav` shows 8.
2. Edit `mix.fab` beside this README. Change `@report:review` to `@report:all`. Type `export` again. The receiver should now print all active notes. Undo that edit to filter by track again.
3. Try `@book.missing` instead of `@book.active`. The playground should reject the script before the receiver runs. Fix it and type `export` again. `quit` ends the session.

`node lab/flow/fom/chains/demo/check.mjs` checks three exports, a changed operation and a rejected script without editing your file. `./play path/to/another.fab --once` runs one simulated export. The file must be one grouped event handler. The commands at `mix >` drive the demo, not the fabsh syntax. Source edits to the compiler or demo host require a rebuild: move the ignored `.runtime` directory aside and rerun `./play`.
