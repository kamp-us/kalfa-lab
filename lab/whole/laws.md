# Can we write the refusal rule once?

[Notes](../../examples/notes/whole/Notes.ts) refuses a blank Save with `InvalidNote`. For a fresh request with no other edits, `active` immediately after the refusal should equal `active` just before it. That request should record no `saved` event. These are two separate checks. Neither forbids an attempt counter. Neither says a later Save by someone else is wrong.

## Prediction before running

[The earlier refusal check](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/author/test/author.test.ts#L90-L101) checked the next ID after restart (read, not rerun). [The current Notes example](whole.test.ts) checks a blank Save, checks the journal, then repeats the refusal after other edits. [The transaction trial](https://github.com/kamp-us/kalfa-lab/pull/49) showed that a typed error alone doesn't guarantee the absence of a note. Can the *same author code* describe what to observe, check the live example and judge a saved observation without another notebook?

Borrow the separation in [Programmable Property-Based Testing](https://alperenkeles.com/research/programmable-pbt/): describe the information a check needs before choosing inputs. The earlier Search sketch watched one reader, but excluded operations with declared errors. Try one declared failure here. No new Program API or change to how refusal works.

Start with a blank Save. Save two real notes, then refuse another blank. In copies of the observations, change one text without changing the number of notes, reverse the list, inject a `saved` event alone and change both observations together. Each should fail. Keep a valid copy with new object identities. A successful Save should not count as evidence for a refusal. Missing observations should never earn a pass.
