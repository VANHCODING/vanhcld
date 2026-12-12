const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../assets/core.js');
const event = (changes = {}) => ({
  id: 'event-1',
  date: '2026-11-16',
  title: 'Gặp bạn',
  time: '09:30',
  color: 'olive',
  notes: '',
  ...changes,
});
const transaction = (changes = {}) => ({
  id: 'money-1',
  date: '2026-11-16',
  type: 'expense',
  amount: 200000,
  category: 'food',
  note: 'Ăn trưa',
  ...changes,
});
const dataset = (changes = {}) => ({
  ...core.emptyData(),
  events: [event()],
  transactions: [transaction()],
  ...changes,
});

test('Leap years, impossible dates and application boundaries', () => {
  assert.equal(core.daysInMonth(2024, 1), 29);
  assert.equal(core.daysInMonth(2025, 1), 28);
  assert.ok(core.parseDate('2024-02-29'));
  for (const date of [
    '2025-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-20',
    '2026-01-00',
    '2026-1-01',
    '',
    null,
  ])
    assert.equal(core.parseDate(date), null);
  assert.equal(core.supportedDate('2019-12-31'), false);
  assert.equal(core.supportedDate('2020-01-01'), true);
  assert.equal(core.supportedDate('2050-12-31'), true);
  assert.equal(core.supportedDate('2051-01-01'), false);
});
test('Month navigation crosses years in both directions', () => {
  assert.deepEqual(core.moveMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(core.moveMonth(2026, 0, -1), { year: 2025, month: 11 });
});
test('All 372 month grids contain 42 consecutive days and start on Monday', () => {
  for (let year = 2020; year <= 2050; year++)
    for (let month = 0; month < 12; month++) {
      const grid = core.monthGrid(year, month);
      assert.equal(grid.length, 42);
      assert.equal(new Date(core.parseDate(grid[0]).epoch * 86400000).getUTCDay(), 1);
      assert.equal(
        grid.filter((date) => date.startsWith(`${year}-${core.pad(month + 1)}-`)).length,
        core.daysInMonth(year, month),
      );
      grid
        .slice(1)
        .forEach((date, index) =>
          assert.equal(core.parseDate(date).epoch - core.parseDate(grid[index]).epoch, 1),
        );
    }
});
test('Zero-data totals and money formatting never produce invalid numbers', () => {
  assert.deepEqual(core.totals([]), { income: 0, expense: 0, balance: 0, count: 0 });
  assert.equal(core.compactMoney(-200000), '-200k');
  assert.equal(core.compactMoney(1500000), '+1.5tr');
  assert.equal(core.compactMoney(50000), '+50k');
  assert.equal(core.compactMoney(0), '0đ');
  assert.match(core.currency(0), /0/);
});
test('Income and expenses on a day are netted accurately', () => {
  assert.deepEqual(
    core.totals([transaction(), transaction({ id: 'income', type: 'income', amount: 500000 })]),
    { income: 500000, expense: 200000, balance: 300000, count: 2 },
  );
});
test('Category totals group and rank by amount without counting transfers or opposite flows', () => {
  const records = [
    transaction({ amount: 50 }),
    transaction({ amount: 20 }),
    transaction({ category: 'other', amount: 60 }),
    transaction({ type: 'income', category: 'other', amount: 90 }),
    transaction({ type: 'transfer', amount: 100 }),
  ];
  const totals = (type) => core.categoryTotals(records, type).map(({ id, amount }) => [id, amount]);
  assert.deepEqual(totals('expense'), [['food', 70], ['other', 60]]);
  assert.deepEqual(totals('income'), [['other', 90]]);
  assert.deepEqual(totals('transfer'), []);
});
test('Month/year filters do not mix periods', () => {
  const records = [
    transaction(),
    transaction({ id: 'dec', date: '2026-12-01' }),
    transaction({ id: 'jan', date: '2027-01-01' }),
  ];
  assert.equal(core.periodTransactions(records, 2026, 10).length, 1);
  assert.equal(core.periodTransactions(records, 2026).length, 2);
  assert.equal(core.periodTransactions(records, 2030).length, 0);
});
test('Fund balances carry through empty months and across years without pulling in later transactions', () => {
  const records = [
    transaction(),
    transaction({ id: 'nov', type: 'income', fund: 'savings', category: 'salary', amount: 500000 }),
    transaction({ id: 'dec', date: '2026-12-01', fund: 'savings', amount: 100000 }),
    transaction({ id: 'feb', date: '2027-02-01', fund: 'living', amount: 30000 }),
    transaction({ id: 'mar', date: '2027-03-01', type: 'income', fund: 'living', category: 'family', amount: 80000 }),
  ];
  const { transactions } = core.validateData(dataset({ transactions: records }));
  const balances = (year, month) => Object.fromEntries(
    core.fundBalances(transactions, year, month).map(({ id, amount }) => [id, amount]),
  );
  assert.equal(core.fundId(transactions[0]), 'general');
  assert.equal(transactions[1].fund, 'general');
  assert.equal(transactions[4].fund, 'living');
  assert.equal(balances(2026, 10).general, 300000);
  assert.deepEqual(balances(2027, 0), { general: 200000, living: 0 });
  assert.equal(balances(2027, 1).living, -30000);
  assert.equal(balances(2027).living, 50000);
  const personal = (year, month) => {
    const { amount, available, spent } = core.fundBalances(transactions, year, month)
      .find(({ id }) => id === 'general');
    return { amount, available, spent };
  };
  assert.deepEqual(personal(2026, 11), { amount: 200000, available: 300000, spent: 100000 });
  assert.deepEqual(personal(2027, 0), { amount: 200000, available: 200000, spent: 0 });
  assert.deepEqual(personal(2026), { amount: 200000, available: 500000, spent: 300000 });
  assert.throws(
    () => core.validateData(dataset({ transactions: [transaction({ fund: 'unknown' })] })),
    /Quỹ giao dịch/,
  );
});
test('Legacy categories and retired funds merge while transaction identities and totals survive', () => {
  const records = [
    transaction({ id: 'shop', category: 'shopping', fund: 'savings' }),
    transaction({ id: 'bill', category: 'bills', fund: 'emergency' }),
    transaction({ id: 'fun', category: 'entertainment', fund: 'living' }),
    transaction({ id: 'work', type: 'income', category: 'side-income', fund: 'general' }),
    transaction({ id: 'salary', type: 'income', category: 'salary' }),
  ];
  const result = core.validateData(dataset({ transactions: records }));
  assert.deepEqual(result.transactions.map(({ id, category, fund }) => [id, category, fund]), [
    ['shop', 'personal-spending', 'general'],
    ['bill', 'personal-spending', 'general'],
    ['fun', 'personal-spending', 'living'],
    ['work', 'salary', 'general'],
    ['salary', 'salary', undefined],
  ]);
  assert.deepEqual(core.totals(result.transactions), core.totals(records));
  assert.deepEqual(core.validateData(result), result);
  assert.deepEqual(core.mergeData(result, dataset({ transactions: records })), result);
});
test('Money input accepts only positive integer VND with correct grouping', () => {
  for (const value of [
    '0',
    '-1',
    '-200,000',
    '1.5',
    '1.000',
    '1e6',
    'NaN',
    'Infinity',
    'undefined',
    '12,34',
    '1,00,000',
    '1000000000000',
    '',
    ' ',
    '9'.repeat(100),
  ])
    assert.equal(core.parseAmount(value), null, value);
  assert.equal(core.parseAmount('200,000'), 200000);
  assert.equal(core.parseAmount('1500000'), 1500000);
  assert.equal(core.parseAmount('999,999,999,999'), core.MAX_AMOUNT);
});
test('Backup round-trip is lossless, detached and safe for literal HTML content', () => {
  const payload = '<img src=x onerror=alert(1)> & " </script>';
  const source = dataset({
    events: [event({ title: payload, notes: payload })],
    transactions: [transaction({ note: payload })],
  });
  const restored = core.validateData(JSON.parse(JSON.stringify(source)));
  assert.deepEqual(restored, source);
  assert.notEqual(restored.events[0], source.events[0]);
  assert.equal(restored.events[0].notes, payload);
});
test('Import rejects invalid amounts, categories, dates, IDs, times, enums and lengths', () => {
  for (const amount of [0, -1, 0.5, '200000', null, NaN, Infinity, Number.MAX_SAFE_INTEGER])
    assert.throws(() => core.validateData(dataset({ transactions: [transaction({ amount })] })));
  for (const changes of [
    { category: '__proto__' },
    { date: '2026-02-30' },
    { type: 'gift' },
    { id: '<script>' },
    { note: 'x'.repeat(251) },
  ])
    assert.throws(() => core.validateData(dataset({ transactions: [transaction(changes)] })));
  for (const changes of [
    { title: '  ' },
    { time: '24:00' },
    { time: '12:60' },
    { color: 'red' },
    { notes: 'x'.repeat(1001) },
  ])
    assert.throws(() => core.validateData(dataset({ events: [event(changes)] })));
  assert.throws(() => core.validateData(dataset({ events: [event(), event()] })));
  assert.throws(() => core.validateData(dataset({ version: 2 })));
  assert.throws(() => core.validateData(dataset({ app: 'other' })));
  assert.throws(() => core.validateData({}));
  assert.throws(() => core.validateData(null));
  assert.throws(() => core.validateData(dataset({ settings: { theme: 'unknown' } })));
});
test('Import whitelists fields and discards prototype/HTML metadata', () => {
  const source = JSON.parse(JSON.stringify(dataset()));
  source.events[0].html = '<script>alert(1)</script>';
  source.extra = 'unexpected';
  assert.equal(core.validateData(source).extra, undefined);
  assert.equal(core.validateData(source).events[0].html, undefined);
});
test('Merge is idempotent, keeps local IDs and validates final storage limits', () => {
  const current = dataset();
  const incoming = dataset({
    events: [event({ title: 'Updated elsewhere' }), event({ id: 'event-2' })],
  });
  const merged = core.mergeData(current, incoming);
  assert.equal(merged.events.length, 2);
  assert.equal(merged.events[0].title, current.events[0].title);
  assert.deepEqual(core.mergeData(merged, incoming), merged);
  const maximum = dataset({
    events: [],
    transactions: Array.from({ length: 5000 }, (_, index) => transaction({ id: `money-${index}` })),
  });
  assert.throws(() =>
    core.mergeData(maximum, dataset({ events: [], transactions: [transaction({ id: 'new' })] })),
  );
  assert.ok(
    Number.isSafeInteger(
      core.totals(maximum.transactions.map((item) => ({ ...item, amount: core.MAX_AMOUNT })))
        .expense,
    ),
  );
});
test('Replace removes local data but preserves local theme', () => {
  const current = dataset({ settings: { theme: 'dark' } });
  const replaced = core.mergeData(current, core.emptyData(), true);
  assert.equal(replaced.events.length, 0);
  assert.equal(replaced.transactions.length, 0);
  assert.equal(replaced.settings.theme, 'dark');
});
test('Search is accent-insensitive and type, category and fund filters compose', () => {
  const records = [
    transaction(),
    transaction({ id: 'income', type: 'income', category: 'salary', note: 'Thưởng tháng 11', fund: 'living' }),
  ];
  assert.equal(core.filterTransactions(records, { query: 'an trua' }).length, 1);
  assert.equal(
    core.filterTransactions(records, { query: 'luong', type: 'income', category: 'salary', fund: 'living' }).length,
    1,
  );
  assert.equal(core.filterTransactions(records, { query: 'not found' }).length, 0);
  assert.equal(core.filterTransactions(records, { type: 'expense', category: 'salary' }).length, 0);
  assert.deepEqual(core.filterTransactions(records, { fund: 'general' }), [records[0]]);
  assert.deepEqual(core.filterTransactions(records, { fund: 'living' }), [records[1]]);
  assert.deepEqual(core.filterTransactions(records, { query: 'sinh hoat 16/11/2026 thu nhap' }), [records[1]]);
  assert.deepEqual(core.filterTransactions(records, { query: '200.000    an   ca nhan' }), [records[0]]);
  assert.deepEqual(core.filterTransactions(records, { query: '200,000' }), records);
  const notedAmount = transaction({ note: 'Dự tính 150.000' });
  assert.deepEqual(core.filterTransactions([notedAmount], { query: '150.000' }), [notedAmount]);
});

test('A single transfer changes both funds and preserves income, expenses and budget spending', () => {
  const transfer = transaction({
    id: 'transfer', date: '2026-11-16', type: 'transfer', amount: 100000,
    fund: 'general', toFund: 'living', note: '',
  });
  const records = [
    transaction({ id: 'salary', type: 'income', amount: 500000, category: 'salary' }),
    transaction(), transfer,
  ];
  const { income, expense, balance } = core.totals(records);
  assert.deepEqual({ income, expense, balance }, { income: 500000, expense: 200000, balance: 300000 });
  for (const month of [10, 11, null]) {
    assert.deepEqual(core.fundBalances(records, 2026, month).map(({ amount }) => amount), [200000, 100000]);
  }
  assert.deepEqual(core.filterTransactions(records, { type: 'transfer', fund: 'living', query: 'chuyen quy' }), [transfer]);
  const budget = { date: '2026-11-01', scope: 'fund', key: 'general', amount: 250000 };
  assert.deepEqual(core.budgetStatus(budget, records), { spent: 200000, remaining: 50000, percent: 80 });
  assert.deepEqual(core.budgetStatus({ ...budget, date: '2026-12-01' }, records),
    { spent: 0, remaining: 250000, percent: 0 });
  assert.throws(() => core.validateData(dataset({ transactions: [{ ...transfer, toFund: 'general' }] })));
});

test('A monthly item clamps to the last day and keeps its posting ID when the rule changes', () => {
  const rule = {
    id: 'monthly', date: '2027-01-31', type: 'expense', amount: 20000,
    category: 'food', fund: 'general', note: 'Tiền ăn', interval: 1,
  };
  const budget = {
    id: core.budgetId('2027-02-01', 'category', 'food'), date: '2027-02-01',
    scope: 'category', key: 'food', amount: 100000,
  };
  const incoming = dataset({ budgets: [budget], recurring: [rule] });
  assert.deepEqual(core.recurringForMonth([rule], 2026, 11, new Set()), []);
  const [february] = core.recurringForMonth([rule], 2027, 1, new Set());
  assert.equal(february.date, '2027-02-28');
  assert.equal(core.recurringForMonth([rule], 2028, 1, new Set())[0].date, '2028-02-29');
  const quarterly = { ...rule, interval: 3 };
  assert.deepEqual(core.recurringForMonth([quarterly], 2027, 1, new Set()), []);
  assert.equal(core.recurringForMonth([quarterly], 2027, 3, new Set())[0].date, '2027-04-30');
  assert.deepEqual(core.recurringForMonth([{ ...rule, date: '2027-01-15' }], 2027, 1, new Set([february.id])), []);
  const merged = core.mergeData(core.emptyData(), incoming);
  assert.deepEqual(merged.recurring, [rule]);
  assert.deepEqual(merged.budgets, [budget]);
  assert.deepEqual(core.mergeData(merged, incoming), merged);
  assert.deepEqual(core.mergeData(merged, core.emptyData(), true), core.emptyData());
  assert.throws(() => core.validateData({ ...incoming, budgets: [{ ...budget, id: 'wrong' }] }));
});
