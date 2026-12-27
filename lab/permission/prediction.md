# Can an author refuse an import before the file reader runs?

[PR 16](https://github.com/kamp-us/kalfa-lab/pull/16) recorded file text before a later refusal. Checking only after Save also left a gap in the evidence for readiness. Keep the current packed Program, [Notes import and library Policy](../../packages/program/test/Import.ts), not the rejected experiment. Observe each refusal before doing anything else, and check the first successful open before any operation. Read the entire journal, not just success messages.

The author chooses whether to ask first. Program promises that registered initializers run in order, the first failure stops that attempt, and only complete initialization makes a client available. The author can compose a read check before registering the existing import. That is not a guarantee about arbitrary JavaScript, access to the deployed product, or file permissions enforced by an operating system.

## Before running

One source path, real temporary files, one writer, same notebook. Count calls at the actual reader, including attempts. Run one order of decisions across fresh opens:

1. Refuse the source read, with valid notes and an accepting Policy. Expect `ReadDenied` and no file reader calls.
2. Allow the read but have Policy refuse the import. Expect `PolicyRejected` after the notes and policy files have both been read.
3. Change the source, withdraw permission and reopen. Expect a fresh refusal before either read. A prior permission must not carry over.
4. Allow both. Expect only the changed note, with the first ID. Check creation immediately. Reopen the completed notebook with permission withdrawn. Expect the same note without importing again. A creation check is not a rule about who can open an existing notebook.

After every failed attempt expect the same pending creation, no recorded file text or completed import. A version registering the same check **last** should give the very same first error and journal despite having read both files. Returning a copy from the reader should pass. Also challenge the reader with an absent source: an early refusal should not require the file to exist. Run the same checks against the same package. Keep the smallest case that makes the failure visible.
