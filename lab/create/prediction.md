# Did retry open the notebook I asked for?

[Google AIP-155](https://google.aip.dev/155) describes using a request ID to recognize retries. [AWS's example](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) explains why identical inputs need not mean identical intent. Neither chooses how our caller remembers a request after it restarts.

The earlier experiment restarted the receiving host but kept the caller alive. A new notebook per delivery imported the same notes twice and fooled a list comparison. The [packed initializer](../../packages/program/test/Import.ts) already reopens a completed import without rereading changed files. The question here is which journal it reopens. The [last review](https://github.com/kamp-us/kalfa-lab/pull/14) caught tests that always targeted the first item or checked too late. This time try the older request after a second one has succeeded, and check the receiver after **each** delivery.

## Before running

Use a fresh process for both sides of each local exchange, a single writer and trusted files. The caller keeps a separate request ID on disk per submission before sending. A retry loads that submission, not a notebook path, the most recent request or a prior reply. The host selects a file journal by request ID. No new public API, durable Tool, account permissions, crash-safe storage protocol or promise about partially completed imports.

1. A imports `cart` and `login`. Exit after completion but before returning the reply. Observe one notebook and one read of each file.
2. B deliberately creates from the exact same files. Expect the same rows and IDs, but two different notebooks and two reads of each file.
3. Restart again and retry A. Expect the original rows and no new notebook or file reads. On that open client, save `milk` as note 9. Only the notebook observed after step 1 may receive the Save.

Compare the rows alone, then also count physical reads and creations, then check which notebook actually accepted the Save. Inspect all journals, not just the one the client claims to have opened. Missing evidence, wrong exit, broken build or timeout is not a detection.

I predict returning the latest notebook on retry passes rows **and** counts. A new journal on each delivery should pass rows but fail counts. The Save should expose both. A different naming scheme for the same request should pass. Add an independent wrong and valid choice before running. Same three deliveries and one Save per version on the same packed build. Keep the smallest check that catches those mistakes and accepts the valid choices. A missing caller record must not silently become a fresh submission.