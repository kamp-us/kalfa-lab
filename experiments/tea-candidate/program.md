# Can the packed tea build run the same Program callers?

## Before the comparison

[The published-version experiment](../two-reads/README.md) kept the original first answer but built the final notebook from a reread. [The proposed tea change](https://github.com/kamp-us/tea/pull/1179) fixed the direct lookup test. That did not show that Program can use it.

A preliminary attempt on `25e8ef0` needed explicit recovery declarations for both handlers to compile. With repeat allowed for these harmless test cases, the second permission check refused as intended, but the caller saw an unresolved-delivery notice instead of `Denied`. This was a real mismatch before we reached either checkpoint case.

**Program's promise:** an initializer's typed refusal must reach its caller, including on an unfinished retry. A defect must stay a defect, even when it looks exactly like a declared error. The caller should not need to understand tea notices. Try the same error object through both channels. Never treat every notice as a typed refusal. Check the caller again after another restart, not just the first denial.

**Tea's promise:** both original answers must remain available. Use the unchanged [two-read caller and checks](../two-reads/check.mjs), including the caught mismatch at the second position, the pre-output journal and the physical read trace. The default and forced checkpoint cases should all return the originals with no extra reads. Also run the existing packed Program tests with the ordinary one-read guard on the same candidate. Reject an adaptation that merely hides the denial. Accept an equivalent way to preserve the original error.

Keep the published npm build and its failure record separate. Do not infer that a future release is this tarball. The test host uses repeat only for these examples; this is not a choice for arbitrary external writes.
