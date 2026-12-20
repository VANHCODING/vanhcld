const { test } = require('node:test');
const assert = require('node:assert/strict');
const sync = require('../assets/sync.js');

const code = 'VF1|demo.example.workers.dev|' + 'A'.repeat(43);
const records = (events) => ({ ...sync.empty(), events });
const original = { id: 'event1', title: 'Gốc', reminderMinutes: 10 };
const first = { ...original, title: 'Sửa trên web' };
const second = { ...original, title: 'Sửa trên máy tính' };

test('Merge offline edits, deletions, budgets, expenses and recurring items without preferences', () => {
  const old = records([original, { id: 'gone' }]);
  const local = { ...records([first, { id: 'gone' }]), transactions: [{ id: 't1' }], settings: {theme:'light'} };
  const remote = { ...records([original, { id: 'new' }]), recurring: [{ id: 'r1' }], budgets: [{ id:'b1' }] };
  const expected = { ...remote, events: [first, { id:'new' }], transactions: local.transactions };
  const out = sync.merge(old, local, remote);
  assert.deepEqual(out.conflicts, []);
  assert.deepEqual(out.result, expected);
  assert.deepEqual(sync.merge(expected, expected, expected).result, expected);
  assert.equal(sync.count(out.result), 5);
  assert.deepEqual(sync.records({ ...expected, settings: {}, meta: {} }), expected);
});

test('Resolve edits or delete-versus-edit only for the exact versions reviewed', () => {
  const base = records([original]);
  const local = records([first]);
  const remote = records([second]);
  for (const here of [local,sync.empty()]) {
    const [item] = sync.merge(base, here, remote).conflicts;
    assert.equal(item.name, 'events:event1');
    const decisions = new Map([[item.name, { pair: item.pair, side: 'local' }]]);
    assert.deepEqual(sync.merge(base, here, remote, decisions).result, here);
    assert.equal(sync.merge(base, here, records([{...second, reminderMinutes: 0}]), decisions).conflicts.length, 1);
    decisions.get(item.name).side = 'remote';
    assert.deepEqual(sync.merge(base, here, remote, decisions).result, remote);
  }
});

test('Pair only with an explicit valid Workers host; authenticate key, revision and ciphertext', async () => {
  const data = records([first]);
  const {key, url, token} = await sync.credentials(code);
  assert.equal(url, 'https://demo.example.workers.dev/v1/sync');
  assert.equal(key.extractable, false);
  assert.match(token, /^[a-f0-9]{64}$/);
  for (const invalid of [code.slice(0, -1), code.replace('.dev', '.dev.evil'), code.replace('demo', 'demo/a'), code.replace('demo.example.workers.dev', '127.0.0.1:8787')])
    await assert.rejects(sync.credentials(invalid), /không hợp lệ/);
  const body = await sync.seal(key, 2, data);
  assert.equal(new TextDecoder().decode(body).includes(first.title), false);
  assert.deepEqual(await sync.unseal(key, 2, body), data);
  await assert.rejects(sync.unseal(key, 1, body));
  const other = await sync.credentials(code.replace('AA', 'BB'));
  await assert.rejects(sync.unseal(other.key, 2, body));
  body[20] ^= 1;
  await assert.rejects(sync.unseal(key, 2, body));
});

test('Retry a simultaneous upload against the latest revision and keep both devices’ records', async t => {
  const session = await sync.credentials(code);
  const local = records([original]);
  const other = records([{id:'new'}]);
  const packet = await sync.seal(session.key, 1, other);
  const expected = records([...other.events, original]);
  const replies = [[204,0], [409,1], [200,1,packet], [204,2]];
  let applied;
  t.mock.method(globalThis, 'fetch', async (url, opt) => {
    const [status, revision, body] = replies.shift();
    assert.equal(opt.headers.Authorization, 'Bearer ' + session.token);
    if (revision === 2) {
      assert.equal(url, session.url + '?rev=1');
      assert.deepEqual(await sync.unseal(session.key, 2, opt.body), expected);
    }
    return new Response(body, {status, headers: {'X-Revision': String(revision)}});
  });
  const out = await sync.exchange(session, {
    read: () => local, validate: value => value, apply: value => { applied = value; },
  });
  assert.equal(replies.length, 0);
  assert.deepEqual(applied, expected);
  assert.deepEqual(out.session.base, expected);
  assert.equal(out.session.rev, 2);
});

test('Never write after an unexpected server rollback', async t => {
  const session = { ...await sync.credentials(code), rev: 4, base: records([original]) };
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {status:204, headers:{'X-Revision':'0'}}));
  await assert.rejects(sync.exchange(session, {}), /phiên bản/i);
  assert.equal(fetch.mock.callCount(), 1);
});
