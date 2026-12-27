import assert from "node:assert/strict";

export const inputs = [{ text: "milk" }, { text: "   " }, { text: "milk" }];
const first = { id: 7, text: "milk" };
const second = { id: 8, text: "milk" };
export const visible = [{ active: [first] }, { active: [first, second] }];
export const savedNotes = [first, second];
export function checkEvents(events: unknown) {
  assert.deepStrictEqual(events, [
    { _tag: "event", name: "saved", data: first },
    { _tag: "event", name: "saved", data: second },
  ]);
}
export function checkDraft(trace: unknown) {
  assert.deepStrictEqual(trace, [
    { reply: first, active: [first], commits: 1 },
    { reply: { _tag: "InvalidNote" }, active: [first], commits: 1 },
    { reply: second, active: [first, second], commits: 2 },
  ]);
}
