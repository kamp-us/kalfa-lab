import assert from 'node:assert/strict'
import { history } from './subject.mjs'

// Even a matching notebook may not have received the test. Looking it up
// must not start it, or turn the checkout into a successful verdict.
const {sha,frames} = await history('B','missing')
const [checkout,test] = frames[0].inner
const [run] = frames[0].outer
assert.equal(test.operation,'test')
assert.deepEqual(frames.map(f => f.stop),['cut','pending','pending'])
for (const [i,frame] of frames.entries()) {
  const attempts = original => [original,...Array.from({length:i},() => ({...original,method:'lookup'}))]
  assert.deepEqual(frame.outer,attempts(run))
  assert.deepEqual(frame.inner,[checkout,...attempts(test)])
  assert.deepEqual(frame.handlers,['checkout'])
  assert.equal(frame.starts,0)
  assert.deepEqual(frame.exits,[])
  assert.deepEqual(frame.answers,[])
  assert.deepEqual(frame.reports,[])
  assert.deepEqual(frame.current,{commit:sha,verdict:'pending',evidence:null})
}
console.log('No Node receipt: two restarts, two lookups, no test or report.')

// Repeat the failed test with execFileSync. One reported failure and one
// observed asynchronous child would otherwise pass despite the second run.
await assert.rejects(history('B','repeat'), error => {
  assert.equal(error.code,'ERR_ASSERTION')
  assert.match(error.message,/test executions differ from observed starts/)
  assert.equal(error.actual,2)
  assert.equal(error.expected,1)
  return true
})
console.log('Caught a synchronous retry: two test executions for one observed start.')
