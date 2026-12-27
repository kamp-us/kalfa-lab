import { randomUUID } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { Schema } from "effect"

// One file per submission, owned by the caller. Never replace a pending request.
export function begin(file: string) {
  const id = randomUUID()
  writeFileSync(file, id, { flag: "wx", flush: true })
  return id
}

const parse = Schema.decodeUnknownSync(Schema.String.check(Schema.isUUID(4)))
export function retry(file: string) {
  return parse(readFileSync(file, "utf8"))
}
