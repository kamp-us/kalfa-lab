# What survives the first read?

**Keep the interruption test. Don't apply the patch.** Recording the first read kept the original notes across a restart. It also put their text in the notebook journal **before** Policy accepted the import. The [current rejection test](../../packages/program/test/initializers.test.ts) expects that journal not to contain `cart`.

Run `sh experiments/first-read/run` from the root (Node 26, pnpm 12, `patch`, Git history through [the last pre-Tool Program](https://github.com/kamp-us/kalfa-lab/commit/c6088ab631834c9dcc853c975c0434c3f9f959d8)). The [current Tool example](../../lab/tool/README.md) is separate. This is separate from `sh check`. It builds two temporary tarballs from the same locked inputs. [Current Notes import](../../packages/program/test/Import.ts) · [Disposable change](source.patch) · [Prediction](prediction.md) · [Parent checks](check.mjs) · [Child process](attempt.ts)

## What the caller got

The first process reads `cart` and `login` from `notes.md`. It exits before returning a client. A parent checks the file journal and successful file reads at that point, then replaces the source with `rice`. A second process opens the same notebook and saves `milk`. A third reopens it. Neither the journal nor the read count changes on that last open.

| Last thing that survived the stop | Build | Total source reads | Active on recovery | Save returned |
| --- | --- | ---: | --- | --- |
| Birth only, even though the file was read | Both | 2 | rice 7 | milk 8 |
| File answer, no completed import | Temporary only | 1 | cart 7, login 8 | milk 9 |
| Completed import | Both | 1 | cart 7, login 8 | milk 9 |

Both journal stops happen after a successful append but before acknowledging it to the host. The same cases run without changing the source. Identical notes then hide the extra read. The tests count successful reads inside the file service, separately from inspecting tea’s journal. The test observer writes its own temporary trace of these synthetic inputs. This experiment makes no claim about erasure or all copies on disk.

## The cost of remembering

[The original comparison](../../packages/program/initializers.md#can-we-avoid-the-extra-journal-read) saved a whole import. This one uses tea’s `Cmd.answers` to store just the lines from one file as part 1 of the existing initialization command. The answer does not publish any notes. On retry both initializers run again. Notes can use the saved lines to rebuild the staged writes. Policy still reads its own file. Only the final `init_ok` commits the cells.

- **Deny on the first attempt.** Both builds return `PolicyRejected` with no completed import. The current journal has no `cart`. The temporary journal contains `cart` and `login` in `source_read`. Rolling back staged writes cannot retract an earlier append.
- **Stop, deny on retry, then allow.** Change the source to `rice` before denying. The current build reads the source three times in total and opens with `rice` after correction. The temporary build reads it once and opens with `cart` and `login`. Both reread Policy after the correction. The saved file answer did not count as permission.
- **Fix a blank line after `InvalidNote`.** Start with `cart` and a blank line. Both reject before checking Policy. Fix the file to `rice` and retry the same notebook. The current build reads the corrected file, imports rice 7 and saves milk 8. The temporary build returns `InvalidNote` again without reading the correction. This changes what retry means for an unfinished import.
- **Stop after a complete import.** Changing Policy to deny does not prevent opening this completed notebook. Policy is an example creation check, not access control on every open.

## What challenged the test

The first type check combined both package versions. TypeScript reused the original declarations and rejected the temporary import. Checking the tarballs separately fixed the comparison. The [first runnable suite](https://github.com/kamp-us/kalfa-lab/commit/7a9d52e8cdb46fc24f8db6140a936138075dbe79) passed 12/12, including both first-attempt denials. I then added the two denial-on-retry cases.

| Deliberate change in a disposable copy | Result on the 14-test revision |
| --- | --- |
| Reread instead of returning `kept.lines` | Three failures, including unchanged input |
| Return `[...kept.lines]` | All pass |
| Always allow Policy on restart | Both denial-on-retry cases fail |
| Drop the Save request ID and the matching answer’s request ID from the observation | Twelve failures; both single-denial cases have no Save |

The [last review](https://github.com/kamp-us/kalfa-lab/pull/15) found that missing IDs could compare equal. I tried deleting both again. All twelve original checks here still passed. Now each Save must have a nonempty request ID matching its journal entry and answer. The checks also match numbered source, complete import, application and confirmation IDs.

The reviewer caught two late or missing observations in [that revision](https://github.com/kamp-us/kalfa-lab/commit/db22a4add457554cab11e80e91d77101b2259976). The child now checks that the import was applied and confirmed before any client operation. After denial on retry, the parent looks for all three source strings in the journal, including `rice` outside the message list. The reviewer's question about correcting invalid input led to the last two cases, bringing the total to 16.

One fixed input slot, one writer, same program across restarts, synthetic files. This does not prove recovery of multiple saved answers across checkpoints, compatibility with existing histories, or safe retries for outside writes. Keep the current behavior for existing imports. Next test whether an author can reject an import **before reading the source**, and what still gets recorded if a later check rejects it.
