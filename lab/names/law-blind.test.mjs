import test from 'node:test';
import assert from 'node:assert/strict';
import { atRecipients } from './law-subject.mjs';

const copy = value => JSON.parse(JSON.stringify(value));

function scenario(label, expected, edit) {
  test(label, () => {
    const flows = { project: 'p', a1: 'a', idle: 'i' };
    const books = { A: 'one', B: 'two', spare: 'three' };
    const check = atRecipients(flows, books);
    const first = { id: '1', actor: 'ada', name: 'notes', text: 'Cart', notebook: 'one' };
    const loose = { id: '2', actor: 'noor', name: 'other', text: 'Draft', notebook: null };
    const held = { id: '3', actor: 'scout', name: 'notes', text: 'Later', notebook: 'two' };
    const next = { id: '4', actor: 'ada', name: 'notes', text: 'Tests', notebook: 'one' };
    const last = { id: '5', actor: 'noor', name: 'other', text: 'Review', notebook: 'two' };
    const plan = {
      prepared: [
        { flow: 'p', ...first }, { flow: 'a', ...loose }, { flow: 'p', ...held },
        { flow: 'p', ...next }, { flow: 'a', ...last },
      ],
      sent: ['4', '5', '1'],
    };
    const evidence = {
      flows, books,
      prepared: { project: [first, held, next], a1: [loose, last], idle: [] },
      received: {
        A: [{ id: '4', text: 'Tests' }, { id: '1', text: 'Cart' }],
        B: [{ id: '5', text: 'Review' }], spare: [],
      },
    };
    edit(evidence, plan);
    assert.equal(check(plan, evidence), expected);
  });
}

scenario('mixed bindings, held work and independent send order', 'pass', e => { e.result = 'fail'; });
scenario('copied readings and reordered address keys', 'pass', (e, p) => {
  Object.assign(e, copy(e));
  Object.assign(p, copy(p));
  e.flows = { idle: 'i', a1: 'a', project: 'p' };
  e.books = { spare: 'three', B: 'two', A: 'one' };
});
scenario('empty plan and all journals empty', 'pass', (e, p) => {
  p.prepared = []; p.sent = [];
  e.prepared.project = []; e.prepared.a1 = [];
  e.received.A = []; e.received.B = [];
});

scenario('unknown preparation in idle flow', 'fail', e => {
  e.prepared.idle.push({ ...e.prepared.project[0], id: '6' });
});
scenario('unknown delivery among expected receipts', 'fail', e => {
  e.received.A.splice(1, 0, { id: '6', text: 'Extra' });
});
scenario('unknown delivery in unused book', 'fail', e => e.received.spare.push({ id: '7', text: 'More' }));
scenario('duplicate preparation', 'fail', e => e.prepared.project.unshift(copy(e.prepared.project[0])));
scenario('duplicate delivery', 'fail', e => e.received.B.push(copy(e.received.B[0])));
scenario('delivery copied to another book', 'fail', e => e.received.B.push(copy(e.received.A[0])));
scenario('held work delivered to its bound book', 'fail', e => e.received.B.push({ id: '3', text: 'Later' }));
scenario('unbound work leaked after another binding', 'fail', e => e.received.B.push({ id: '2', text: 'Draft' }));
scenario('unbound preparation absent', 'fail', e => e.prepared.a1.shift());
scenario('unbound preparation retroactively bound', 'fail', e => { e.prepared.a1[0].notebook = 'two'; });
scenario('held preparation absent', 'fail', e => e.prepared.project.splice(1, 1));
scenario('preparation moved between flows', 'fail', e => e.prepared.project.push(e.prepared.a1.pop()));
scenario('preparations reversed within flow', 'fail', e => e.prepared.project.reverse());
scenario('receipts in preparation order instead of sent order', 'fail', e => e.received.A.reverse());
scenario('sent work missing from book', 'fail', e => e.received.B.pop());
scenario('wrong preparation actor', 'fail', e => { e.prepared.project[0].actor = 'scout'; });
scenario('wrong preparation name', 'fail', e => { e.prepared.project[0].name = 'other'; });
scenario('wrong preparation text', 'fail', e => { e.prepared.project[0].text = 'Changed'; });
scenario('wrong receipt text', 'fail', e => { e.received.A[0].text = 'Changed'; });
scenario('wrong bound address', 'fail', e => { e.prepared.project[0].notebook = 'two'; });

scenario('original flow map mutated in place', 'fail', e => { e.flows.idle = 'j'; });
scenario('original book map mutated in place', 'fail', e => { e.books.spare = 'four'; });
scenario('missing idle flow journal', 'inconclusive', e => { delete e.prepared.idle; });
scenario('missing unused book journal outweighs leak', 'inconclusive', e => {
  delete e.received.spare;
  e.received.A.push({ id: '2', text: 'Draft' });
});
scenario('missing address map', 'inconclusive', e => { delete e.flows; });
scenario('malformed receipt', 'inconclusive', e => { delete e.received.B[0].text; });
scenario('plan sends unbound work', 'inconclusive', (_, p) => p.sent.push('2'));
scenario('plan repeats preparation ID', 'inconclusive', (_, p) => { p.prepared[2].id = '1'; });
scenario('plan sends unknown ID', 'inconclusive', (_, p) => p.sent.push('6'));
