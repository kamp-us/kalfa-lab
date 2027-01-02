import assert from 'node:assert/strict'

// Compare only the public facts used by the consumer, including array order.
function expect(actual, wanted, label = 'reading') {
  if (!wanted || typeof wanted !== 'object') return assert.equal(actual, wanted, label)
  assert.ok(actual && typeof actual === 'object', label)
  if (Array.isArray(wanted)) {
    assert.ok(Array.isArray(actual), label)
    assert.equal(actual.length, wanted.length, `${label}.length`)
  }
  for (const [key, value] of Object.entries(wanted)) expect(actual[key], value, `${label}.${key}`)
}

export async function check({read, hint}) {
  let calls = 0
  function file(source, path, revision) {
    const handle = {path, revision}
    function at(text, from = 0) {
      const i = source.indexOf(text, from)
      assert.notEqual(i, -1, `missing ${text} in ${path}`)
      return i
    }
    const span = (start, end) => ({start, end, source: handle})
    function node(_tag, text, data = {}) {
      const start = at(text)
      return {_tag, range: span(start, start + text.length), ...data}
    }
    function call(actor, op, from = 0, binding = undefined) {
      return {target: [actor, op], offset: at(`@${actor}:${op}`, from), binding}
    }
    function inspect(cursor) {
      assert.ok(++calls <= 24)
      return hint(source, 'script', cursor, {...handle})
    }
    function operation(actor, op, from = 0) {
      const start = call(actor, op, from).offset + actor.length + 2
      expect(inspect(start + 1), {expected:'operation', actor, range:span(start, start + op.length)})
    }
    function checkReading(r, nodes) {
      expect(r, {source, faults:[], nodes}, path)
      const normalized = nodes.flatMap(n => n._tag === 'imports'
        ? n.names.map(name => ({_tag:'import', name, group:n.range})) : [n])
      expect(r.normalized, normalized, `${path}.normalized`)
      assert.ok(r.tokens.length)
      for (const {raw, range} of r.tokens) {
        assert.equal(source.slice(range.start, range.end), raw)
        expect(range.source, handle)
      }
    }
    function run(nodes) {
      assert.ok(++calls <= 24)
      const r = read(source, 'script', {...handle})
      if (nodes) checkReading(r, nodes)
      return r
    }
    function broken(neighbor, question = false) {
      const r = run()
      assert.equal(r.source, source)
      const fault = question ? r.faults.find(f => f.code === 'invalid-question') : r.faults[0]
      assert.ok(fault, `missing fault for ${source}`)
      const {start,end} = fault.range
      expect(fault.range.source, handle)
      assert.ok(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end <= source.length)
      if (question) expect(fault.range, span(at('?'), at('?') + 1))
      expect(inspect(start).refusal, {code:fault.code, range:span(start,end)})
      for (const list of [r.nodes, r.normalized]) {
        if (question) assert.ok(!list.some(n => n._tag === 'question'))
        if (neighbor) expect(list.filter(n => n.range.start === neighbor.range.start), [neighbor])
      }
    }
    return {at,node,call,operation,run,checkReading,broken}
  }
  const imports = (f, names) => f.node('imports', `from . use ${names.join(', ')}`, {names:names.map(text => ({text}))})
  const start = (f, line, program, alias) => f.node('start', line, {program:{text:program}, alias:{text:alias}})
  const path = (call, maps = []) => ({maps,call})
  const simple = (f, line, when, actor, op) => f.node('handler', line, {
    when, first:path(f.call(actor, op, f.at(line))), success:[], refusal:undefined
  })

  const header = `from . use watch, reviewer
watch --path "./exports" as files
reviewer as left
reviewer as right
operations resolve @right:answer
`
  const scan = 'on @files#scanned -> @right:review'
  const ask = 'on @right#asks -> ? -> @right:answer'
  const decision = `${header}${scan}\n${ask}\n`
  const decisionPath = 'questions/decision.fab'
  function questions(source, revision, line, actor, moved = false) {
    const f = file(source, decisionPath, revision)
    const h = simple(f, scan, ['files','scanned'], 'right','review')
    const q = f.node('question', line, {when:['right','asks'], offset:f.at('?'), call:f.call(actor,'answer',f.at('?'))})
    const nodes = [imports(f,['watch','reviewer']), start(f,source.split('\n')[1],'watch','files'),
      start(f,'reviewer as left','reviewer','left'), start(f,'reviewer as right','reviewer','right'),
      f.node('forwardOperation','operations resolve @right:answer',{name:'resolve',call:f.call('right','answer')}),
      ...(moved ? [q,h] : [h,q])]
    const r = f.run(nodes)
    f.operation(actor,'answer',f.at('?'))
    return {repeat() { f.checkReading(r,nodes); f.run(nodes) }}
  }
  const original = questions(decision,'one',ask,'right')
  const grouped = 'on @right#asks (\n  -> ? -> @left:answer\n)'
  questions(`${header.replace('exports','📁exports')}${grouped}  \n${scan}\n`,'two',grouped,'left',true)
  const bad = 'on @right#asks -> ? -> { value: .value } -> @right:answer'
  const invalid = file(`${header}${bad}\n${scan}\n`,decisionPath,'three')
  invalid.broken(simple(invalid,scan,['files','scanned'],'right','review'),true)
  invalid.operation('right','review')
  const partial = file(`${header}${scan}\non @right#asks -> ? -> @right:`,decisionPath,'four')
  partial.broken(simple(partial,scan,['files','scanned'],'right','review'))
  original.repeat()

  const body = `on @pr#commented (
  $comment -> { revision: .revision, problem: .body, intent: $intent, scope: $scope }
           -> @repair:propose
           -> @verifier:verify
           -> { commentId: $comment.id, evidence: .evidence }
           -> #reviewed!

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)`
  const once = `from . use feedback, repair, checks
args --repository --intent --scope

feedback --repository $repository as pr
repair --repository $repository as repair
checks --repository $repository as verifier

operations receive @pr:receive
events reviewed! { commentId, evidence }

${body}
`
  function field(f, name, read, from = 0) {
    const [prefix,tail] = read.split('.')
    return {name, field:tail ?? prefix.slice(1), offset:f.at(read,from),
      argument:tail === undefined ? true : undefined,
      alias:tail && prefix.startsWith('$') ? prefix.slice(1) : undefined,
      outputBinding:prefix.startsWith('@') ? prefix.slice(1) : undefined}
  }
  {
    const f = file(once,'overnight/configured/once.fab','main')
    const err = f.at('on NeedsDecision')
    const lines = once.split('\n')
    f.run([imports(f,['feedback','repair','checks']), f.node('args',lines[1]),
      start(f,lines[3],'feedback','pr'), start(f,lines[4],'repair','repair'), start(f,lines[5],'checks','verifier'),
      f.node('forwardOperation',lines[7],{name:'receive',call:f.call('pr','receive')}),
      f.node('eventDeclaration',lines[8],{name:'reviewed',final:true,fields:['commentId','evidence'],offset:f.at('reviewed!')}),
      f.node('handler',body,{
        when:['pr','commented'],
        first:path(f.call('repair','propose'),[{binding:{alias:'comment',offset:f.at('$comment')},fields:[
          field(f,'revision','.revision'),field(f,'problem','.body'),field(f,'intent','$intent'),field(f,'scope','$scope')
        ]}]),
        success:[path(f.call('verifier','verify')), {maps:[{fields:[field(f,'commentId','$comment.id'),field(f,'evidence','.evidence')]}],
          emit:{name:'reviewed',final:true,offset:f.at('#reviewed!')}}],
        refusal:{tag:'NeedsDecision',errorHandler:err,failure:path(f.call('pr','flag'),[{fields:[
          field(f,'commentId','$comment.id',err),field(f,'reason','.reason')
        ]}])}
      })])
    f.operation('pr','flag')
  }
  {
    const line = 'on @pr#commented ( $comment -> @repair:propose -> @verifier:verify on NeedsDecision -> @pr:flag )'
    const f = file(`from . use on\non as pr\n${line}\n${scan}\n`,'overnight/overnight.fab','edited')
    f.run([imports(f,['on']),start(f,'on as pr','on','pr'),f.node('handler',line,{
      when:['pr','commented'],first:path(f.call('repair','propose',0,{alias:'comment',offset:f.at('$comment')})),
      success:[path(f.call('verifier','verify'))],refusal:{tag:'NeedsDecision',errorHandler:f.at('on NeedsDecision'),failure:path(f.call('pr','flag'))}
    }),simple(f,scan,['files','scanned'],'right','review')])
  }
  {
    const line = `on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)`
    const source = `from . use watch, brief
use @book

watch --path "./exports" as files
brief as report

events reported @report#reported

${line}
`
    const f = file(source,'remind/remind.fab','one')
    f.run([imports(f,['watch','brief']),f.node('requirement','use @book'),start(f,source.split('\n')[3],'watch','files'),
      start(f,'brief as report','brief','report'),f.node('forwardEvent','events reported @report#reported',{
        binding:'report',event:'reported',offset:f.at('@report#reported')
      }),f.node('handler',line,{when:['files','scanned'],success:[],first:path(f.call('report','review'),[{fields:[
        field(f,'path','.path'),field(f,'change','.change'),field(f,'notes','@book.active')
      ]}])})])
  }
  const ci = `from . use git, node

git as git
node as node

`
  const program = `operations run --commit (
  -> @git:checkout
  -> @node:test
)`
  for (const changed of [false,true]) {
    const line = changed ? program.replace('--commit','--commit --branch').replace('-> @node:test',
      '-> { ref: $commit, tree: .root } -> { head: .ref, branch: $branch } -> @node:build\n  -> @node:test') : program
    const f = file(ci + line + '\n','ci/programs/checks.fab',changed ? 'changed' : 'original')
    const maps = changed ? [{fields:[field(f,'ref','$commit'),field(f,'tree','.root')]},
      {fields:[field(f,'head','.ref'),field(f,'branch','$branch')]}] : []
    f.run([imports(f,['git','node']),start(f,'git as git','git','git'),start(f,'node as node','node','node'),
      f.node('operation',line,{operation:'run',offset:f.at('('),
        flags:(changed ? ['--commit','--branch'] : ['--commit']).map(flag => ({flag,offset:f.at(flag)})),
        first:path(f.call('git','checkout')),success:[...(changed ? [path(f.call('node','build'),maps)] : []),path(f.call('node','test'))]
      })])
    f.operation('node','test')
  }
  for (const [revision,line] of [['missing','on @files#scanned -> @right:'],['split','on @files#scanned ->\n  @right:review']]) {
    const neighbor = 'on @right#done -> @left:finish'
    const f = file(`${header}${line}\n${neighbor}\n`,decisionPath,revision)
    f.broken(simple(f,neighbor,['right','done'],'left','finish'))
  }
}
