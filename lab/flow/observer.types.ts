import type { localPrograms, startScript } from './host.ts'

// The script's room supplies implementations. A caller here supplies only an observer.
type Observer = Parameters<typeof startScript>[2]
const observer: Observer = { observe() {} }
function supply(services: Parameters<typeof localPrograms>[0]) {
  // @ts-expect-error an inline verifier here would be ignored
  const wrong: Observer = { ...observer, inspect: services.inspect }
  return wrong
}
void supply
