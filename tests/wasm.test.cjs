const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../assets/core.js');
const rust = require('../assets/flow-wasm.js');

test('Rust calendar and JavaScript date formatting agree across all supported dates', () => {
  assert.ok(rust.memory instanceof WebAssembly.Memory);
  for (let epoch = Date.UTC(2020, 0, 1) / 86400000; epoch < Date.UTC(2051, 0, 1) / 86400000; epoch++) {
    assert.equal(core.parseDate(core.fromEpoch(epoch)).epoch, epoch);
  }
  assert.equal(core.parseDate('2100-02-29'), null);
  assert.equal(core.daysInMonth(2000, 1), 29);
});

test('Android alarm preview agrees with native wall-clock handling for leap day', () => {
  const date = '2028-03-01';
  const check = (time, reminderMinutes, hour, minute) => {
    const at = core.reminderTime({date, time, reminderMinutes});
    assert.equal(core.dateKey(at), '2028-02-29');
    assert.equal(at.getHours(), hour);
    assert.equal(at.getMinutes(), minute);
  };
  check('00:05', 15, 23, 50);
  check('', 1440, 8, 0);
  assert.throws(() => core.reminderTime({date, time:'12:00', reminderMinutes:7}));
});

test('A full ledger retains integer precision and resets between views', () => {
  const items = Array.from({length:5000}, (_, i) => ({
    type: i % 5 ? 'income' : 'expense', amount: core.MAX_AMOUNT, date:'2028-02-29', fund:'living',
  }));
  const amounts = core.totals(items);
  assert.equal(amounts.balance, 3000 * 999999999999);
  const fund = (year, month) => core.fundBalances(items, year, month)[1];
  assert.equal(fund(2028, 0).amount, 0);
  assert.equal(fund(2028, 1).amount, amounts.balance);
  assert.equal(fund(2028, 2).amount, amounts.balance);
  assert.equal(fund(2028, 2).spent, 0);
  assert.equal(fund(2028, null).spent, amounts.expense);
  assert.equal(core.totals([]).balance, 0);
});
