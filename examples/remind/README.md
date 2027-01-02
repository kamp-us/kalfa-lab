# Remind: whose notes match the file?

Run [remind.fab](remind.fab) from the repository root:

```sh
./fabsh examples/remind/remind.fab
```

In this example room only, the Lab supplies a sample start, `remind with { book: @mine } as today`. `use @book` has no built-in default. The demo sends Watch the same four sample file changes on every run: A and B for `mix.wav` in both `./exports` and `./renders`. Watch receives `./exports` at startup. It emits `scanned` only for those two changes. Both `#reported` events list notes `[7,8]` about the kick and snare. No filesystem access is needed for these changes.

Choose a different sample notebook:

```sh
./fabsh examples/remind/remind.fab 'remind with { book: @can } as today'
```

Now `@report:review` gets just the bass note and each report lists `[7]`.

**Try it:** copy `remind.fab` to `examples/remind/trial.fab` beside the original. Change `./exports` to `./renders` in the copy and run `./fabsh examples/remind/trial.fab`. Both scans now name `./renders/mix.wav`. The sample notes still refer to `./exports/mix.wav`, so both reports list `[]`.
