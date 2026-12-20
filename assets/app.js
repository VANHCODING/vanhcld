(() => {
  'use strict';
  if (window.top !== window.self) {
    const message = document.createElement('p');
    message.textContent = 'Hãy mở Vanh Flow trong một tab riêng.';
    document.body.replaceChildren(message);
    return;
  }
  const core = NhipCore;
  const MAX_BACKUP_BYTES = NhipBackup.MAX_BYTES;
  const lunar = NhipLunar;
  const $ = (selector) => document.querySelector(selector);
  const dayDialog = $('#dayDialog');
  let data = core.emptyData();
  let loadedRaw = null;
  let storageFault = '';
  let rawRecovery = null;
  let todayKey = core.dateKey(new Date());
  let displayedYear = Math.min(core.MAX_YEAR, Math.max(core.MIN_YEAR, new Date().getFullYear()));
  let displayedMonth = new Date().getMonth();
  let selectedDate = core.supportedDate(todayKey)
    ? todayKey
    : `${displayedYear}-${core.pad(displayedMonth + 1)}-01`;
  let view = location.hash === '#dashboard' ? 'dashboard' : 'calendar';
  let period = 'month';
  let dayTab = 'events';
  let eventEdit = null;
  let moneyEdit = null;
  let eventSnapshot = '';
  let moneySnapshot = '';
  let eventBaseline = '';
  let moneyBaseline = '';
  let importData = null;
  let importToken = 0;
  let importBusy = false;
  let encryptedImport = null;
  let transactionOffset = 0;
  let budgetDate = '';
  let budgetEdit = null;
  let recurringEdit = null;
  const planningBaselines = new Map();
  const UPCOMING_PAGE_SIZE = 3;
  let upcomingOffset = 0;
  let upcomingPeriod = '';
  const DAY_PAGE_SIZE = 20;
  const dayOffsets = { events: 0, money: 0 };
  const dateFormatters = new Map();
  const titleCollator = new Intl.Collator('vi');
  let indexedData = null;
  let eventIndex = new Map();
  let transactionIndex = new Map();
  let recurringMonths = new Map();
  let postedIds = new Set();
  let periodCache = null;
  let filterCache = null;
  const searchIndex = new WeakMap();
  let toastTimer;
  let deviceSync;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    // Mọi nội dung người dùng đều đi qua textContent, không nội suy thành HTML.
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }
  function actionButton(label, iconName, handler) {
    const button = element('button', 'icon-button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(icon(iconName));
    button.addEventListener('click', handler);
    return button;
  }
  function emptyState(iconName, title, description, action) {
    const wrapper = element('div', 'empty-state');
    wrapper.append(icon(iconName), element('strong', '', title), element('p', '', description));
    if (action) {
      const button = element('button', 'text-button', action.label);
      button.type = 'button';
      button.addEventListener('click', action.handler);
      wrapper.append(button);
    }
    return wrapper;
  }
  function clearStatus() {
    clearTimeout(toastTimer);
    $('#toast').hidden = true;
    $('#dayStatus').hidden = true;
    $('#daySaveHint').hidden = false;
  }
  function toast(message) {
    clearStatus();
    const status = dayDialog.open ? $('#dayStatus') : $('#toast');
    $('#daySaveHint').hidden = dayDialog.open;
    status.textContent = message;
    status.hidden = false;
    toastTimer = setTimeout(clearStatus, 4800);
  }
  function setError(id, message = '') {
    const node = $(id);
    node.textContent = message;
    node.hidden = !message;
  }
  function dateLabel(key, options = { day: 'numeric', month: 'long', year: 'numeric' }) {
    const date = core.parseDate(key);
    const signature = JSON.stringify(options);
    if (!dateFormatters.has(signature))
      dateFormatters.set(
        signature,
        new Intl.DateTimeFormat('vi-VN', { ...options, timeZone: 'UTC' }),
      );
    return dateFormatters.get(signature).format(new Date(date.epoch * 86400000));
  }
  function ensureDateIndex() {
    if (indexedData === data) return;
    eventIndex = new Map();
    transactionIndex = new Map();
    recurringMonths = new Map();
    postedIds = new Set(data.transactions.map(({ id }) => id));
    for (const [records, index] of [
      [data.events, eventIndex],
      [data.transactions, transactionIndex],
    ]) {
      for (const record of records) {
        if (!index.has(record.date)) index.set(record.date, []);
        index.get(record.date).push(record);
      }
    }
    for (const records of eventIndex.values())
      records.sort(
        (first, second) =>
          first.time.localeCompare(second.time) || titleCollator.compare(first.title, second.title),
      );
    indexedData = data;
  }
  const dayEvents = (key) => {
    ensureDateIndex();
    return eventIndex.get(key) ?? [];
  };
  const dayTransactions = (key) => {
    ensureDateIndex();
    return transactionIndex.get(key) ?? [];
  };
  function pendingOn(key) {
    ensureDateIndex();
    const prefix = key.slice(0, 7);
    if (!recurringMonths.has(prefix)) {
      const { year, month } = core.parseDate(key);
      recurringMonths.set(prefix, core.recurringForMonth(data.recurring, year, month - 1, postedIds));
    }
    return recurringMonths.get(prefix).filter((item) => item.date === key);
  }
  const periodMonth = () => (view === 'dashboard' && period === 'year' ? null : displayedMonth);
  function periodData(month = periodMonth()) {
    const source = data.transactions;
    if (periodCache?.source !== source) periodCache = { source, records: new Map() };
    const key = `${displayedYear}/${month ?? 'year'}`;
    const records = periodCache.records;
    if (!records.has(key)) records.set(key, core.periodTransactions(source, displayedYear, month));
    return records.get(key);
  }
  const displayedMonthStart = () => `${displayedYear}-${core.pad(displayedMonth + 1)}-01`;
  const fundName = (id) => core.FUNDS.find((fund) => fund.id === id)?.name;
  const categoryName = (id) => core.CATEGORIES.find((category) => category.id === id)?.name;
  const recordCount = (state) => state.events.length + state.transactions.length +
    state.budgets.length + state.recurring.length;
  const newId = () =>
    globalThis.crypto?.randomUUID?.() ??
    `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

  function storageWarning(message) {
    $('#storageWarning').hidden = !message;
    $('#storageMessage').textContent = message;
    $('#recoverRaw').hidden = rawRecovery === null;
    $('#saveState').replaceChildren(
      icon(message ? 'info' : 'shield'),
      document.createTextNode(message ? 'Chưa thể lưu dữ liệu' : 'Dữ liệu lưu trên thiết bị này'),
    );
  }
  function loadData() {
    let storageRead = false;
    try {
      loadedRaw = localStorage.getItem(core.STORAGE_KEY);
      storageRead = true;
      rawRecovery = loadedRaw;
      if (loadedRaw !== null) data = core.validateData(JSON.parse(loadedRaw));
      else data = core.emptyData();
      storageFault = '';
      rawRecovery = null;
      storageWarning('');
    } catch (error) {
      storageFault = storageRead ? 'corrupt' : 'unavailable';
      storageWarning(
        storageFault === 'corrupt'
          ? 'Dữ liệu đã lưu không đọc được và chưa bị ghi đè. Tải dữ liệu gốc để giữ lại, hoặc nhập bản sao lưu hợp lệ bằng chế độ thay thế.'
          : 'Trình duyệt đang chặn bộ nhớ. Không thể lưu thay đổi. Hãy bật quyền lưu dữ liệu trang web rồi tải lại.',
      );
    }
  }
  function validateSave(next) {
    const validated = core.validateData(next);
    // Chừa chỗ cho metadata để bản xuất ra có thể nhập lại trong giới hạn tệp.
    if (new Blob([JSON.stringify(validated, null, 2)]).size > MAX_BACKUP_BYTES - 512) {
      throw new Error(
        'Dữ liệu vượt giới hạn bản sao lưu 5 MB. Hãy xuất dữ liệu hiện tại và giảm bớt mục trước khi thêm mới.',
      );
    }
    return validated;
  }
  function commit(next, allowRecovery = false) {
    if (storageFault === 'corrupt' && !allowRecovery)
      throw new Error(
        'Dữ liệu cũ đang được bảo vệ. Hãy tải dữ liệu gốc hoặc khôi phục bản sao lưu trước.',
      );
    let currentRaw;
    try {
      currentRaw = localStorage.getItem(core.STORAGE_KEY);
    } catch {
      storageWarning(
        'Trình duyệt đang chặn bộ nhớ. Không thể lưu thay đổi. Hãy bật quyền lưu dữ liệu trang web rồi thử lại.',
      );
      throw new Error(
        'Không thể truy cập bộ nhớ. Chưa lưu thay đổi; nội dung biểu mẫu vẫn được giữ.',
      );
    }
    if (currentRaw !== loadedRaw) {
      loadData();
      render();
      throw new Error('Dữ liệu vừa thay đổi ở tab khác. Vui lòng kiểm tra và thực hiện lại.');
    }
    const validated = validateSave(next);
    const serialized = JSON.stringify(validated);
    try {
      // Ghi thành công trước khi cập nhật giao diện: hết dung lượng không làm mất bản cũ.
      localStorage.setItem(core.STORAGE_KEY, serialized);
    } catch {
      storageWarning(
        'Không lưu được dữ liệu (bộ nhớ đầy hoặc bị chặn). Bản đã lưu vẫn được giữ. Xuất dữ liệu trước khi dọn bộ nhớ.',
      );
      throw new Error(
        'Chưa lưu được. Hãy kiểm tra quyền lưu trữ hoặc xuất dữ liệu để giải phóng bộ nhớ.',
      );
    }
    data = validated;
    loadedRaw = serialized;
    storageFault = '';
    rawRecovery = null;
    storageWarning('');
    $('#saveState').replaceChildren(
      element('span', 'status-dot'),
      document.createTextNode('Đã lưu trên thiết bị'),
    );
    deviceSync?.saved();
    render();
  }
  function setTheme() {
    const dark =
      data.settings.theme === 'dark' ||
      (data.settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const label = dark ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối';
    $('#themeButton').title = label;
    $('#themeButton').setAttribute('aria-label', label);
    $('#themeButton').replaceChildren(
      icon(dark ? 'sun' : 'moon'),
      element('span', '', dark ? 'Giao diện sáng' : 'Giao diện tối'),
    );
    $('meta[name="theme-color"]').content = dark ? '#101b20' : '#f5f8f8';
  }
  function renderBreakdown(selector, rows) {
    $(selector).replaceChildren(...rows.map(({ name, amount }) => {
      const row = element('div', 'summary-breakdown-row');
      row.append(
        element('dt', '', name),
        element('dd', amount < 0 ? 'expense-text' : '', core.currency(amount)),
      );
      return row;
    }));
  }
  function renderFundBreakdown(funds, periodLabel) {
    $('#balanceAsOf').textContent =
      `Số dư đến cuối ${periodLabel} đã tính các khoản thu, chi và chuyển quỹ.`;
    $('#fundBreakdown').replaceChildren(...funds.map(({ name, available, spent, amount }) => {
      const row = element('div', 'fund-breakdown-row');
      const amounts = element('dd', 'fund-amounts');
      const remaining = element('span', 'fund-remaining');
      remaining.append(
        element('strong', amount < 0 ? 'expense-text' : '', `Còn ${core.currency(amount)}`),
        element('span', 'fund-available', `trên ${core.currency(available)}`),
      );
      amounts.append(remaining, element('span', 'fund-spent', `Đã chi ${core.currency(spent)}`));
      row.append(element('dt', '', name), amounts);
      return row;
    }));
  }
  function renderSummary() {
    const records = periodData();
    const total = core.totals(records);
    const funds = core.fundBalances(data.transactions, displayedYear, periodMonth());
    const balance = funds.reduce((sum, fund) => sum + fund.amount, 0);
    for (const type of ['income', 'expense']) {
      const rows = core.categoryTotals(records, type);
      renderBreakdown(`#${type}Breakdown`, rows);
      $(type === 'income' ? '#noIncome' : '#noExpense').hidden = rows.length > 0;
    }
    for (const [id, amount] of [
      ['#totalIncome', total.income],
      ['#totalExpense', total.expense],
      ['#totalBalance', balance],
    ]) {
      $(id).replaceChildren(
        element('span', 'metric-full', core.currency(amount)),
        element('span', 'metric-compact', core.compactMoney(amount).replace('+', '')),
      );
      $(id).title = core.currency(amount);
      $(id).classList.toggle('large-amount', Math.abs(amount) >= 1e9);
    }
    $('#totalBalance').classList.toggle('expense-text', balance < 0);
    const yearView = periodMonth() === null;
    const periodLabel = yearView ? `năm ${displayedYear}` : `tháng ${displayedMonth + 1}`;
    document.querySelectorAll('.metric-period').forEach((node) => {
      node.textContent = periodLabel;
    });
    $('#summaryHeading').textContent = `Thu chi ${periodLabel}`;
    $('#balancePeriod').textContent = `cuối ${periodLabel}`;
    const fullPeriod = yearView ? periodLabel : `${periodLabel}/${displayedYear}`;
    $('#incomeExact').textContent = `Tổng thu ${fullPeriod} · ${core.currency(total.income)}`;
    $('#expenseExact').textContent = `Tổng chi ${fullPeriod} · ${core.currency(total.expense)}`;
    $('#balanceExact').textContent = `Số dư cuối ${fullPeriod} · ${core.currency(balance)}`;
    renderFundBreakdown(funds, fullPeriod);
    $('#navEventCount').textContent = data.events.length;
    const backupAt = data.meta.lastBackupAt;
    $('#backupLabel').textContent = backupAt
      ? `Đã tạo bản sao ${new Date(backupAt).toLocaleDateString('vi-VN')} · Xuất lại`
      : 'Chưa có bản sao lưu · Xuất dữ liệu';
  }
  function renderCalendar() {
    const grid = $('#calendarGrid');
    grid.replaceChildren();
    grid.setAttribute('aria-label', `Tháng ${displayedMonth + 1} năm ${displayedYear}`);
    const monthPrefix = `${displayedYear}-${core.pad(displayedMonth + 1)}`;
    const days = core.monthGrid(displayedYear, displayedMonth);
    const focusDate = preferredDate();
    const fragment = document.createDocumentFragment();
    let hasRecurring = false;
    const showLunar = data.settings.showLunar !== false;
    $('#lunarToggle').setAttribute('aria-checked', String(showLunar));
    days.forEach((key, index) => {
      const date = core.parseDate(key);
      const inMonth = key.startsWith(monthPrefix);
      const supported = date.year >= core.MIN_YEAR && date.year <= core.MAX_YEAR;
      const moon = lunar.toLunar(key);
      const holidays = lunar.holidays(key, moon);
      const events = dayEvents(key);
      const planned = supported ? pendingOn(key) : [];
      if (planned.length) hasRecurring = true;
      const transactions = dayTransactions(key);
      const total = core.totals(transactions);
      const button = element(
        'button',
        `day-cell${inMonth ? '' : ' outside-month'}${index % 7 === 6 ? ' sunday' : ''}${key === todayKey ? ' is-today' : ''}${inMonth && key === selectedDate ? ' is-selected' : ''}`,
      );
      button.type = 'button';
      button.dataset.date = key;
      button.tabIndex = key === focusDate ? 0 : -1;
      button.disabled = !supported;
      if (key === todayKey) button.setAttribute('aria-current', 'date');
      button.setAttribute(
        'aria-label',
        `${dateLabel(key, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${moon && showLunar ? `, âm lịch ${moon.day}/${moon.month}${moon.leap ? ' nhuận' : ''}` : ''}, ${events.length} sự kiện${holidays.length ? `, ${holidays.map((item) => item.title).join(', ')}` : ''}${planned.length ? `, ${planned.length} khoản định kỳ` : ''}${total.count ? `, số dư ${core.currency(total.balance)}` : ''}`,
      );
      const row = element('div', 'date-row');
      row.append(element('span', 'solar-day', date.day));
      if (moon && showLunar)
        row.append(
          element(
            'span',
            `lunar-day${moon.day === 1 ? ' lunar-first' : ''}`,
            `${moon.day === 1 || date.day === 1 ? `${moon.day}/${moon.month}` : moon.day}${moon.leap ? 'n' : ''}`,
          ),
        );
      const net = element(
        'span',
        `day-net ${total.balance < 0 ? 'expense-text' : total.balance > 0 ? 'income-text' : ''}`,
      );
      if (total.count) {
        const value = core.compactMoney(total.balance);
        const [, number, unit] = value.match(/^([+\d.-]+)(.+)$/);
        net.append(number, element('wbr'), unit);
        if (number.length > 6) net.classList.add('long-net');
        net.title = `Thu: ${core.currency(total.income)} · Chi: ${core.currency(total.expense)} · Dư: ${core.currency(total.balance)}`;
      }
      const items = [
        ...holidays.slice(0, 2).map((item) => ({
          title: item.title,
          className: 'holiday',
        })),
        ...planned.slice(0, Math.max(0, 2 - holidays.length)).map((item) => ({ title: item.note, className: 'recurring' })),
        ...events.slice(0, Math.max(0, 2 - holidays.length - planned.length)).map((event) => ({
          title: `${event.time ? `${event.time} ` : ''}${event.title}`,
          className: event.color,
        })),
      ];
      const itemCount = holidays.length + planned.length + events.length;
      const list = element('div', 'day-items');
      items.forEach((item) => {
        const pill = element('span', `day-pill ${item.className}`);
        pill.title = item.title;
        pill.append(element('span', '', item.title));
        list.append(pill);
      });
      button.append(row, net, list);
      if (itemCount > 2) {
        const more = element('span', 'day-more', `+${itemCount - 2}`);
        more.append(element('span', '', ' mục khác'));
        button.append(more);
      }
      fragment.append(button);
    });
    grid.append(fragment);
    $('#recurringLegend').hidden = !hasRecurring;
    renderUpcoming();
  }
  function renderUpcoming() {
    const prefix = `${displayedYear}-${core.pad(displayedMonth + 1)}`;
    const pastMonth = prefix < todayKey.slice(0, 7);
    $('#upcomingHeading').textContent = pastMonth
      ? 'Lịch trong tháng'
      : 'Sắp tới trong tháng';
    const start = todayKey.startsWith(prefix) ? Number(todayKey.slice(-2)) : 1;
    const periodKey = `${prefix}-${start}`;
    if (upcomingPeriod !== periodKey) {
      upcomingPeriod = periodKey;
      upcomingOffset = 0;
    }
    const upcoming = [];
    let count = 0;
    const lastDay = core.daysInMonth(displayedYear, displayedMonth);
    for (let day = start; day <= lastDay; day++) {
      const key = `${prefix}-${core.pad(day)}`;
      const holidays = lunar.holidays(key);
      const events = dayEvents(key);
      // Chỉ lấy tối đa một trang, kể cả khi có hàng nghìn sự kiện cùng ngày.
      const pageSlice = (items) => {
        const offset = Math.max(0, upcomingOffset - count);
        count += items.length;
        return items.slice(offset, offset + UPCOMING_PAGE_SIZE - upcoming.length);
      };
      pageSlice(holidays).forEach((holiday) =>
        upcoming.push({
          date: key,
          title: holiday.title,
          detail: holiday.kind === 'lunar' ? 'Ngày lễ âm lịch' : 'Ngày lễ hằng năm',
          holiday: true,
        }),
      );
      pageSlice(pendingOn(key)).forEach((item) =>
        upcoming.push({
          date: key,
          title: item.note,
          detail: `Định kỳ · ${core.currency(item.amount)}`,
          recurring: true,
        }),
      );
      pageSlice(events).forEach((event) =>
        upcoming.push({
          date: key,
          title: event.title,
          detail: event.time || 'Cả ngày',
          holiday: false,
        }),
      );
    }
    if (upcomingOffset && upcomingOffset >= count) {
      upcomingOffset = Math.floor(Math.max(0, count - 1) / UPCOMING_PAGE_SIZE) * UPCOMING_PAGE_SIZE;
      return renderUpcoming();
    }
    $('#upcomingPages').hidden = count <= UPCOMING_PAGE_SIZE;
    $('#previousUpcoming').disabled = upcomingOffset === 0;
    $('#nextUpcoming').disabled = upcomingOffset + upcoming.length >= count;
    $('#upcomingStatus').textContent = count ? `${upcomingOffset + 1}–${upcomingOffset + upcoming.length} / ${count}` : '';
    const list = $('#upcomingList');
    list.replaceChildren();
    $('#upcomingCount').textContent = count ? `${count} mục` : '';
    upcoming.forEach((item) => {
      const button = element('button', 'upcoming-list-item');
      button.type = 'button';
      const kind = item.holiday ? 'holiday' : item.recurring ? 'recurring' : 'personal';
      const date = element('span', `upcoming-date ${kind}`);
      date.append(
        element('strong', '', Number(item.date.slice(-2))),
        document.createTextNode(`Thg ${displayedMonth + 1}`),
      );
      const copy = element('div');
      copy.append(element('strong', '', item.title), element('p', '', item.detail));
      button.append(date, copy, icon('right'));
      button.addEventListener('click', () => openDay(item.date, item.recurring ? 'money' : 'events'));
      list.append(button);
    });
    if (!upcoming.length)
      list.append(element('p', 'quiet-label', pastMonth
        ? 'Tháng này không có lịch hẹn.'
        : 'Chưa có lịch hẹn. Chọn một ngày để thêm sự kiện.'));
  }
  function fillCategoryFilter() {
    const select = $('#categoryFilter');
    const selected = select.value;
    const type = $('#typeFilter').value;
    const categories = type ? core.categoriesFor(type) : core.CATEGORIES;
    select.disabled = type === 'transfer';
    select.replaceChildren(
      select.options[0],
      ...categories.map(({ id, name }) => new Option(name, id)),
    );
    select.value = categories.some(({ id }) => id === selected) ? selected : '';
  }
  function renderTransactions() {
    const scope = $('#transactionScope').value;
    const custom = scope === 'range';
    const year = scope === 'year' || (!scope && periodMonth() === null);
    const from = custom ? $('#transactionFrom').value : '';
    const to = custom ? $('#transactionTo').value : '';
    const invalidDate = [from, to].some((date) => date && !core.supportedDate(date));
    const reversed = !!(from && to && from > to);
    const invalidRange = invalidDate || reversed;
    $('#transactionRange').hidden = !custom;
    $('#transactionYearOption').textContent = `Cả năm ${displayedYear}`;
    for (const [selector, date] of [['#transactionFrom', from], ['#transactionTo', to]]) {
      $(selector).setAttribute('aria-invalid', String(reversed || !!(date && !core.supportedDate(date))));
    }
    setError('#transactionRangeError', invalidDate ? 'Chọn ngày trong giai đoạn 2020–2050.'
      : reversed ? 'Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.' : '');
    const records = scope === 'all' || custom ? data.transactions : periodData(year ? null : displayedMonth);
    const filters = {
      query: $('#transactionSearch').value.trim(),
      type: $('#typeFilter').value,
      category: $('#categoryFilter').value,
      fund: $('#fundFilter').value,
    };
    const active = !!(scope || Object.values(filters).some(Boolean));
    $('#resetTransactionFilters').disabled = !active;
    const signature = JSON.stringify([filters, from, to]);
    if (filterCache?.source !== records || filterCache.signature !== signature) {
      let scoped = records;
      if (invalidRange) scoped = [];
      else if (from || to) scoped = records.filter(({ date }) => (!from || from <= date) && (!to || date <= to));
      filterCache = {
        source: records,
        signature,
        total: scoped.length,
        transactions: core.filterTransactions(scoped, filters, searchIndex),
      };
    }
    const { transactions, total } = filterCache;
    const label = scope === 'all' ? 'Toàn bộ lịch sử'
      : custom ? 'Khoảng ngày đã chọn'
      : year ? `Năm ${displayedYear}` : `Tháng ${displayedMonth + 1}/${displayedYear}`;
    $('#transactionCount').textContent =
      invalidRange ? label
        : `${transactions.length}${transactions.length !== total ? ` / ${total}` : ''} giao dịch · ${label}`;
    const list = $('#transactionList');
    transactionOffset = Math.max(
      0,
      Math.min(
        transactionOffset,
        Math.floor((transactions.length - 1) / DAY_PAGE_SIZE) * DAY_PAGE_SIZE,
      ),
    );
    list.replaceChildren();
    transactions
      .slice(transactionOffset, transactionOffset + DAY_PAGE_SIZE)
      .forEach((transaction) => list.append(transactionRow(transaction)));
    $('#transactionPagination').hidden = transactions.length <= DAY_PAGE_SIZE;
    $('#previousTransactions').disabled = transactionOffset === 0;
    $('#loadMore').disabled = transactionOffset + DAY_PAGE_SIZE >= transactions.length;
    $('#transactionPageStatus').textContent = transactions.length
      ? `${transactionOffset + 1}–${Math.min(transactionOffset + DAY_PAGE_SIZE, transactions.length)} / ${transactions.length}`
      : '0 / 0';
    if (!transactions.length && !invalidRange)
      list.append(
        emptyState(
          'receipt',
          active ? 'Không có giao dịch phù hợp.' : 'Chưa có giao dịch trong kỳ này.',
          active
            ? 'Thử đổi thời gian hoặc xóa bộ lọc.'
            : 'Thêm khoản thu hoặc chi để xem biểu đồ và thống kê.',
          active ? undefined : {
            label: 'Ghi giao dịch đầu tiên',
            handler: () => openDay(preferredDate(), 'money'),
          },
        ),
      );
  }
  function fillSelect(select, options, selected) {
    select.replaceChildren(...options.map(({ id, name }) => new Option(name, id)));
    if (options.some(({ id }) => id === selected)) select.value = selected;
  }
  const budgetName = ({ scope, key }) => scope === 'fund' ? fundName(key) : categoryName(key);
  function planRow(title, detail) {
    const row = element('div', 'plan-row');
    const copy = element('div');
    copy.append(element('strong', '', title), element('p', 'quiet-label', detail));
    row.append(copy);
    return row;
  }
  function planActions(label, edit, remove) {
    const actions = element('div', 'row-actions');
    actions.append(actionButton(`Sửa ${label}`, 'edit', edit), actionButton(`Xóa ${label}`, 'trash', remove));
    return actions;
  }
  function renderPlanning() {
    const date = displayedMonthStart();
    $('#budgetPanel').hidden = periodMonth() === null;
    $('#budgetPeriod').textContent = dateLabel(date, { month: 'long', year: 'numeric' });
    const budgets = data.budgets.filter((budget) => budget.date === date);
    const expenses = budgets.length ? periodData() : [];
    const budgetRows = budgets.map((budget) => {
      const name = budgetName(budget);
      const { spent, remaining, percent } = core.budgetStatus(budget, expenses);
      const status = remaining < 0 ? `Vượt ${core.currency(-remaining)}`
        : remaining === 0 ? 'Đã chạm hạn mức'
        : `${percent >= 80 ? 'Đã dùng ít nhất 80% · ' : ''}Còn ${core.currency(remaining)}`;
      const row = planRow(name, `Đã chi ${core.currency(spent)} / ${core.currency(budget.amount)} · ${status}`);
      const chart = element('progress');
      chart.max = budget.amount;
      chart.value = Math.min(budget.amount, spent);
      chart.setAttribute('aria-label', `Mức sử dụng ngân sách ${name}`);
      if (percent >= 80) row.dataset.limit = percent >= 100 ? 'full' : 'near';
      row.append(planActions(`ngân sách ${name}`, () => openBudget(budget), () => deleteRecord('budgets', budget.id)), chart);
      return row;
    });
    $('#budgetList').replaceChildren(...(budgetRows.length ? budgetRows :
      [element('p', 'quiet-label', 'Chưa đặt ngân sách cho tháng này.')]));
    const recurringRows = data.recurring.map((rule) => {
      const type = rule.type === 'income' ? 'Thu' : 'Chi';
      const cadence = core.RECURRING_INTERVALS.find(({ id }) => id === rule.interval).name;
      const row = planRow(rule.note,
        `${type} ${core.currency(rule.amount)} · ${categoryName(rule.category)} · ${fundName(rule.fund)} · ${cadence}, ngày ${Number(rule.date.slice(-2))}`);
      row.append(planActions(`khoản định kỳ ${rule.note}`, () => openRecurring(rule),
        () => deleteRecord('recurring', rule.id)));
      return row;
    });
    $('#recurringList').replaceChildren(...(recurringRows.length ? recurringRows :
      [element('p', 'quiet-label', 'Chưa có khoản thu chi định kỳ.')]));
  }
  function fillBudgetKey(selected) {
    const fund = $('#budgetScope').value === 'fund';
    $('#budgetKeyLabel').textContent = fund ? 'Quỹ' : 'Danh mục chi';
    fillSelect($('#budgetKey'), fund ? core.FUNDS : core.categoriesFor('expense'), selected);
  }
  function openBudget(record = null) {
    budgetEdit = record;
    budgetDate = record?.date ?? displayedMonthStart();
    $('#budgetForm').reset();
    $('#budgetDialogHeading').textContent = record ? 'Sửa ngân sách' : 'Thêm ngân sách';
    $('#budgetDialogPeriod').textContent = dateLabel(budgetDate, { month: 'long', year: 'numeric' });
    $('#budgetScope').value = record?.scope ?? 'category';
    fillBudgetKey(record?.key);
    $('#budgetScope').disabled = $('#budgetKey').disabled = !!record;
    $('#budgetAmount').value = record?.amount.toLocaleString('en-US') ?? '';
    $('#budgetAmount').removeAttribute('aria-invalid');
    setError('#budgetError');
    showPlanningDialog($('#budgetDialog'));
    (record ? $('#budgetAmount') : $('#budgetScope')).focus();
  }
  function saveBudget(event) {
    event.preventDefault();
    setError('#budgetError');
    $('#budgetAmount').removeAttribute('aria-invalid');
    const amount = core.parseAmount($('#budgetAmount').value);
    if (amount === null) {
      $('#budgetAmount').setAttribute('aria-invalid', 'true');
      setError(
        '#budgetError',
        'Số tiền phải là số nguyên dương, chỉ gồm chữ số và dấu phẩy ngăn cách hàng nghìn; tối đa 999,999,999,999đ.',
      );
      return;
    }
    const scope = $('#budgetScope').value;
    const key = $('#budgetKey').value;
    const id = core.budgetId(budgetDate, scope, key);
    const record = { id, date: budgetDate, scope, key, amount };
    try {
      const current = data.budgets.find((item) => item.id === id);
      if (!budgetEdit && current) throw new Error('Đã có ngân sách cho mục này trong tháng. Hãy mở mục đó để sửa.');
      if (budgetEdit && JSON.stringify(current) !== JSON.stringify(budgetEdit))
        throw new Error('Ngân sách đã thay đổi ở tab khác. Hãy mở lại để chỉnh sửa.');
      const budgets = current ? data.budgets.map((item) => item.id === id ? record : item) : [...data.budgets, record];
      commit({ ...data, budgets });
      $('#budgetDialog').close();
      $('#addBudget').focus();
      toast('Đã lưu ngân sách.');
    } catch (error) {
      setError('#budgetError', error.message);
    }
  }
  function fillRecurringCategory(selected) {
    fillSelect($('#recurringCategory'), core.categoriesFor($('#recurringType').value), selected);
  }
  function openRecurring(record = null) {
    recurringEdit = record;
    $('#recurringForm').reset();
    $('#recurringDialogHeading').textContent = record ? 'Sửa khoản định kỳ' : 'Thêm khoản định kỳ';
    $('#recurringDate').value = record?.date ?? preferredDate();
    $('#recurringNote').value = record?.note ?? '';
    $('#recurringType').value = record?.type ?? 'expense';
    $('#recurringInterval').value = record?.interval ?? 1;
    fillRecurringCategory(record?.category);
    $('#recurringFund').value = record?.fund ?? core.DEFAULT_FUND;
    $('#recurringAmount').value = record?.amount.toLocaleString('en-US') ?? '';
    $('#recurringAmount').removeAttribute('aria-invalid');
    $('#recurringNote').removeAttribute('aria-invalid');
    setError('#recurringError');
    showPlanningDialog($('#recurringDialog'));
    $('#recurringNote').focus();
  }
  function saveRecurring(event) {
    event.preventDefault();
    setError('#recurringError');
    $('#recurringNote').removeAttribute('aria-invalid');
    $('#recurringAmount').removeAttribute('aria-invalid');
    const note = $('#recurringNote').value;
    if (!note.trim()) {
      $('#recurringNote').setAttribute('aria-invalid', 'true');
      setError('#recurringError', 'Tên khoản định kỳ không hợp lệ.');
      return;
    }
    const amount = core.parseAmount($('#recurringAmount').value);
    if (amount === null) {
      $('#recurringAmount').setAttribute('aria-invalid', 'true');
      setError(
        '#recurringError',
        'Số tiền phải là số nguyên dương, chỉ gồm chữ số và dấu phẩy ngăn cách hàng nghìn; tối đa 999,999,999,999đ.',
      );
      return;
    }
    const record = {
      id: recurringEdit?.id ?? newId(),
      date: $('#recurringDate').value,
      type: $('#recurringType').value,
      interval: Number($('#recurringInterval').value),
      category: $('#recurringCategory').value,
      fund: $('#recurringFund').value,
      amount,
      note,
    };
    try {
      const current = data.recurring.find((item) => item.id === record.id);
      if (recurringEdit && JSON.stringify(current) !== JSON.stringify(recurringEdit))
        throw new Error('Khoản định kỳ đã thay đổi ở tab khác. Hãy mở lại để chỉnh sửa.');
      const recurring = recurringEdit
        ? data.recurring.map((item) => item.id === record.id ? record : item)
        : [...data.recurring, record];
      commit({ ...data, recurring });
      $('#recurringDialog').close();
      $('#addRecurring').focus();
      toast('Đã lưu khoản định kỳ.');
    } catch (error) {
      setError('#recurringError', error.message);
    }
  }
  function postRecurring(id) {
    const item = pendingOn(selectedDate).find((record) => record.id === id);
    if (!item || item.date > todayKey) return;
    try {
      commit({ ...data, transactions: [...data.transactions, item] });
      setDayTab('money', true);
      toast('Đã ghi sổ khoản định kỳ.');
    } catch (error) {
      toast(error.message);
    }
  }
  function renderDayRecurring() {
    const pending = pendingOn(selectedDate);
    $('#dayRecurring').hidden = !pending.length;
    $('#dayRecurringList').replaceChildren(...pending.map((item) => {
      const type = item.type === 'income' ? 'Thu' : 'Chi';
      const future = item.date > todayKey;
      const row = planRow(item.note, `${type} ${core.currency(item.amount)} · ${fundName(item.fund)}${future ? ' · Chưa đến ngày' : ''}`);
      if (!future) {
        const action = element('button', 'button small', 'Ghi sổ');
        action.type = 'button';
        action.setAttribute('aria-label', `Ghi sổ ${item.note}`);
        action.addEventListener('click', () => postRecurring(item.id));
        row.append(action);
      }
      return row;
    }));
  }
  function render() {
    const dashboard = view === 'dashboard';
    $('#calendarView').hidden = dashboard;
    $('#dashboardView').hidden = !dashboard;
    $('#main').classList.toggle('dashboard', dashboard);
    $('#quickMoney').hidden = dashboard;
    $('#periodMode').hidden = !dashboard;
    $('#monthSelect').hidden = dashboard && period === 'year';
    $('#pageTitle').textContent = dashboard ? 'Tổng quan thu chi' : 'Lịch cá nhân';
    updateEntryLabels();
    $('#monthSelect').value = displayedMonth;
    $('#yearSelect').value = displayedYear;
    $('#prevMonth').disabled =
      displayedYear === core.MIN_YEAR && ((dashboard && period === 'year') || displayedMonth === 0);
    $('#nextMonth').disabled =
      displayedYear === core.MAX_YEAR &&
      ((dashboard && period === 'year') || displayedMonth === 11);
    $('#prevMonth').setAttribute(
      'aria-label',
      dashboard && period === 'year' ? 'Năm trước' : 'Tháng trước',
    );
    $('#nextMonth').setAttribute(
      'aria-label',
      dashboard && period === 'year' ? 'Năm sau' : 'Tháng sau',
    );
    [$('#navCalendar'), $('#navDashboard')].forEach((node, index) => {
      const active = dashboard === (index === 1);
      node.classList.toggle('active', active);
      if (active) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-period]').forEach((button) => {
      button.classList.toggle('active', button.dataset.period === period);
      button.setAttribute('aria-pressed', String(button.dataset.period === period));
    });
    renderSummary();
    if (dashboard) {
      const records = periodData();
      const hasCashflow = records.some(({ type }) => type !== 'transfer');
      $('#dashboardView > .analytics-grid').hidden = !hasCashflow;
      if (hasCashflow) {
        NhipCharts.spending(
          $('#spendingChart'),
          $('#categoryBreakdown'),
          $('#donutTotal'),
          records,
        );
        NhipCharts.cashflow(
          $('#cashflowChart'),
          $('#cashflowInsight'),
          records,
          displayedYear,
          period === 'year' ? null : displayedMonth,
        );
      }
      renderTransactions();
      renderPlanning();
    } else renderCalendar();
    if (dayDialog.open) renderDay();
    setTheme();
  }

  function preferredDate() {
    const prefix = `${displayedYear}-${core.pad(displayedMonth + 1)}`;
    if (view === 'calendar' && selectedDate.startsWith(prefix)) return selectedDate;
    if (todayKey.startsWith(prefix)) return todayKey;
    return selectedDate.startsWith(prefix) ? selectedDate : `${prefix}-01`;
  }
  function updateEntryLabels() {
    const label = view === 'dashboard' ? 'Ghi thu chi' : 'Thêm sự kiện';
    const date = dateLabel(preferredDate());
    $('#newEntry span').textContent = label;
    $('#newEntry').setAttribute('aria-label', `${label} ngày ${date}`);
    $('#quickMoney').setAttribute('aria-label', `Ghi thu chi ngày ${date}`);
  }
  function selectCalendarDate(key) {
    selectedDate = key;
    if (!key.startsWith(displayedMonthStart().slice(0, 7))) {
      const date = core.parseDate(key);
      displayedYear = date.year;
      displayedMonth = date.month - 1;
      transactionOffset = 0;
      render();
      return;
    }
    // Giữ nguyên lưới và các mục đang xem khi chỉ di chuyển trong cùng tháng.
    const previous = $('.day-cell[tabindex="0"]');
    previous.tabIndex = -1;
    previous.classList.remove('is-selected');
    const next = $(`[data-date="${key}"]`);
    next.tabIndex = 0;
    next.classList.add('is-selected');
    updateEntryLabels();
  }
  function fingerprint(form) {
    return JSON.stringify(
      [...form.querySelectorAll(':is(input,select,textarea):not(:disabled)')].map((input) => [
        input.id || input.name,
        input.value,
        input.type === 'radio' ? input.checked : null,
      ]),
    );
  }
  const formDirty = (selector, baseline) => fingerprint($(selector)) !== baseline;
  function hasDayDraft() {
    return (
      dayDialog.open &&
      (formDirty('#eventForm', eventBaseline) || formDirty('#moneyForm', moneyBaseline))
    );
  }
  function ask(title, description, action = 'Xóa') {
    if ($('#confirmDialog').open) return Promise.resolve(false);
    return new Promise((resolve) => {
      const dialog = $('#confirmDialog');
      $('#confirmHeading').textContent = title;
      $('#confirmDescription').textContent = description;
      $('#confirmAction').textContent = action;
      dialog.returnValue = 'cancel';
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {
        once: true,
      });
      dialog.showModal();
    });
  }
  async function confirmDiscard(dirty) {
    return (
      !dirty ||
      (await ask(
        'Bỏ thay đổi chưa lưu?',
        'Các mục đã lưu vẫn được giữ. Nội dung đang nhập trong biểu mẫu sẽ bị bỏ.',
        'Bỏ thay đổi',
      ))
    );
  }
  const discardDraft = () => confirmDiscard(hasDayDraft());
  function showPlanningDialog(dialog) {
    planningBaselines.set(dialog, fingerprint(dialog.querySelector('form')));
    dialog.showModal();
  }
  function hasPlanningDraft(dialog) {
    return dialog.open && fingerprint(dialog.querySelector('form')) !== planningBaselines.get(dialog);
  }
  async function closePlanningDialog(dialog) {
    if (await confirmDiscard(hasPlanningDraft(dialog))) dialog.close();
  }
  function resetEventForm() {
    $('#eventForm').reset();
    $('#reminderField').hidden = !deviceSync?.connected();
    $('#eventTitle').removeAttribute('aria-invalid');
    eventEdit = null;
    eventSnapshot = '';
    $('#eventFormHeading').textContent = 'Thêm sự kiện';
    $('#saveEvent span').textContent = 'Thêm sự kiện';
    $('#cancelEventEdit').hidden = true;
    setError('#eventError');
    eventBaseline = fingerprint($('#eventForm'));
  }
  function fillMoneyCategories(type, selected, legacyCategory) {
    const select = $('#category');
    const transfer = type === 'transfer';
    select.hidden = select.disabled = transfer;
    $('#categoryLabel').hidden = transfer;
    $('#transactionToFund').hidden = $('#transactionToFund').disabled = !transfer;
    $('#transactionToFundLabel').hidden = !transfer;
    $('#transactionFundLabel').textContent =
      transfer ? 'Từ quỹ' : type === 'income' ? 'Thu vào quỹ' : 'Chi từ quỹ';
    if (transfer) {
      const from = $('#transactionFund').value;
      if ($('#transactionToFund').value === from)
        $('#transactionToFund').value = core.FUNDS.find(({ id }) => id !== from).id;
      return;
    }
    const categories = core.categoriesFor(type);
    if (legacyCategory && !categories.some(({ id }) => id === legacyCategory)) {
      categories.push(core.CATEGORIES.find(({ id }) => id === legacyCategory));
    }
    fillSelect(select, categories, selected);
    $('#categoryLabel').textContent = type === 'income' ? 'Nguồn thu' : 'Mục chi';
  }
  function resetMoneyForm() {
    $('#moneyForm').reset();
    fillMoneyCategories('expense');
    moneyEdit = null;
    moneySnapshot = '';
    $('#moneyFormHeading').textContent = 'Ghi thu chi';
    $('#saveMoney span').textContent = 'Lưu giao dịch';
    $('#cancelMoneyEdit').hidden = true;
    $('#amount').removeAttribute('aria-invalid');
    setError('#moneyError');
    moneyBaseline = fingerprint($('#moneyForm'));
  }
  function setDayTab(tab, focus = false) {
    dayTab = tab;
    $('#eventsPanel').hidden = tab !== 'events';
    $('#moneyPanel').hidden = tab !== 'money';
    for (const [id, name] of [
      ['#eventsTab', 'events'],
      ['#moneyTab', 'money'],
    ]) {
      $(id).setAttribute('aria-selected', String(name === tab));
      $(id).tabIndex = name === tab ? 0 : -1;
      if (focus && name === tab) $(id).focus();
    }
  }
  async function openDay(key, tab = 'events') {
    if (!core.supportedDate(key)) {
      toast('Lịch hỗ trợ giai đoạn 2020–2050.');
      return false;
    }
    if (dayDialog.open && selectedDate === key) {
      // Sửa một mục trong ngày chỉ thay thế bản nháp ở thẻ tương ứng.
      const events = tab === 'events';
      const dirty = events ? formDirty('#eventForm', eventBaseline) : formDirty('#moneyForm', moneyBaseline);
      if (!(await confirmDiscard(dirty))) return false;
      if (events) resetEventForm();
      else resetMoneyForm();
      setDayTab(tab);
      clearStatus();
      return true;
    }
    if (!(await discardDraft())) return false;
    dayOffsets.events = 0;
    dayOffsets.money = 0;
    $('#dayEvents').scrollTop = 0;
    $('#dayTransactions').scrollTop = 0;
    resetEventForm();
    resetMoneyForm();
    setDayTab(tab);
    const monthChanged = view === 'calendar' && !key.startsWith(displayedMonthStart().slice(0, 7));
    if (view === 'calendar') selectCalendarDate(key);
    else selectedDate = key;
    if (!monthChanged || !dayDialog.open) renderDay();
    clearStatus();
    if (!dayDialog.open) {
      // Lưới ngày được dựng lại khi lưu; dùng điểm trả focus không bị tháo khỏi DOM.
      $('#newEntry').focus({ preventScroll: true });
      dayDialog.showModal();
    }
    $('#dayHeading').tabIndex = -1;
    $('#dayHeading').focus({ preventScroll: true });
    $('.drawer-body').scrollTop = 0;
    return true;
  }
  async function closeDay() {
    if (!(await discardDraft())) return;
    dayDialog.close();
  }
  function eventRow(event) {
    const row = element('div', 'event-row');
    const copy = element('div', 'event-copy');
    copy.append(element('strong', '', event.title), element('small', '', event.time || 'Cả ngày'));
    if (event.notes) copy.append(element('p', '', event.notes));
    const actions = element('div', 'row-actions');
    actions.append(
      actionButton(`Sửa sự kiện: ${event.title}`, 'edit', () => editEvent(event.id)),
      actionButton(`Xóa sự kiện: ${event.title}`, 'trash', () => deleteRecord('events', event.id)),
    );
    row.append(element('span', `event-color ${event.color}`), copy, actions);
    return row;
  }
  function transactionRow(transaction) {
    const transfer = transaction.type === 'transfer';
    const category = transfer
      ? { icon: 'right', name: 'Chuyển quỹ' }
      : core.CATEGORIES.find((item) => item.id === transaction.category);
    const fund = fundName(core.fundId(transaction));
    const fundLabel = transfer ? `${fund} → ${fundName(transaction.toFund)}` : fund;
    const row = element('div', 'transaction-row');
    const categoryIcon = element('span', 'category-icon');
    categoryIcon.append(icon(category.icon));
    const description = element('div', 'transaction-description');
    const title = element('strong', '', transaction.note || category.name);
    title.title = transaction.note || category.name;
    description.append(
      title,
      element(
        'p',
        '',
        [
          transaction.note && transaction.note !== category.name ? category.name : '',
          fundLabel,
          dateLabel(transaction.date, { day: '2-digit', month: '2-digit', year: 'numeric' }),
        ].filter(Boolean).join(' · '),
      ),
    );
    const amount = element(
      'strong',
      `transaction-amount ${transfer ? 'transfer-text' : `${transaction.type}-text`}`,
      `${transfer ? '' : transaction.type === 'income' ? '+' : '-'}${core.currency(transaction.amount)}`,
    );
    const actions = element('div', 'row-actions');
    actions.append(
      actionButton(`Sửa giao dịch: ${transaction.note || category.name}`, 'edit', () =>
        editMoney(transaction.id),
      ),
      actionButton(`Xóa giao dịch: ${transaction.note || category.name}`, 'trash', () =>
        deleteRecord('transactions', transaction.id),
      ),
    );
    row.append(categoryIcon, description, amount, actions);
    return row;
  }
  function renderDayList(kind, records, createRow) {
    const list = $(kind === 'events' ? '#dayEvents' : '#dayTransactions');
    const navigation = $(kind === 'events' ? '#dayEventsPagination' : '#dayTransactionsPagination');
    const offset = Math.min(
      dayOffsets[kind],
      Math.max(0, Math.ceil(records.length / DAY_PAGE_SIZE) - 1) * DAY_PAGE_SIZE,
    );
    dayOffsets[kind] = offset;
    list.replaceChildren(...records.slice(offset, offset + DAY_PAGE_SIZE).map(createRow));
    navigation.replaceChildren();
    navigation.hidden = records.length <= DAY_PAGE_SIZE;
    if (records.length <= DAY_PAGE_SIZE) return;
    const label = kind === 'events' ? 'Sự kiện' : 'Thu chi';
    for (const [direction, delta, text] of [
      ['prev', -1, 'Trước'],
      ['next', 1, 'Tiếp'],
    ]) {
      const button = element('button', 'button', text);
      button.type = 'button';
      button.dataset.dayPage = `${kind}-${direction}`;
      button.setAttribute('aria-label', `${label}: Trang ${delta < 0 ? 'trước' : 'tiếp'}`);
      button.disabled = delta < 0 ? offset === 0 : offset + DAY_PAGE_SIZE >= records.length;
      button.addEventListener('click', () => {
        dayOffsets[kind] += delta * DAY_PAGE_SIZE;
        renderDayList(kind, records, createRow);
        const nextFocus =
          navigation.querySelector(`[data-day-page="${kind}-${direction}"]:not(:disabled)`) ??
          navigation.querySelector('button[data-day-page]:not(:disabled)');
        nextFocus?.focus({ preventScroll: true });
        list.scrollTop = 0;
      });
      if (delta > 0)
        navigation.append(
          element(
            'span',
            'entry-pagination-status',
            `${offset + 1}–${Math.min(offset + DAY_PAGE_SIZE, records.length)} / ${records.length}`,
          ),
        );
      navigation.append(button);
    }
  }
  function renderDay() {
    const date = core.parseDate(selectedDate);
    const moon = lunar.toLunar(selectedDate);
    $('#dayWeekday').textContent = dateLabel(selectedDate, { weekday: 'long' });
    $('#dayHeading').textContent = `${date.day} tháng ${date.month}, ${date.year}`;
    $('#dayLunar').textContent = moon
      ? `${moon.day}/${moon.month}${moon.leap ? ' nhuận' : ''} âm lịch · Năm ${lunar.yearName(moon.year)}`
      : '';
    $('#entryDate').value = selectedDate;
    const holidays = $('#dayHolidays');
    holidays.replaceChildren();
    lunar.holidays(selectedDate).forEach((holiday) => {
      const note = element('div', 'holiday-note');
      note.append(
        icon('spark'),
        element('span', '', holiday.title),
        element('small', '', holiday.kind === 'lunar' ? 'Âm lịch' : 'Hằng năm'),
      );
      holidays.append(note);
    });
    const total = core.totals(dayTransactions(selectedDate));
    const totalNodes = $('#dayTotals');
    totalNodes.hidden = total.count === 0;
    totalNodes.classList.toggle('long-amounts', Math.max(total.income, total.expense) >= 100000);
    totalNodes.replaceChildren();
    [
      ['Thu nhập', total.income, 'income-text'],
      ['Chi tiêu', total.expense, 'expense-text'],
      ['Số dư', total.balance, total.balance < 0 ? 'expense-text' : ''],
    ].forEach(([label, amount, className]) => {
      const item = element('div');
      item.append(element('span', '', label), element('strong', className, core.currency(amount)));
      totalNodes.append(item);
    });
    const events = dayEvents(selectedDate);
    const transactions = dayTransactions(selectedDate);
    renderDayRecurring();
    $('#dayEventCount').textContent = events.length;
    $('#dayMoneyCount').textContent = transactions.length;
    renderDayList('events', events, eventRow);
    renderDayList('money', transactions.slice().reverse(), transactionRow);
  }
  async function editEvent(id) {
    const event = data.events.find((item) => item.id === id);
    if (!event || !(await openDay(event.date, 'events'))) return;
    eventEdit = id;
    eventSnapshot = JSON.stringify(event);
    $('#eventTitle').value = event.title;
    $('#eventTime').value = event.time;
    $('#eventReminder').value = event.reminderMinutes ?? '';
    if (event.reminderMinutes !== undefined) $('#reminderField').hidden = false;
    $('#eventNotes').value = event.notes;
    document.querySelector(`input[name="eventColor"][value="${event.color}"]`).checked = true;
    $('#eventFormHeading').textContent = 'Chỉnh sửa sự kiện';
    $('#saveEvent span').textContent = 'Lưu thay đổi';
    $('#cancelEventEdit').hidden = false;
    eventBaseline = fingerprint($('#eventForm'));
    $('#eventTitle').focus();
  }
  async function editMoney(id) {
    const transaction = data.transactions.find((item) => item.id === id);
    if (!transaction || !(await openDay(transaction.date, 'money'))) return;
    moneyEdit = id;
    moneySnapshot = JSON.stringify(transaction);
    $('#amount').value = transaction.amount.toLocaleString('en-US');
    $('#transactionFund').value = core.fundId(transaction);
    if (transaction.type === 'transfer') $('#transactionToFund').value = transaction.toFund;
    fillMoneyCategories(transaction.type, transaction.category, transaction.category);
    $('#transactionNote').value = transaction.note;
    document.querySelector(`input[name="transactionType"][value="${transaction.type}"]`).checked =
      true;
    $('#moneyFormHeading').textContent = 'Chỉnh sửa giao dịch';
    $('#saveMoney span').textContent = 'Lưu thay đổi';
    $('#cancelMoneyEdit').hidden = false;
    moneyBaseline = fingerprint($('#moneyForm'));
    $('#amount').focus();
  }
  async function deleteRecord(collection, id) {
    const record = data[collection].find((item) => item.id === id);
    if (!record) return;
    const snapshot = JSON.stringify(record);
    const planning = collection === 'budgets' || collection === 'recurring';
    const subject = { events: 'sự kiện', transactions: 'giao dịch', budgets: 'ngân sách', recurring: 'khoản định kỳ' }[collection];
    const name = collection === 'budgets' ? budgetName(record)
      : record.title || record.note || categoryName(record.category) || 'Khoản chuyển quỹ';
    if (
      !(await ask(
        `Xóa ${subject} này?`,
        collection === 'recurring'
          ? `Lịch lặp của ${name} sẽ bị xóa. Các lần đã ghi sổ vẫn có trong lịch sử.`
          : `${name} sẽ bị xóa khỏi thiết bị. Thao tác này không thể hoàn tác.`,
      ))
    )
      return;
    try {
      if (JSON.stringify(data[collection].find((item) => item.id === id)) !== snapshot)
        throw new Error('Mục này đã thay đổi ở tab khác. Vui lòng kiểm tra lại.');
      commit({
        ...data,
        [collection]: data[collection].filter((item) => item.id !== id),
      });
      if (eventEdit === id && collection === 'events') resetEventForm();
      if (moneyEdit === id && collection === 'transactions') resetMoneyForm();
      if (planning) $(collection === 'budgets' ? '#addBudget' : '#addRecurring').focus();
      else if (dayDialog.open && !dayDialog.contains(document.activeElement))
        $('#dayHeading').focus({ preventScroll: true });
      toast('Đã xóa và lưu thay đổi.');
    } catch (error) {
      toast(error.message);
    }
  }
  function saveEvent(event) {
    event.preventDefault();
    setError('#eventError');
    if (!$('#eventTitle').value.trim()) {
      $('#eventTitle').setAttribute('aria-invalid', 'true');
      setError('#eventError', 'Hãy nhập tên sự kiện.');
      $('#eventTitle').focus();
      return;
    }
    try {
      if ($('#entryDate').value !== selectedDate)
        throw new Error('Hãy chọn một ngày hợp lệ trước khi lưu.');
      if (
        eventEdit &&
        JSON.stringify(data.events.find((item) => item.id === eventEdit)) !== eventSnapshot
      )
        throw new Error('Sự kiện đã thay đổi ở tab khác. Hãy hủy chỉnh sửa và mở lại.');
      const record = {
        id: eventEdit || newId(),
        date: selectedDate,
        title: $('#eventTitle').value,
        time: $('#eventTime').value,
        color: $('input[name="eventColor"]:checked').value,
        notes: $('#eventNotes').value,
      };
      const minutes = $('#eventReminder').value;
      if (minutes !== '') record.reminderMinutes = Number(minutes);
      const events = eventEdit
        ? data.events.map((item) => (item.id === eventEdit ? record : item))
        : [...data.events, record];
      const edited = !!eventEdit;
      commit({ ...data, events });
      resetEventForm();
      toast(edited ? 'Đã cập nhật sự kiện.' : 'Đã thêm sự kiện.');
    } catch (error) {
      setError('#eventError', error.message);
    }
  }
  function saveMoney(event) {
    event.preventDefault();
    setError('#moneyError');
    try {
      const amount = core.parseAmount($('#amount').value);
      if (amount === null) {
        $('#amount').setAttribute('aria-invalid', 'true');
        throw new Error(
          'Số tiền phải là số nguyên dương, chỉ gồm chữ số và dấu phẩy ngăn cách hàng nghìn; tối đa 999,999,999,999đ.',
        );
      }
      if ($('#entryDate').value !== selectedDate)
        throw new Error('Hãy chọn một ngày hợp lệ trước khi lưu.');
      if (
        moneyEdit &&
        JSON.stringify(data.transactions.find((item) => item.id === moneyEdit)) !== moneySnapshot
      )
        throw new Error('Giao dịch đã thay đổi ở tab khác. Hãy hủy chỉnh sửa và mở lại.');
      const type = $('input[name="transactionType"]:checked').value;
      const record = {
        id: moneyEdit || newId(),
        date: selectedDate,
        type,
        amount,
        ...(type === 'transfer' ? { toFund: $('#transactionToFund').value } : { category: $('#category').value }),
        fund: $('#transactionFund').value,
        note: $('#transactionNote').value,
      };
      const transactions = moneyEdit
        ? data.transactions.map((item) => (item.id === moneyEdit ? record : item))
        : [...data.transactions, record];
      const edited = !!moneyEdit;
      commit({ ...data, transactions });
      resetMoneyForm();
      toast(edited ? 'Đã cập nhật giao dịch.' : 'Đã lưu giao dịch.');
    } catch (error) {
      setError('#moneyError', error.message);
    }
  }
  function formatAmount(event, errorSelector) {
    const input = event.currentTarget;
    const raw = input.value;
    // Dấu phẩy người dùng nhập hoặc dán phải đúng nhóm nghìn.
    // Khi sửa từng chữ số, các dấu đã tự chèn có thể tạm thời lệch nhóm.
    const checkGrouping = event.data?.includes(',') || event.inputType === 'insertFromPaste' ||
      input.getAttribute('aria-invalid') === 'true';
    input.removeAttribute('aria-invalid');
    setError(errorSelector);
    if (!/^[\d,]*$/.test(raw)) {
      input.setAttribute('aria-invalid', 'true');
      setError(
        errorSelector,
        'Chỉ nhập chữ số nguyên dương. Không dùng dấu âm, dấu chấm, chữ hoặc số thập phân.',
      );
      return;
    }
    if (checkGrouping && raw.includes(',') && !/^\d{1,3}(,\d{3})+$/.test(raw)) {
      input.setAttribute('aria-invalid', 'true');
      setError(errorSelector, 'Dấu phẩy cần ngăn cách từng nhóm ba chữ số. Ví dụ 12,345 hoặc 12345.');
      return;
    }
    const rawDigits = raw.replaceAll(',', '');
    const digitsBeforeCaret = raw
      .slice(0, input.selectionStart ?? raw.length)
      .replaceAll(',', '').length;
    const strippedZeros = rawDigits.match(/^0+(?=\d)/)?.[0].length ?? 0;
    const targetDigits = Math.max(0, digitsBeforeCaret - strippedZeros);
    const digits = rawDigits.replace(/^0+(?=\d)/, '');
    input.value = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    let caret = 0;
    let counted = 0;
    while (caret < input.value.length && counted < targetDigits) {
      if (input.value[caret] !== ',') counted++;
      caret++;
    }
    input.setSelectionRange(caret, caret);
  }
  function skipAmountSeparator(event) {
    const input = event.currentTarget;
    const caret = input.selectionStart;
    if (event.ctrlKey || event.metaKey || event.altKey || caret !== input.selectionEnd) return;
    if (event.key === 'Delete' && input.value[caret] === ',') {
      input.setSelectionRange(caret + 1, caret + 1);
    } else if (event.key === 'Backspace' && input.value[caret - 1] === ',') {
      input.setSelectionRange(caret - 1, caret - 1);
    }
  }

  function downloadJson(content, filename) {
    const url = URL.createObjectURL(
      new Blob([content], { type: 'application/json;charset=utf-8' }),
    );
    const link = element('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function backupSnapshot() {
    const now = new Date();
    const timestamp = now.toISOString();
    return {
      data: { ...data, meta: { ...data.meta, lastBackupAt: timestamp }, exportedAt: timestamp },
      filename: `vanh-flow-backup-${core.dateKey(now)}-${core.pad(now.getHours())}${core.pad(now.getMinutes())}`,
    };
  }
  function recordBackup(backup, baseline) {
    try {
      if (baseline === loadedRaw) commit(backup);
      toast('Đã tạo tệp sao lưu. Hãy giữ tệp ở nơi an toàn.');
    } catch (error) {
      toast(`Đã tạo tệp sao lưu, nhưng chưa lưu được mốc sao lưu. ${error.message}`);
    }
  }
  function exportBackup() {
    loadData();
    render();
    if (storageFault === 'unavailable') {
      toast('Không đọc được dữ liệu để sao lưu. Hãy bật quyền lưu trữ và thử lại.');
      return;
    }
    if (storageFault === 'corrupt') {
      downloadJson(rawRecovery ?? loadedRaw ?? '', `vanh-flow-du-lieu-goc-${todayKey}.json`);
      toast('Đã xuất dữ liệu gốc chưa xử lý. Hãy giữ tệp này để phục hồi.');
      return;
    }
    const snapshot = backupSnapshot();
    downloadJson(JSON.stringify(snapshot.data, null, 2), `${snapshot.filename}.json`);
    recordBackup(snapshot.data, loadedRaw);
  }
  async function exportEncryptedBackup(event) {
    event.preventDefault();
    const submit = $('#confirmEncryptedExport');
    if (submit.disabled) return;
    const password = $('#backupPassword').value;
    setError('#encryptedBackupError');
    if (password.length < 12 || password !== $('#backupPasswordConfirm').value) {
      setError('#encryptedBackupError', 'Hãy nhập cùng một mật khẩu có ít nhất 12 ký tự ở hai ô.');
      return;
    }
    const closeButtons = document.querySelectorAll('#encryptedBackupDialog [data-close]');
    submit.disabled = true;
    closeButtons.forEach((button) => {
      button.disabled = true;
    });
    try {
      loadData();
      if (storageFault) throw new Error('Hãy khôi phục quyền truy cập dữ liệu đã lưu trước khi sao lưu mã hóa.');
      const baseline = loadedRaw;
      const snapshot = backupSnapshot();
      const encrypted = await NhipBackup.encrypt(JSON.stringify(snapshot.data, null, 2), password);
      downloadJson(encrypted, `${snapshot.filename}.vflow`);
      recordBackup(snapshot.data, baseline);
      $('#encryptedBackupDialog').close();
    } catch (error) {
      setError('#encryptedBackupError', error.message);
    } finally {
      submit.disabled = false;
      closeButtons.forEach((button) => {
        button.disabled = false;
      });
    }
  }
  function resetUnlockBackup() {
    encryptedImport = null;
    $('#unlockPassword').value = '';
    $('#unlockBackupForm').hidden = true;
    $('#unlockBackup').disabled = false;
  }
  function previewImport(parsed, filename) {
    importData = core.validateData(parsed);
    $('#importFileName').textContent = filename;
    const counts = [
      `${importData.events.length} sự kiện`,
      `${importData.transactions.length} giao dịch`,
    ];
    if (importData.budgets.length) counts.push(`${importData.budgets.length} ngân sách`);
    if (importData.recurring.length) counts.push(`${importData.recurring.length} khoản định kỳ`);
    $('#importSummary').textContent = counts.join(' · ');
    $('#importPreview').hidden = false;
    $('#confirmImport').disabled = false;
  }
  function openImport() {
    importToken++;
    importData = null;
    $('#importFile').value = '';
    $('#importPreview').hidden = true;
    $('#confirmImport').disabled = true;
    resetUnlockBackup();
    setError('#importError');
    const mergeRadio = $('input[name="importMode"][value="merge"]');
    mergeRadio.disabled = storageFault === 'corrupt';
    (mergeRadio.disabled ? $('input[name="importMode"][value="replace"]') : mergeRadio).checked =
      true;
    $('#importDialog').showModal();
  }
  async function readImportFile() {
    const file = $('#importFile').files[0];
    const token = ++importToken;
    importData = null;
    $('#importPreview').hidden = true;
    $('#confirmImport').disabled = true;
    resetUnlockBackup();
    setError('#importError');
    if (!file) return;
    try {
      const encrypted = /\.vflow$/i.test(file.name);
      if (!encrypted && !/\.json$/i.test(file.name))
        throw new Error('Hãy chọn tệp .json hoặc .vflow.');
      if (file.size > (encrypted ? NhipBackup.MAX_FILE_BYTES : MAX_BACKUP_BYTES))
        throw new Error(encrypted ? 'Tệp mã hóa vượt quá kích thước cho phép.' : 'Tệp vượt quá giới hạn 5 MB.');
      const content = await file.text();
      if (token !== importToken) return;
      let parsed;
      try {
        parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
      } catch {
        throw new Error('Nội dung JSON không hợp lệ. Hãy chọn bản sao lưu được xuất từ Vanh Flow hoặc Nhịp trước đây.');
      }
      if (encrypted) {
        encryptedImport = NhipBackup.readEnvelope(parsed);
        $('#unlockBackupForm').hidden = false;
        $('#unlockPassword').focus();
      } else {
        previewImport(parsed, file.name);
      }
    } catch (error) {
      if (token === importToken) setError('#importError', error.message);
    }
  }
  async function unlockImport(event) {
    event.preventDefault();
    if (!encryptedImport || $('#unlockBackup').disabled) return;
    const token = importToken;
    const filename = $('#importFile').files[0]?.name || 'backup.vflow';
    $('#unlockBackup').disabled = true;
    setError('#importError');
    try {
      const plain = await NhipBackup.decrypt(encryptedImport, $('#unlockPassword').value);
      if (token !== importToken || !$('#importDialog').open) return;
      previewImport(JSON.parse(plain), filename);
      resetUnlockBackup();
      $('#confirmImport').focus();
    } catch (error) {
      if (token === importToken && $('#importDialog').open) setError('#importError', error.message);
    } finally {
      if (token === importToken) {
        $('#unlockPassword').value = '';
        $('#unlockBackup').disabled = false;
      }
    }
  }
  async function confirmImport() {
    if (!importData || importBusy) return;
    importBusy = true;
    $('#confirmImport').disabled = true;
    const incoming = importData;
    const token = importToken;
    const baseline = loadedRaw;
    const replace = $('input[name="importMode"]:checked').value === 'replace';
    try {
      if (
        replace &&
        (recordCount(data) || storageFault === 'corrupt')
      ) {
        if (
          !(await ask(
            'Thay thế toàn bộ dữ liệu?',
            'Lịch, giao dịch, ngân sách và khoản định kỳ hiện tại sẽ được thay bằng tệp đã chọn. Hãy xuất bản sao lưu cần giữ trước khi tiếp tục.',
            'Thay thế dữ liệu',
          ))
        )
          return;
      }
      if (token !== importToken || !$('#importDialog').open) return;
      if (replace && loadedRaw !== baseline)
        throw new Error(
          'Dữ liệu đã thay đổi trong lúc chờ xác nhận. Hãy kiểm tra và xác nhận lại trước khi thay thế.',
        );
      const before = recordCount(data);
      const next = core.mergeData(data, incoming, replace);
      const added = recordCount(next) - before;
      commit(next, replace);
      $('#importDialog').close();
      toast(
        replace
          ? `Đã khôi phục ${recordCount(next)} mục từ tệp sao lưu.`
          : `Đã gộp ${added} mục mới; các mục trùng ID được giữ nguyên.`,
      );
    } catch (error) {
      setError('#importError', error.message);
    } finally {
      importBusy = false;
      $('#confirmImport').disabled = !importData;
    }
  }
  function changeView(next) {
    view = next;
    transactionOffset = 0;
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function clearViewHash() {
    if (location.hash === '#calendar' || location.hash === '#dashboard')
      history.replaceState(history.state, '', location.href.split('#')[0]);
  }
  function navigatePeriod(delta) {
    const next =
      view === 'dashboard' && period === 'year'
        ? { year: displayedYear + delta, month: displayedMonth }
        : core.moveMonth(displayedYear, displayedMonth, delta);
    if (next.year < core.MIN_YEAR || next.year > core.MAX_YEAR) return;
    displayedYear = next.year;
    displayedMonth = next.month;
    transactionOffset = 0;
    render();
  }
  function goToday() {
    updateTodayNote();
    if (!core.supportedDate(todayKey)) {
      toast('Ngày hiện tại nằm ngoài phạm vi 2020–2050.');
      return;
    }
    displayedYear = Number(todayKey.slice(0, 4));
    displayedMonth = Number(todayKey.slice(5, 7)) - 1;
    selectedDate = todayKey;
    transactionOffset = 0;
    render();
  }
  function updateTodayNote() {
    todayKey = core.dateKey(new Date());
    $('#todayNumber').textContent = Number(todayKey.slice(-2));
    $('#todayWords').textContent =
      `${dateLabel(todayKey, { weekday: 'long' })}\ntháng ${Number(todayKey.slice(5, 7))}, ${todayKey.slice(0, 4)}`;
    const moon = lunar.toLunar(todayKey);
    $('#todayLunar').textContent = moon
      ? `${moon.day}/${moon.month}${moon.leap ? ' nhuận' : ''} âm lịch · ${lunar.yearName(moon.year)}`
      : 'Âm lịch hỗ trợ 2020–2050';
  }
  function calendarKeyboard(event) {
    const button = event.target.closest('[data-date]');
    if (!button) return;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!(event.key in offsets)) return;
    event.preventDefault();
    const key = core.fromEpoch(core.parseDate(button.dataset.date).epoch + offsets[event.key]);
    if (!core.supportedDate(key)) return;
    selectCalendarDate(key);
    const next = document.querySelector(`[data-date="${key}"]`);
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  function boot() {
    clearViewHash();
    for (let month = 0; month < 12; month++) {
      const option = element('option', '', `Tháng ${month + 1}`);
      option.value = month;
      $('#monthSelect').append(option);
    }
    for (let year = core.MIN_YEAR; year <= core.MAX_YEAR; year++) {
      const option = element('option', '', year);
      option.value = year;
      $('#yearSelect').append(option);
    }
    fillCategoryFilter();
    for (const { id, name } of core.FUNDS) {
      $('#transactionFund').add(new Option(name, id));
      $('#transactionToFund').add(new Option(name, id));
      $('#recurringFund').add(new Option(name, id));
      $('#fundFilter').add(new Option(name, id));
    }
    $('#addBudget').addEventListener('click', () => openBudget());
    $('#budgetScope').addEventListener('change', () => fillBudgetKey());
    $('#budgetForm').addEventListener('submit', saveBudget);
    $('#addRecurring').addEventListener('click', () => openRecurring());
    fillSelect($('#recurringInterval'), core.RECURRING_INTERVALS);
    $('#recurringType').addEventListener('change', () => fillRecurringCategory());
    $('#recurringForm').addEventListener('submit', saveRecurring);
    const summaryToggles = document.querySelectorAll('.summary-toggle');
    summaryToggles.forEach((toggle) => toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') === 'false';
      summaryToggles.forEach((button) => {
        const expanded = open && button === toggle;
        button.setAttribute('aria-expanded', String(expanded));
        document.getElementById(button.getAttribute('aria-controls')).hidden = !expanded;
      });
    }));
    loadData();
    resetEventForm();
    resetMoneyForm();
    updateTodayNote();
    $('#navCalendar').addEventListener('click', () => changeView('calendar'));
    $('#navDashboard').addEventListener('click', () => changeView('dashboard'));
    $('#openDashboard').addEventListener('click', () => {
      period = 'month';
      changeView('dashboard');
      $('#navDashboard').focus({ preventScroll: true });
    });
    $('.brand').addEventListener('click', (event) => {
      event.preventDefault();
      changeView('calendar');
    });
    $('#newEntry').addEventListener('click', () =>
      openDay(preferredDate(), view === 'dashboard' ? 'money' : 'events'),
    );
    for (const id of ['#addTransaction', '#quickMoney'])
      $(id).addEventListener('click', () => openDay(preferredDate(), 'money'));
    $('#todayNoteButton').addEventListener('click', () => openDay(todayKey));
    $('#todayButton').addEventListener('click', goToday);
    $('#prevMonth').addEventListener('click', () => navigatePeriod(-1));
    $('#nextMonth').addEventListener('click', () => navigatePeriod(1));
    $('#monthSelect').addEventListener('change', () => {
      displayedMonth = Number($('#monthSelect').value);
      transactionOffset = 0;
      render();
    });
    $('#yearSelect').addEventListener('change', () => {
      displayedYear = Number($('#yearSelect').value);
      transactionOffset = 0;
      render();
    });
    document.querySelectorAll('[data-period]').forEach((button) =>
      button.addEventListener('click', () => {
        period = button.dataset.period;
        transactionOffset = 0;
        render();
      }),
    );
    $('#calendarGrid').addEventListener('click', (event) => {
      const cell = event.target.closest('[data-date]');
      if (cell && !cell.disabled) openDay(cell.dataset.date);
    });
    $('#calendarGrid').addEventListener('keydown', calendarKeyboard);
    for (const [id, delta] of [['#previousUpcoming', -1], ['#nextUpcoming', 1]]) {
      $(id).addEventListener('click', () => {
        upcomingOffset += delta * UPCOMING_PAGE_SIZE;
        renderUpcoming();
        if ($(id).disabled) $(delta > 0 ? '#previousUpcoming' : '#nextUpcoming').focus();
      });
    }
    $('#eventsTab').addEventListener('click', () => setDayTab('events'));
    $('#moneyTab').addEventListener('click', () => setDayTab('money'));
    $('.drawer-tabs').addEventListener('keydown', (event) => {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        setDayTab(
          event.key === 'Home'
            ? 'events'
            : event.key === 'End'
              ? 'money'
              : dayTab === 'events'
                ? 'money'
                : 'events',
          true,
        );
      }
    });
    $('#entryDate').addEventListener('change', async () => {
      const key = $('#entryDate').value;
      if (key === selectedDate) return;
      if (!core.supportedDate(key)) {
        $('#entryDate').value = selectedDate;
        toast('Chọn ngày hợp lệ trong giai đoạn 2020–2050.');
        return;
      }
      if (!(await openDay(key, dayTab))) $('#entryDate').value = selectedDate;
    });
    $('#closeDay').addEventListener('click', closeDay);
    dayDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeDay();
    });
    function bindBackdropClose(dialog, canClose = () => true, close = () => dialog.close()) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog || !canClose()) return;
        const bounds = dialog.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          close();
      });
    }
    bindBackdropClose($('#helpDialog'));
    bindBackdropClose($('#syncDialog'));
    for (const dialog of [$('#budgetDialog'), $('#recurringDialog')]) {
      bindBackdropClose(dialog, () => true, () => closePlanningDialog(dialog));
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closePlanningDialog(dialog);
      });
    }
    bindBackdropClose($('#importDialog'), () => !importBusy);
    bindBackdropClose($('#encryptedBackupDialog'), () => !$('#confirmEncryptedExport').disabled);
    dayDialog.addEventListener('click', (event) => {
      const bounds = dayDialog.getBoundingClientRect();
      if (
        event.target === dayDialog &&
        (event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom)
      )
        closeDay();
    });
    dayDialog.addEventListener('close', () => {
      clearStatus();
      const cell = document.querySelector(`[data-date="${selectedDate}"]`);
      if (cell && view === 'calendar') cell.focus({ preventScroll: true });
    });
    $('#eventForm').addEventListener('submit', saveEvent);
    $('#eventTitle').addEventListener('input', () => {
      if ($('#eventTitle').hasAttribute('aria-invalid')) {
        $('#eventTitle').removeAttribute('aria-invalid');
        setError('#eventError');
      }
    });
    $('#moneyForm').addEventListener('submit', saveMoney);
    $('#recurringNote').addEventListener('input', () => {
      if ($('#recurringNote').hasAttribute('aria-invalid')) {
        $('#recurringNote').removeAttribute('aria-invalid');
        setError('#recurringError');
      }
    });
    for (const [id, error] of [['#amount', '#moneyError'], ['#budgetAmount', '#budgetError'],
      ['#recurringAmount', '#recurringError']]) {
      $(id).addEventListener('input', (event) => formatAmount(event, error));
      $(id).addEventListener('keydown', skipAmountSeparator);
    }
    $('#cancelEventEdit').addEventListener('click', async () => {
      if (await confirmDiscard(formDirty('#eventForm', eventBaseline))) resetEventForm();
    });
    $('#cancelMoneyEdit').addEventListener('click', async () => {
      if (await confirmDiscard(formDirty('#moneyForm', moneyBaseline))) resetMoneyForm();
    });
    document.querySelectorAll('input[name="transactionType"]').forEach((input) =>
      input.addEventListener('change', () => {
        if (input.checked) fillMoneyCategories(input.value, $('#category').value);
      }),
    );
    $('#transactionFund').addEventListener('change', () => {
      const type = $('input[name="transactionType"]:checked').value;
      if (type === 'transfer') fillMoneyCategories(type);
    });
    const transactionControls = ['#transactionSearch', '#typeFilter', '#categoryFilter', '#fundFilter',
      '#transactionScope', '#transactionFrom', '#transactionTo'];
    transactionControls.forEach((id) =>
      $(id).addEventListener(id === '#transactionSearch' ? 'input' : 'change', () => {
        if (id === '#typeFilter') fillCategoryFilter();
        transactionOffset = 0;
        renderTransactions();
      }),
    );
    $('#resetTransactionFilters').addEventListener('click', () => {
      for (const id of transactionControls) $(id).value = '';
      fillCategoryFilter();
      transactionOffset = 0;
      renderTransactions();
      $('#transactionScope').focus();
    });
    for (const [selector, delta] of [
      ['#previousTransactions', -1],
      ['#loadMore', 1],
    ])
      $(selector).addEventListener('click', () => {
        transactionOffset += delta * DAY_PAGE_SIZE;
        renderTransactions();
        const nextFocus = $(selector).disabled
          ? $(delta > 0 ? '#previousTransactions' : '#loadMore')
          : $(selector);
        nextFocus.focus({ preventScroll: true });
        $('#transactionList').scrollIntoView({ block: 'nearest' });
      });
    $('#lunarToggle').addEventListener('click', () => {
      try {
        commit({ ...data, settings: { ...data.settings, showLunar: data.settings.showLunar === false } });
      } catch (error) {
        toast(error.message);
      }
    });
    $('#themeButton').addEventListener('click', () => {
      try {
        commit({
          ...data,
          settings: {
            ...data.settings,
            theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark',
          },
        });
      } catch (error) {
        toast(error.message);
      }
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', setTheme);
    $('#exportButton').addEventListener('click', exportBackup);
    $('#backupReminder').addEventListener('click', exportBackup);
    $('#recoverRaw').addEventListener('click', () =>
      downloadJson(rawRecovery ?? loadedRaw ?? '', `vanh-flow-du-lieu-goc-${todayKey}.json`),
    );
    $('#importButton').addEventListener('click', openImport);
    $('#importFile').addEventListener('change', readImportFile);
    $('#unlockBackupForm').addEventListener('submit', unlockImport);
    $('#confirmImport').addEventListener('click', confirmImport);
    $('#importDialog').addEventListener('close', () => {
      importToken++;
      importData = null;
      resetUnlockBackup();
    });
    $('#helpButton').addEventListener('click', () => $('#helpDialog').showModal());
    $('#openEncryptedBackup').addEventListener('click', () => {
      $('#helpDialog').close();
      setError('#encryptedBackupError', NhipBackup.supported() ? '' :
        'Hãy mở web qua HTTPS hoặc localhost để dùng tệp mã hóa.');
      $('#encryptedBackupDialog').showModal();
    });
    $('#encryptedBackupForm').addEventListener('submit', exportEncryptedBackup);
    $('#encryptedBackupDialog').addEventListener('cancel', (event) => {
      if ($('#confirmEncryptedExport').disabled) event.preventDefault();
    });
    $('#encryptedBackupDialog').addEventListener('close', () => $('#encryptedBackupForm').reset());
    document.querySelectorAll('[data-close]').forEach((button) => {
      button.addEventListener('click', () => {
        const dialog = document.getElementById(button.dataset.close);
        if (planningBaselines.has(dialog)) closePlanningDialog(dialog);
        else dialog.close();
      });
    });
    window.addEventListener('hashchange', () => {
      if (location.hash !== '#calendar' && location.hash !== '#dashboard') return;
      const next = location.hash === '#dashboard' ? 'dashboard' : 'calendar';
      clearViewHash();
      if (next !== view) changeView(next);
    });
    window.addEventListener('storage', (event) => {
      if (event.key === core.STORAGE_KEY || event.key === null) {
        loadData();
        render();
        toast(
          storageFault
            ? 'Dữ liệu ở tab khác không hợp lệ. Bản gốc đang được bảo vệ.'
            : 'Đã cập nhật dữ liệu từ tab khác.',
        );
      }
    });
    window.addEventListener('beforeunload', (event) => {
      if (hasDayDraft() || [...planningBaselines.keys()].some(hasPlanningDraft)) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
    let dateTimer;
    function refreshDate() {
      clearTimeout(dateTimer);
      const now = new Date();
      if (core.dateKey(now) !== todayKey) {
        const followToday = !document.querySelector('dialog[open]') &&
          selectedDate === todayKey && todayKey.startsWith(displayedMonthStart().slice(0, 7));
        updateTodayNote();
        if (followToday && core.supportedDate(todayKey)) {
          selectedDate = todayKey;
          displayedYear = now.getFullYear();
          displayedMonth = now.getMonth();
          transactionOffset = 0;
        }
        render();
      }
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      dateTimer = setTimeout(refreshDate, tomorrow - now + 100);
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshDate();
    });
    refreshDate();
    render();
    deviceSync = VanhSyncUI.start(core, {
      read(base) {
        if (storageFault || localStorage.getItem(core.STORAGE_KEY) !== loadedRaw)
          throw new Error('Chưa đọc được bản lưu mới nhất. Hãy kiểm tra bộ nhớ và tải lại.');
        if (loadedRaw === null && VanhSync.count(base))
          throw new Error('Không tìm thấy bản lưu trên máy. Hãy kết nối lại để tải dữ liệu.');
        return VanhSync.records(data);
      },
      validate(records) {
        return VanhSync.records(validateSave({ ...data, ...records }));
      },
      apply(records) {
        // Use the normal storage and render path, preserving preferences and drafts.
        commit({ ...data, ...records });
      },
      confirmDisconnect: () => ask(
        'Ngắt đồng bộ trên thiết bị này?',
        'Dữ liệu hiện có trên máy và máy chủ được giữ lại. Các thay đổi chưa gửi sẽ chỉ còn trên máy. Bạn cần mã để kết nối lại.',
        'Ngắt kết nối',
      ),
    });
  }
  boot();
})();
