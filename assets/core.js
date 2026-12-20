/* Logic thuần: không truy cập DOM, không phụ thuộc múi giờ để tính ngày. */
const NhipCore = (() => {
  'use strict';
  const MIN_YEAR = 2020;
  const MAX_YEAR = 2050;
  const MAX_AMOUNT = 999999999999;
  const STORAGE_KEY = 'nhip.personal.v1';
  const REMINDER_MINUTES = [0, 5, 10, 15, 30, 60, 1440];
  const currencyFormatter = new Intl.NumberFormat('vi-VN');
  const COLORS = ['olive', 'blue', 'rose', 'amber'];
  const CATEGORIES = [
    { id: 'food', name: 'Ăn uống', color: '#bc7958', icon: 'cup' },
    { id: 'transport', name: 'Di chuyển', color: '#7098a5', icon: 'car' },
    { id: 'personal-spending', name: 'Chi tiêu cá nhân', color: '#b49bc1', icon: 'bag' },
    { id: 'education', name: 'Học tập', color: '#7592bd', icon: 'book' },
    { id: 'salary', name: 'Lương, thưởng và làm thêm', color: '#58836c', icon: 'wallet', income: true },
    { id: 'family', name: 'Tiền bố mẹ cho', color: '#86a68b', icon: 'wallet', income: true },
    { id: 'other', name: 'Khác', color: '#9a9890', icon: 'dots' },
  ];
  const FUNDS = [
    { id: 'general', name: 'Cá nhân' },
    { id: 'living', name: 'Sinh hoạt' },
  ];
  const DEFAULT_FUND = 'general';
  const RECURRING_INTERVALS = [
    { id: 1, name: 'Hằng tháng' },
    { id: 3, name: 'Mỗi 3 tháng' },
    { id: 6, name: 'Mỗi 6 tháng' },
    { id: 12, name: 'Hằng năm' },
  ];
  const validFund = (fund) => FUNDS.some(({ id }) => id === fund);
  const legacyCategories = new Map([
    ['shopping', 'personal-spending'],
    ['bills', 'personal-spending'],
    ['entertainment', 'personal-spending'],
    ['side-income', 'salary'],
  ]);
  const retiredFunds = new Set(['savings', 'emergency']);
  const fundId = (transaction) => transaction.fund ?? DEFAULT_FUND;
  const categoriesFor = (type) =>
    type === 'transfer' ? [] :
      CATEGORIES.filter((category) => category.id === 'other' || !!category.income === (type === 'income'));
  const pad = (value) => String(value).padStart(2, '0');
  const dateKey = (date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
      ? { year, month, day, epoch: Math.floor(date.getTime() / 86400000) }
      : null;
  }
  const supportedDate = (value) => {
    const date = parseDate(value);
    return !!date && date.year >= MIN_YEAR && date.year <= MAX_YEAR;
  };
  const fromEpoch = (epoch) => new Date(epoch * 86400000).toISOString().slice(0, 10);
  const daysInMonth = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  function monthGrid(year, month) {
    const first = Math.floor(Date.UTC(year, month, 1) / 86400000);
    const offset = (new Date(first * 86400000).getUTCDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, index) => fromEpoch(first - offset + index));
  }
  function moveMonth(year, month, delta) {
    const date = new Date(Date.UTC(year, month + delta, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
  }
  function emptyData() {
    return {
      app: 'nhip',
      version: 1,
      events: [],
      transactions: [],
      budgets: [],
      recurring: [],
      settings: { theme: 'light' },
      meta: { lastBackupAt: null },
    };
  }
  function ensure(condition, message) {
    if (!condition) throw new Error(message);
  }
  function text(value, max, label, required = false) {
    ensure(
      typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0),
      `${label} không hợp lệ.`,
    );
    return value.trim();
  }
  function validateAmount(amount) {
    ensure(
      Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT,
      'Số tiền phải là số nguyên dương, tối đa 999.999.999.999đ.',
    );
    return amount;
  }
  function budgetId(date, scope, key) {
    return `budget_${date}_${scope}_${key}`;
  }
  function validateData(input) {
    ensure(
      input && typeof input === 'object' && !Array.isArray(input),
      'Dữ liệu phải là một đối tượng JSON.',
    );
    ensure(
      input.app === 'nhip' && input.version === 1,
      'Đây không phải bản sao lưu Vanh Flow / Nhịp phiên bản 1.',
    );
    ensure(
      Array.isArray(input.events) && input.events.length <= 10000,
      'Danh sách sự kiện không hợp lệ hoặc vượt 10.000 mục.',
    );
    ensure(
      Array.isArray(input.transactions) && input.transactions.length <= 5000,
      'Danh sách giao dịch không hợp lệ hoặc vượt 5.000 mục.',
    );
    const optionalRecords = (key, limit) => {
      const records = Object.hasOwn(input, key) ? input[key] : [];
      ensure(Array.isArray(records) && records.length <= limit, 'Danh sách kế hoạch không hợp lệ hoặc quá dài.');
      return records;
    };
    const checkedDates = new Set();
    const readRecords = (records, reader) => {
      const ids = new Set();
      return records.map((record) => {
        ensure(
          record && typeof record === 'object' && !Array.isArray(record),
          'Mục dữ liệu không hợp lệ.',
        );
        ensure(
          typeof record.id === 'string' &&
            /^[a-zA-Z0-9_-]{1,80}$/.test(record.id) &&
            !ids.has(record.id),
          'ID dữ liệu không hợp lệ hoặc bị trùng.',
        );
        if (!checkedDates.has(record.date)) {
          ensure(supportedDate(record.date), 'Ngày phải hợp lệ và thuộc giai đoạn 2020–2050.');
          checkedDates.add(record.date);
        }
        ids.add(record.id);
        return { id: record.id, date: record.date, ...reader(record) };
      });
    };
    const events = readRecords(input.events, (event) => {
      ensure(
        typeof event.time === 'string' &&
          (event.time === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)),
        'Giờ sự kiện không hợp lệ.',
      );
      ensure(COLORS.includes(event.color), 'Nhãn màu không hợp lệ.');
      const reminder = Object.hasOwn(event, 'reminderMinutes');
      ensure(!reminder || REMINDER_MINUTES.includes(event.reminderMinutes), 'Mốc nhắc không hợp lệ.');
      return {
        title: text(event.title, 120, 'Tiêu đề', true),
        time: event.time,
        color: event.color,
        notes: text(event.notes, 1000, 'Ghi chú'),
        ...(reminder ? { reminderMinutes: event.reminderMinutes } : {}),
      };
    });
    const transactions = readRecords(input.transactions, (transaction) => {
      const { type } = transaction;
      const amount = validateAmount(transaction.amount);
      const note = text(transaction.note, 250, 'Ghi chú giao dịch');
      if (type === 'transfer') {
        const { fund, toFund } = transaction;
        ensure(validFund(fund) && validFund(toFund) && fund !== toFund, 'Hãy chọn hai quỹ khác nhau.');
        return { type, amount, fund, toFund, note };
      }
      ensure(
        type === 'income' || type === 'expense',
        'Loại giao dịch không hợp lệ.',
      );
      const category = legacyCategories.get(transaction.category) ?? transaction.category;
      const fund = retiredFunds.has(transaction.fund) ? DEFAULT_FUND : transaction.fund;
      ensure(CATEGORIES.some(({ id }) => id === category), 'Danh mục không hợp lệ.');
      ensure(
        fund === undefined || validFund(fund),
        'Quỹ giao dịch không hợp lệ.',
      );
      return {
        type,
        amount,
        category,
        ...(fund === undefined ? {} : { fund }),
        note,
      };
    });
    const budgets = readRecords(optionalRecords('budgets', 3000), ({ id, date, scope, key, amount }) => {
      ensure(
        date.endsWith('-01') && id === budgetId(date, scope, key) &&
          ((scope === 'fund' && validFund(key)) ||
            (scope === 'category' && categoriesFor('expense').some((category) => category.id === key))),
        'Phạm vi ngân sách không hợp lệ.',
      );
      return { scope, key, amount: validateAmount(amount) };
    });
    const recurring = readRecords(optionalRecords('recurring', 100), (rule) => {
      const { type, category, fund } = rule;
      ensure(rule.id.length <= 60, 'ID khoản định kỳ quá dài.');
      ensure(type === 'income' || type === 'expense', 'Khoản định kỳ phải là khoản thu hoặc chi.');
      ensure(validFund(fund), 'Quỹ giao dịch không hợp lệ.');
      ensure(categoriesFor(type).some(({ id }) => id === category), 'Danh mục không hợp lệ.');
      const interval = rule.interval ?? 1;
      ensure(RECURRING_INTERVALS.some(({ id }) => id === interval), 'Chu kỳ lặp không hợp lệ.');
      return { type, category, fund, interval, amount: validateAmount(rule.amount), note: text(rule.note, 250, 'Tên khoản định kỳ', true) };
    });
    const theme = input.settings?.theme ?? 'light';
    ensure(['light', 'dark', 'system'].includes(theme), 'Chế độ giao diện không hợp lệ.');
    const showLunar = input.settings?.showLunar ?? true;
    ensure(typeof showLunar === 'boolean', 'Tùy chọn âm lịch không hợp lệ.');
    const lastBackupAt = input.meta?.lastBackupAt ?? null;
    ensure(
      lastBackupAt === null ||
        (typeof lastBackupAt === 'string' &&
          lastBackupAt.length <= 40 &&
          Number.isFinite(Date.parse(lastBackupAt))),
      'Thời điểm sao lưu không hợp lệ.',
    );
    return {
      app: 'nhip',
      version: 1,
      events,
      transactions,
      budgets,
      recurring,
      settings: showLunar ? { theme } : { theme, showLunar },
      meta: { lastBackupAt },
    };
  }
  function mergeData(current, incoming, replace = false) {
    const imported = validateData(incoming);
    const merge = (existing, records) => {
      const ids = new Set(existing.map((record) => record.id));
      return [...existing, ...records.filter((record) => !ids.has(record.id))];
    };
    return validateData({
      ...current,
      events: replace ? imported.events : merge(current.events, imported.events),
      transactions: replace
        ? imported.transactions
        : merge(current.transactions, imported.transactions),
      budgets: replace ? imported.budgets : merge(current.budgets ?? [], imported.budgets),
      recurring: replace ? imported.recurring : merge(current.recurring ?? [], imported.recurring),
    });
  }
  function totals(transactions) {
    let income = 0;
    let expense = 0;
    for (const transaction of transactions) {
      if (transaction.type === 'income') income += transaction.amount;
      else if (transaction.type === 'expense') expense += transaction.amount;
    }
    return {
      income,
      expense,
      balance: income - expense,
      count: transactions.length,
    };
  }
  function categoryTotals(transactions, type) {
    const amounts = new Map();
    for (const record of transactions) {
      if (record.type !== type || type === 'transfer') continue;
      amounts.set(record.category, (amounts.get(record.category) ?? 0) + record.amount);
    }
    return CATEGORIES.filter(({ id }) => amounts.has(id))
      .map((category) => ({ ...category, amount: amounts.get(category.id) }))
      .sort((first, second) => second.amount - first.amount);
  }
  function periodTransactions(transactions, year, month = null) {
    const prefix = month === null ? String(year) : `${year}-${pad(month + 1)}`;
    return transactions.filter((transaction) => transaction.date.startsWith(`${prefix}-`));
  }
  function fundBalances(transactions, year, month = null) {
    const period = month === null ? String(year) : `${year}-${pad(month + 1)}`;
    const balances = new Map(FUNDS.map(({ id }) => [id, { available: 0, spent: 0 }]));
    for (const transaction of transactions) {
      const transactionPeriod = transaction.date.slice(0, period.length);
      if (transactionPeriod > period) continue;
      const balance = balances.get(fundId(transaction));
      if (transaction.type === 'income') balance.available += transaction.amount;
      else if (transaction.type === 'transfer') {
        balance.available -= transaction.amount;
        balances.get(transaction.toFund).available += transaction.amount;
      } else if (transactionPeriod === period) balance.spent += transaction.amount;
      else balance.available -= transaction.amount;
    }
    return FUNDS.map((fund) => {
      const { available, spent } = balances.get(fund.id);
      return { ...fund, available, spent, amount: available - spent };
    });
  }
  function budgetStatus(budget, transactions) {
    const spent = transactions.reduce((sum, record) => {
      const key = budget.scope === 'fund' ? fundId(record) : record.category;
      return record.type === 'expense' && key === budget.key &&
        record.date.slice(0, 7) === budget.date.slice(0, 7) ? sum + record.amount : sum;
    }, 0);
    return { spent, remaining: budget.amount - spent, percent: spent / budget.amount * 100 };
  }
  function recurringForMonth(rules, year, month, postedIds) {
    const prefix = `${year}-${pad(month + 1)}`;
    const lastDay = daysInMonth(year, month);
    return rules.flatMap((rule) => {
      const id = `rec_${year}${pad(month + 1)}_${rule.id}`;
      const start = parseDate(rule.date);
      const monthsSince = (year - start.year) * 12 + month + 1 - start.month;
      if (monthsSince < 0 || monthsSince % (rule.interval ?? 1) !== 0 || postedIds.has(id)) return [];
      const { type, category, fund, amount, note } = rule;
      const day = Math.min(start.day, lastDay);
      return [{ id, date: `${prefix}-${pad(day)}`, type, category, fund, amount, note }];
    });
  }
  const currency = (amount) => `${currencyFormatter.format(amount)} ₫`;
  function compactMoney(amount) {
    const absolute = Math.abs(amount);
    const divisor = absolute >= 1e9 ? 1e9 : absolute >= 1e6 ? 1e6 : absolute >= 1e3 ? 1e3 : 1;
    const suffix = divisor === 1e9 ? 'tỷ' : divisor === 1e6 ? 'tr' : divisor === 1e3 ? 'k' : 'đ';
    const rounded = Number(
      (absolute / divisor).toFixed(absolute / divisor < 10 && divisor > 1 ? 2 : 1),
    );
    return `${amount < 0 ? '-' : amount > 0 ? '+' : ''}${rounded}${suffix}`;
  }
  function parseAmount(value) {
    if (typeof value !== 'string' || !/^(\d+|\d{1,3}(,\d{3})+)$/.test(value)) return null;
    const amount = Number(value.replaceAll(',', ''));
    return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT ? amount : null;
  }
  function searchText(value) {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replaceAll('đ', 'd')
      .replaceAll('Đ', 'D')
      .toLowerCase();
  }
  function transactionText(transaction) {
    const typeLabel = { income: 'Thu nhập khoản thu', expense: 'Chi tiêu khoản chi', transfer: 'Chuyển quỹ' }[transaction.type];
    const categoryLabel = CATEGORIES.find(({ id }) => id === transaction.category)?.name ?? '';
    const funds = FUNDS.filter(({ id }) => id === fundId(transaction) || id === transaction.toFund);
    const [year, month, day] = transaction.date.split('-');
    return searchText(
      `${transaction.note} ${typeLabel} ${categoryLabel} ${funds.map(({ name }) => name).join(' ')} ${transaction.date} ${day}/${month}/${year} ${Number(day)}/${Number(month)}/${year} ${transaction.amount}`,
    );
  }
  // Các bản ghi từ validateData là đối tượng mới mỗi lần lưu hoặc đồng bộ.
  function filterTransactions(transactions, { query = '', type = '', category = '', fund = '' } = {}, searchIndex) {
    const terms = searchText(query).trim().split(/\s+/).filter(Boolean).map((term) => ({
      term,
      ungrouped: /^\d{1,3}(?:[.,]\d{3})+$/.test(term) ? term.replace(/[.,]/g, '') : '',
    }));
    return transactions
      .filter((transaction) => {
        if ((type && transaction.type !== type) ||
            (category && transaction.category !== category) ||
            (fund && fundId(transaction) !== fund && transaction.toFund !== fund)) return false;
        if (!terms.length) return true;
        let searchable = searchIndex?.get(transaction);
        if (searchable === undefined) {
          searchable = transactionText(transaction);
          searchIndex?.set(transaction, searchable);
        }
        return terms.every(({ term, ungrouped }) =>
          searchable.includes(term) || (ungrouped && searchable.includes(ungrouped)));
      })
      .sort(
        (first, second) =>
          second.date.localeCompare(first.date) || second.id.localeCompare(first.id),
      );
  }
  return {
    MIN_YEAR,
    MAX_YEAR,
    MAX_AMOUNT,
    STORAGE_KEY,
    REMINDER_MINUTES,
    COLORS,
    CATEGORIES,
    FUNDS,
    DEFAULT_FUND,
    RECURRING_INTERVALS,
    fundId,
    categoriesFor,
    budgetId,
    budgetStatus,
    recurringForMonth,
    pad,
    dateKey,
    parseDate,
    supportedDate,
    fromEpoch,
    daysInMonth,
    monthGrid,
    moveMonth,
    emptyData,
    validateData,
    mergeData,
    totals,
    categoryTotals,
    periodTransactions,
    fundBalances,
    currency,
    compactMoney,
    parseAmount,
    filterTransactions,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NhipCore;
