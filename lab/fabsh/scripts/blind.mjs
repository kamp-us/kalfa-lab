import assert from 'node:assert/strict'

export async function check({read, hint}) {
  const prefix = `from . use watch, reviewer
watch --path "./exports" as files
reviewer as left
reviewer as right
`
  const forward = 'operations resolve @right:answer'
  const review = 'on @files#scanned -> @right:review'
  const ask = 'on @right#asks -> ? -> @right:answer'
  const decision = `${prefix}${forward}\n${review}\n${ask}\n`
  const handle = (path, revision) => ({path, revision})
  const original = handle('questions/decision.fab', 'one')
  const tags = ['handler','question','operation','forwardOperation','forwardEvent','eventDeclaration']
  function span(range, h, start, end) {
    assert.equal(range.source.path, h.path)
    assert.equal(range.source.revision, h.revision)
    assert.equal(range.start, start)
    assert.equal(range.end, end)
  }
  function meaning(node) {
    if (Array.isArray(node)) return node.map(meaning)
    if (!node || typeof node !== 'object') return node
    const keys = ['_tag','when','first','success','refusal','tag','errorHandler','failure','call','target','offset','name','operation','flags','flag','binding','alias','event','final','fields','maps','emit','field','argument','outputBinding']
    return Object.fromEntries(keys.filter(k => node[k] != null).map(k => [k,meaning(node[k])]))
  }
  function inspect(text, h, r, expected) {
    let end = 0
    for (const {raw,kind,range} of r.tokens) {
      assert.ok(kind != null)
      assert.ok(range.start >= end)
      span(range,h,range.start,range.start + raw.length)
      assert.equal(text.slice(range.start, range.end),raw)
      end = range.end
    }
    assert.ok(end > 0)
    end = 0
    for (const n of r.nodes) {
      const {start,end:stop} = n.range
      assert.ok(start >= end && stop > start && stop <= text.length)
      span(n.range,h,start,stop)
      assert.ok(r.tokens.some(t => t.range.start === start))
      assert.ok(r.tokens.some(t => t.range.end === stop))
      end = stop
    }
    const semantic = nodes => nodes.filter(n => tags.includes(n._tag)).map(meaning)
    assert.deepEqual(semantic(r.normalized),semantic(r.nodes))
    if (expected) {
      assert.equal(r.faults.length,0,text)
      assert.deepEqual(r.nodes.filter(n => tags.includes(n._tag)).map(n => n._tag),expected)
    } else {
      assert.ok(r.faults.length > 0)
      for (const f of r.faults) {
        const {start,end} = f.range
        assert.ok(0 <= start && start <= end && end <= text.length)
        span(f.range,h,start,end)
      }
    }
    return (tag, fragment) => {
      const start = text.indexOf(fragment)
      assert.notEqual(start,-1)
      const node = r.nodes.find(n => n._tag === tag && n.range.start === start)
      assert.ok(node,fragment)
      span(node.range,h,start,start + fragment.length)
      const normalized = r.normalized.filter(n => n._tag === tag && n.range.start === start)
      assert.equal(normalized.length,1)
      span(normalized[0].range,h,start,start + fragment.length)
      return node
    }
  }
  const parse = async (text,h,expected) => inspect(text,h,await read(text,'script',h),expected)
  function call(c,text,target,from = 0) {
    const spelling = '@' + target.join(':')
    assert.deepEqual(c.target,target)
    const at = text.indexOf(spelling,from)
    assert.ok(at >= 0)
    assert.equal(c.offset,at)
  }
  async function completion(text,h,at,actor,name) {
    assert.equal(text.slice(at,at+name.length),name)
    const result = await hint(text,'script',at+2,h)
    assert.equal(result.expected,'operation')
    assert.equal(result.actor,actor)
    span(result.range,h,at,at+name.length)
  }
  function checkReview(get,text) {
    const n = get('handler',review)
    assert.deepEqual(n.when,['files','scanned'])
    assert.deepEqual(n.first.maps,[])
    assert.deepEqual(n.success,[])
    call(n.first.call,text,['right','review'])
  }
  function question(get,text,clause,actor) {
    const q = get('question',clause)
    assert.deepEqual(q.when,['right','asks'])
    assert.equal(q.offset,text.indexOf('?',text.indexOf(clause)))
    call(q.call,text,[actor,'answer'],q.offset)
  }
  const order = ['forwardOperation','handler','question']
  const initial = await read(decision,'script',original)
  function checkDecision(text,h,r,actor) {
    const get = inspect(text,h,r,order)
    const f = get('forwardOperation',forward.replace('right',actor))
    assert.equal(f.name,'resolve')
    call(f.call,text,[actor,'answer'])
    checkReview(get,text)
    question(get,text,ask,'right')
  }
  checkDecision(decision,original,initial,'right')
  await completion(decision,original,decision.lastIndexOf('answer'),'right','answer')
  const changed = decision.replace(forward,forward.replace('right','left'))
  const edited = handle(original.path,'two')
  checkDecision(changed,edited,await read(changed,'script',edited),'left')
  await completion(changed,edited,changed.indexOf('answer'),'left','answer')
  const grouped = 'on @right#asks (\n  -> ? -> @left:answer\n)'
  const moved = prefix.replace('exports','🎧exports') + `${grouped}\n${forward}\n${review}\n`
  const sibling = handle('questions/moved.fab','one')
  const mg = await parse(moved,sibling,['question','forwardOperation','handler'])
  question(mg,moved,grouped,'left')
  checkReview(mg,moved)
  await completion(moved,sibling,moved.indexOf('answer'),'left','answer')

  const wrapped = 'on @right#asks ( -> ? -> @right:answer )'
  const wrappedText = decision.replace(ask,wrapped)
  question(await parse(wrappedText,handle(original.path,'wrapped'),order),wrappedText,wrapped,'right')
  const bad = 'on @right#asks -> ? -> { path: .path } -> @right:answer'
  const broken = `${prefix}${forward}\n${bad}\n${review}\n`
  const bh = handle(original.path,'three')
  const br = await read(broken,'script',bh)
  checkReview(inspect(broken,bh,br),broken)
  const mark = broken.indexOf('?')
  const fault = br.faults.find(f => f.code === 'invalid-question')
  assert.ok(fault)
  span(fault.range,bh,mark,mark+1)
  for (const nodes of [br.nodes,br.normalized]) assert.ok(!nodes.some(n => n._tag === 'question'))
  const refusal = await hint(broken,'script',mark,bh)
  function corresponding(value) {
    if (!value || typeof value !== 'object') return false
    if (value.code === fault.code && value.range) {
      span(value.range,bh,mark,mark+1)
      return true
    }
    return Object.values(value).some(corresponding)
  }
  assert.ok(corresponding(refusal))
  await completion(broken,bh,broken.lastIndexOf(':review')+1,'right','review')
  for (const [revision,partial] of [['four','on @right#asks -> @right:'],['five','on @right#asks (\n  -> @right:answer']]) {
    const text = prefix + partial + '\n' + review + '\n'
    checkReview(await parse(text,handle(original.path,revision)),text)
  }
  await parse(decision.trimEnd().slice(0,-6),handle(original.path,'six'))
  const copy = handle('questions/copy.fab','one')
  checkDecision(decision,copy,await read(decision,'script',copy),'right')
  await completion(decision,copy,decision.lastIndexOf('answer'),'right','answer')
  checkDecision(decision,original,await read(decision,'script',original),'right')
  checkDecision(decision,original,initial,'right')

  const once = `from . use feedback, repair, checks

args --repository --intent --scope

feedback --repository $repository as pr
repair --repository $repository as repair
checks --repository $repository as verifier

operations receive @pr:receive
events reviewed! { commentId, evidence }

on @pr#commented (
  $comment -> { revision: .revision, problem: .body, intent: $intent, scope: $scope }
           -> @repair:propose
           -> @verifier:verify
           -> { commentId: $comment.id, evidence: .evidence }
           -> #reviewed!

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
`
  function field(f,text,name,source,after = 0) {
    assert.equal(f.name,name)
    assert.equal(f.field,source.split('.').at(-1).replace(/^\$/,''))
    const start = text.indexOf(source,after)
    assert.ok(start >= 0)
    assert.equal(f.offset,start)
  }
  const oh = handle('overnight/configured/once.fab','a')
  const og = await parse(once,oh,['forwardOperation','eventDeclaration','handler'])
  const decl = og('eventDeclaration','events reviewed! { commentId, evidence }')
  assert.equal(decl.name,'reviewed')
  assert.equal(decl.final,true)
  assert.deepEqual(decl.fields,['commentId','evidence'])
  const handler = og('handler',once.slice(once.indexOf('on @pr')).trimEnd())
  assert.deepEqual(handler.when,['pr','commented'])
  const map = handler.first.maps[0]
  assert.equal(map.binding.alias,'comment')
  assert.equal(map.fields.length,4)
  field(map.fields[0],once,'revision','.revision')
  field(map.fields[1],once,'problem','.body')
  for (const [i,key] of [[2,'intent'],[3,'scope']]) {
    field(map.fields[i],once,key,'$'+key)
    assert.equal(map.fields[i].argument,true)
  }
  call(handler.first.call,once,['repair','propose'])
  assert.equal(handler.success.length,2)
  call(handler.success[0].call,once,['verifier','verify'])
  const emit = handler.success[1]
  assert.equal(emit.emit.name,'reviewed')
  assert.equal(emit.emit.final,true)
  field(emit.maps[0].fields[0],once,'commentId','$comment.id')
  assert.equal(emit.maps[0].fields[0].alias,'comment')
  field(emit.maps[0].fields[1],once,'evidence','.evidence')
  assert.equal(handler.refusal.tag,'NeedsDecision')
  assert.equal(typeof handler.refusal.errorHandler,'number')
  const failure = handler.refusal.failure
  call(failure.call,once,['pr','flag'])
  field(failure.maps[0].fields[0],once,'commentId','$comment.id',once.indexOf('NeedsDecision'))
  assert.equal(failure.maps[0].fields[0].alias,'comment')
  field(failure.maps[0].fields[1],once,'reason','.reason')
  await completion(once,oh,once.indexOf(':flag')+1,'pr','flag')

  const overnight = `from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier

on @pr#commented (
  $comment -> @repair:propose
           -> @verifier:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
`
  const plain = await parse(overnight,handle('overnight/overnight.fab','a'),['handler'])
  const direct = plain('handler',overnight.slice(overnight.indexOf('on @pr')).trimEnd())
  assert.equal(direct.first.call.binding.alias,'comment')
  call(direct.first.call,overnight,['repair','propose'])
  assert.equal(direct.success.length,1)
  assert.equal(direct.refusal.tag,'NeedsDecision')
  call(direct.refusal.failure.call,overnight,['pr','flag'])

  const remind = `from . use watch, brief
use @book

watch --path "./exports" as files
brief as report

events reported @report#reported

on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)
`
  const rg = await parse(remind,handle('remind/remind.fab','a'),['forwardEvent','handler'])
  const fe = rg('forwardEvent','events reported @report#reported')
  assert.equal(fe.event,'reported')
  assert.equal(fe.binding.alias ?? fe.binding,'report')
  const route = rg('handler',remind.slice(remind.indexOf('on @files')).trimEnd()).first
  const notes = route.maps[0].fields[2]
  field(notes,remind,'notes','@book.active')
  assert.equal(notes.outputBinding.alias ?? notes.outputBinding,'book')
  call(route.call,remind,['report','review'])

  const checks = `from . use git, node

git as git
node as node

operations run --commit (
  -> @git:checkout
  -> @node:test
)
`
  for (const [rev,src,flags] of [['a',checks,['commit']],['b',checks.replace('--commit','--commit --branch'),['commit','branch']]]) {
    const get = await parse(src,handle('ci/programs/checks.fab',rev),['operation'])
    const op = get('operation',src.slice(src.indexOf('operations')).trimEnd())
    assert.equal(op.operation,'run')
    // Flags retain the authored `--`, unlike a start's argument names.
    assert.deepEqual(op.flags.map(f => f.flag),flags.map(name => `--${name}`))
    call(op.first.call,src,['git','checkout'])
    assert.equal(op.success.length,1)
    call(op.success[0].call,src,['node','test'])
  }
  const legacy = `from . use on\n\non as pr\n\non @pr#commented -> @pr:flag\n`
  const lh = handle('overnight/legacy.fab','a')
  const lr = await read(legacy,'script',lh)
  const lg = inspect(legacy,lh,lr,['handler'])
  const start = lr.nodes.find(n => n.range.start === legacy.indexOf('on as pr'))
  assert.ok(start)
  span(start.range,lh,legacy.indexOf('on as pr'),legacy.indexOf('on as pr')+8)
  call(lg('handler','on @pr#commented -> @pr:flag').first.call,legacy,['pr','flag'])
}
