# Refuse the read, or reject the import?

**The same failed creation can mean zero file reads or two.** [The author](../../packages/program/test/read-permission.test.ts) registers one additional check before [the existing import](../../packages/program/test/Import.ts). No change to Program or its storage. [Prediction](prediction.md) · [First run](https://github.com/kamp-us/kalfa-lab/commit/9f235d788aec5e666fabf7ad7bd8ca9b3eff10aa)

```ts
const CheckedImport = Notes.implement(Effect.fn(function* (env) {
  yield* Program.addInitializer(checkRead("notes.md"))
  return yield* ImportNotes(env)
}))
```

`checkRead` asks an example `CanRead` service. A refusal yields `new ReadDenied({ path })`. Notes registers its import next. Its existing Policy library checks a separate file **after** Notes has staged the imported rows. Program runs these jobs in order and stops at the first failure. It doesn't know what a file permission means.

## One notebook, five opens

`sh packages/program/run` exercises the packed package with two real files, fresh Effect scopes in one process and a fenced tea file journal. The test records reader calls before attempting the file, including a missing-file attempt. The permission and Policy decisions are supplied by the test. No operating-system permissions change.

| Open | Reader calls in order | Caller | Notes log |
| --- | --- | --- | --- |
| Refuse the source read | None | `ReadDenied` | One pending creation |
| Allow the read, reject the import | notes.md, policy.md | `PolicyRejected` | Identical to first open |
| Replace cart and login with rice, withdraw permission | None | `ReadDenied` | Still identical |
| Allow both checks | notes.md, policy.md | rice 7 | Creation applied and confirmed before asking for the list |
| Replace rice with bread, deny both checks | None | rice 7 | No new entries |

The last row matters: **creation checks do not control later access.** There is no import on that open. The test also refuses a read with neither file present. Neither an existing file nor a successful read is needed to say no.

[PR 16](https://github.com/kamp-us/kalfa-lab/pull/16) showed how saving a source answer could leave the original text in the journal even on rejection. That change remains rejected. Here, before each retry, the test compares the full serialized entries in the Notes log with the original pending creation. It checks for all three source strings, then verifies creation and the live output separately. It doesn't look for copies elsewhere on disk.

## Challenge the evidence

In a disposable checkout apply one change, e.g. `git apply --unidiff-zero lab/permission/late.patch`, then run `sh packages/program/run`. The unmodified package suite passed 30/30. Run `sh check` from the repo root for the full suite.

| Change | Observation |
| --- | --- |
| [Register the check last](late.patch) | The first refusal still returned `ReadDenied` with a single pending creation and no source text. Both files had already been read. With missing files the reader failed first. Two tests failed. |
| [Preload the source](preload.patch) | One read before `ReadDenied`. Two tests failed. |
| [Resolve the reader service without using it](resolve.patch) | No extra reads. All 30 passed. |
| [Add `login` outside the decoded record in the observer](outer.patch) | First run: all 30 passed. Comparing full entries now fails the five-open test. This is a test of the observer, not a storage failure. |

An independent helper suggested the preload and service lookup pair. Returning copies of the read lines also passed. Keeping the earlier grant after withdrawal failed the third open. When reapplying that control I first put its variable out of scope. I discarded the build error and reran it with the variable in the right scope.

Keep the ordered check for this cooperative import. Don't treat it as enforcement for arbitrary authors or as permission to keep a read result. Next try putting the decision at the reader itself. Register another reader first and check whether the same rule still protects both calls, including after a grant changes.
