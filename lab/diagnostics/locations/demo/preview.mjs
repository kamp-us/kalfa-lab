import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { scripts, run } from './examples.mjs'
import { relatedEntries } from './command.ts'

const cases = [
  {
    title: 'Why can’t I use $proposal here?',
    note: 'Repair refused, so line 8 never ran. The handler starts on line 10 and tries to use the missing value on line 11.',
  },
  {
    title: 'What if $proposal was never named?',
    note: 'Same message. Same line. Different code and advice. Compare the two reports.',
  },
  {
    title: 'Which calls could refuse?',
    note: 'This example has no NeedsDecision handler. Change which calls can refuse and inspect the sources list.',
  },
]

const byId = id => document.getElementById(id)
const choices = byId('cases').querySelectorAll('button')
const source = byId('source')
const output = byId('output')
const change = byId('change')

let index = 0
let changed = false
let raw = false
let result

function element(tag, text = '', className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function renderControls() {
  byId('title').textContent = cases[index].title
  byId('why').textContent = cases[index].note
  choices.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)))
  byId('human').setAttribute('aria-pressed', String(!raw))
  byId('json').setAttribute('aria-pressed', String(raw))

  byId('tools').hidden = index === 1
  if (index === 0) {
    byId('explain').textContent = 'Test the report, not the script'
    change.textContent = changed ? 'Restore errorHandler' : 'Omit errorHandler'
  } else if (index === 2) {
    byId('explain').textContent = changed ? 'Only Repair can refuse' : 'Both calls can refuse'
    change.textContent = changed ? 'Use two sources' : 'Use one source'
  }
}

function reportLocations(report) {
  if (!report) return []

  const primary = {
    role: index === 2 ? 'event handler' : 'use',
    location: report.location,
    primary: true,
  }
  return [primary, ...relatedEntries(report)]
}

function selectLine(line, locations) {
  for (const row of source.querySelectorAll('button')) {
    row.classList.toggle('selected', Number(row.dataset.line) === line)
  }
  for (const link of output.querySelectorAll('button')) {
    link.classList.toggle('active', Number(link.dataset.line) === line)
  }
  const roles = locations.filter(item => item.location.line === line).map(item => item.role)
  byId('status').textContent = `Line ${line}  ·  ${roles.join(', ')}`
}

function lineButton(line, className, locations) {
  const button = element('button', '', className)
  button.dataset.line = String(line)
  button.addEventListener('click', () => selectLine(line, locations))
  return button
}

function renderSource(locations) {
  source.replaceChildren()
  scripts[index].split('\n').forEach((text, i) => {
    const line = i + 1
    const location = locations.find(item => item.location.line === line)
    const row = location
      ? lineButton(line, location.primary ? 'row primary' : 'row related', locations)
      : element('div', '', 'row')
    row.append(element('span', String(line), 'ln'), element('code', text))
    source.append(row)
  })
  byId('status').textContent = locations.length
    ? 'Select a highlighted line or a location in the report.'
    : 'Same script. Only the submitted report changed.'
}

function renderReport(reports, locations) {
  output.replaceChildren()
  const report = reports[0]
  if (raw) {
    output.append(element('pre', JSON.stringify(report ?? reports, null, 2)))
    return
  }

  if (!report) {
    output.append(
      element('div', 'REJECTED BEFORE DELIVERY', 'tag'),
      element('h2', 'Missing required role: errorHandler'),
      element('p', 'The caller left out the handler location. Diagnostics rejected the report, so the collector received nothing. Restore it to retry.'),
    )
    return
  }

  output.append(
    element('div', `${report.severity} [${report.code}]`, 'tag'),
    element('h2', report.message),
  )
  for (const { location, role, primary, message } of locations) {
    const link = lineButton(location.line, primary ? 'link first' : 'link', locations)
    link.append(element('span', `${role}   ·   ${Diagnostic.formatLocation(location)}`))
    if (!primary) link.append(message)
    output.append(link)
  }
  const hint = element('p', '', 'hint')
  hint.append(element('b', 'Hint  '), report.hint)
  output.append(hint)
}

function render() {
  const { reports, rejected } = result
  const locations = reportLocations(reports[0])
  renderControls()
  byId('summary').textContent = `${reports.length} delivered${rejected ? ' · rejected' : ''}`
  renderSource(locations)
  renderReport(reports, locations)
}

function submit() {
  result = run(index, changed)
  render()
}

choices.forEach((button, i) => {
  button.addEventListener('click', () => {
    index = i
    changed = false
    submit()
  })
})

change.addEventListener('click', () => {
  changed = !changed
  submit()
})

byId('json').addEventListener('click', () => {
  raw = true
  render()
})

byId('human').addEventListener('click', () => {
  raw = false
  render()
})

submit()
