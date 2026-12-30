(() => {
  const $ = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)];
  const click = s => $(s).click();
  const raw = () => JSON.parse($('#output').textContent);
  const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
  let scene, message, checks = 0;
  const highlights = {};
  function assert(ok, what) {
    if (!ok) throw Error(`${scene}: ${what}`);
    checks++;
  }
  function open(name) {
    scene = name;
    const button = all('nav button').find(b => b.textContent.trim() === name);
    assert(button, 'missing navigation button');
    button.click();
  }
  function code(row) {
    const copy = row.cloneNode(true);
    copy.querySelector('.ln').remove();
    return copy.textContent.trim();
  }
  function human(line, related) {
    const markers = line === 6
      ? { 6: 'on @pr#commented', 7: '@repair:propose', 8: '@verifier:verify' }
      : { 8: '$proposal ->', 10: 'on NeedsDecision', 11: 'reason: $proposal.patch' };
    const expected = [['primary', line], ...Object.entries(related).flatMap(([role, value]) =>
      role === 'sources' ? value.map(n => ['source', n]) : [[role, value]])];
    const links = () => all('#output button.link');
    assert($('#summary').textContent === '1 delivered', 'one delivery');
    assert(all('#source .primary, #source .related').length === expected.length, 'source highlight count');
    assert(links().length === expected.length, 'human location count');
    for (const [role, n] of expected) {
      const matches = links().filter(b => {
        const label = b.textContent;
        const location = label.split('overnight.fab').pop();
        return Number(location.match(/\d+/)?.[0]) === n &&
          (role === 'primary' || norm(label).includes(norm(role)));
      });
      assert(matches.length === 1, `${role} link for line ${n}`);
      matches[0].click();
      const selected = all('#source .row.selected');
      assert(selected.length === 1 && selected[0] === all('#source .row')[n - 1] &&
        +selected[0].querySelector('.ln').textContent === n, `${role} highlight on line ${n}`);
      const text = code(selected[0]);
      assert(text.includes(markers[n]), `${role} line ${n} must contain ${markers[n]}`);
      highlights[`${scene} ${role} ${n}`] = text;
    }
  }
  function verify(id, line, related, alreadyRaw = false) {
    if (!alreadyRaw) {
      assert($('#output .tag').textContent.includes(`fabsh/${id}`), 'current human code before switching views');
      click('#json');
    }
    const { relatedLocations, ...primary } = raw();
    const at = (obj, n) => obj?.location?.path === 'overnight.fab' && obj.location.line === n;
    assert(primary.code === `fabsh/${id}` && at(primary, line), `${id} primary`);
    if (id !== 'unhandled-error') {
      message ??= primary.message;
      assert(typeof message === 'string' && message.length && primary.message === message, 'primary message');
    }
    const roles = Object.keys(related);
    assert(roles.length ? relatedLocations && !Array.isArray(relatedLocations) &&
      Object.keys(relatedLocations).length === roles.length && roles.every(role => Object.hasOwn(relatedLocations, role))
      : relatedLocations === undefined, 'exact raw relatedLocations roles or omission');
    for (const role of roles) {
      const item = relatedLocations[role];
      const expected = related[role];
      if (role === 'sources') {
        assert(Array.isArray(item) && item.length === expected.length, 'sources array cardinality');
        expected.forEach((n, i) => assert(at(item[i], n), `sources[${i}] raw line ${n}`));
      } else {
        assert(at(item, expected), `${role} raw line ${expected}`);
      }
    }
    click('#human');
    assert($('#output .tag').textContent.includes(primary.code) &&
      $('#output h2').textContent === primary.message && $('#output .hint').textContent.includes(primary.hint),
      'human report matches raw code, message and hint');
    human(line, related);
  }
  function empty() {
    assert(!$('#source .primary, #source .related, #source .selected, #output .link'), 'stale location after rejection');
    assert($('#summary').textContent === '0 delivered · rejected', 'rejection summary');
  }
  const repair = alreadyRaw => verify('unavailable-value', 11, { declaration: 8, errorHandler: 10 }, alreadyRaw);
  const sources = (...lines) => ({ sources: lines });
  open('Repair refused');
  repair();
  click('#json');
  click('#change');
  const rejected = raw();
  assert(Array.isArray(rejected) && !rejected.length, 'omission must immediately show []');
  empty();
  click('#change');
  repair(true);
  click('#change');
  empty();
  assert($('#output').textContent.includes('errorHandler') && !$('#output').textContent.includes(message),
    'human view must replace the previous report on rejection');
  click('#change');
  human(11, { declaration: 8, errorHandler: 10 });
  for (let pass = 0; pass < 2; pass++) {
    open('Never declared');
    verify('unknown-name', 11, {});
    open('Missing handler');
    verify('unhandled-error', 6, sources(7, 8));
    for (const list of [sources(7), sources(7, 8)]) {
      click('#change');
      human(6, list);
      verify('unhandled-error', 6, list);
    }
    open('Repair refused');
    repair();
  }
  return { checks, highlights };
})()
