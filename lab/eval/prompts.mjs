import { readFileSync } from 'node:fs'

export const task = readFileSync(new URL('task.md', import.meta.url), 'utf8').trim()
const specialist = {
  name: 'caller-test', description: 'Propose one test from a caller agreement.',
  instructions: 'Choose a plausible implementation mistake. Pick a scenario where that mistake changes something a caller can observe. Check that a different correct implementation would still pass.',
}
const claude = 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-'
const drafts = [
  ['claude-opus-5-6', claude + 'claude-opus-5-6#have-the-model-work-out-calculations',
    'Check calculations before returning numbers.',
    'Work out the expected numbers for each step before filling in the final answer.'],
  ['claude-fable-5-2', claude + 'claude-fable-5-2#keep-caution-from-piling-up',
    'Give restrictions a scope and a reason.',
    'The three-call limit applies to the submitted scenario so that proposals have equal cost. You can consider alternatives before choosing one.'],
  ['claude-sonnet-5-5', claude + 'claude-sonnet-5-5#reasoning-tasks-with-json-output',
    'Allow for reasoning before a JSON response.',
    'Check the scenario before composing the JSON answer.'],
  ['gpt-6.3-astra', 'https://developers.openai.com/api/docs/guides/latest-model/gpt-6.3-astra#task-completion',
    'Specify a way to verify the result without prescribing the approach.',
    'Choose your own approach. Verify the finished object by matching each expected result to its call under the stated rules.'],
]

// Practice only. These do not identify live profiles or confirm model availability.
export const guides = drafts.map(([model, source, rule, wording]) => ({
  for: { harness: 'scripted', profile: 'practice', model },
  revision: '2026-12-26/1', source, rule, wording,
  basis: 'Lab adaptation of vendor advice. Not a vendor-tested prompt for this task.',
}))
export const variants = guide => [
  { kind: 'ordinary' }, { kind: 'shared', specialist }, { kind: 'adapted', specialist, guide },
]
