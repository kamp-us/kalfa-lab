export type Call = readonly [id: string, text: string]
// Reopen immediately before the last call in every history.
export type History = readonly [Call, Call, Call]

const milk = ["a", "milk"] as const
const blank = ["a", "  "] as const
const examples: History[] = [
  [milk, ["b", "  "], ["c", "milk"]],
  [milk, ["b", "milk"], milk],
  [milk, ["a", "tea"], milk],
  [blank, ["b", "milk"], blank],
]

// Cross success/refusal with retry/conflict, not arbitrary unrelated strings.
const generated: History[] = []
for (const first of [milk, blank]) {
  for (const last of [first, [first[0], "tea"] as const]) {
    generated.push([first, ["b", "bread"], last])
  }
}
export const searches = { examples, generated }
