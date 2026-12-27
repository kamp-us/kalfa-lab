// One short-lived process per exchange. Only the request ID crosses the local call.
import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Effect } from "effect"
import { Notes } from "../../examples/notes/Notes.ts"
import { ImportNotes, Markdown, Rules } from "../../packages/program/test/Import.ts"
import { begin, retry } from "./request.ts"
import { byRequest, routes } from "./routes.ts"

const [, , root, version, step, saveOn] = process.argv
assert(root && version && Object.hasOwn(routes, version))
assert(step === "create-a" || step === "create-b" || step === "retry-a")
const route = routes[version as keyof typeof routes]
const requests = join(root, "caller")
const file = join(requests, step === "create-b" ? "b" : "a")
const request = step === "retry-a" ? retry(file) : begin(file)

// Only comparison versions need an ordered list of previously opened folders.
function receive(root: string, id: string) {
  const trace = join(root, "deliveries")
  const folder = route === byRequest ? byRequest(id) : route(id,
    readFileSync(trace, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line).folder))
  assert.match(folder, /^[a-zA-Z0-9_-]+$/)
  appendFileSync(trace, JSON.stringify({ id, folder }) + "\n")
  const journal = fileJournal(join(root, "books", folder), { fenced: true })
  return open(Notes, ImportNotes, journal).pipe(
    Effect.provideService(Markdown, path => {
      const lines = readFileSync(join(root, path), "utf8").split("\n")
      appendFileSync(join(root, "reads"), `${folder} ${path}\n`)
      return lines
    }),
    Effect.provideService(Rules, lines => lines[0] === "allow"),
  )
}

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  // Observe the caller at send time, not just after the receiver has finished.
  assert.equal(readFileSync(file, "utf8"), request, "request must be saved before sending")
  const host = yield* receive(root, request)
  if (step === "create-a") process.exit(17) // No reply. Caller and host both disappear.
  const client = host.client()
  const active = yield* client.outputs.active
  if (step === saveOn) {
    assert.deepEqual(yield* client.operations.save({ text: "milk" }), { id: 9, text: "milk" })
  }
  console.log(JSON.stringify(active))
})).pipe(Effect.timeout("5 seconds")))
