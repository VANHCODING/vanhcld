(() => {
  'use strict';
  const core = NhipCore;
  const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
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
  let transactionOffset = 0;
  const DAY_PAGE_SIZE = 20;
  const dayOffsets = { events: 0, money: 0 };
  const dateFormatters = new Map();
  const titleCollator = new Intl.Collator('vi');
  let indexedData = null;
  let eventIndex = new Map();
  let transactionIndex = new Map();
  let toastTimer;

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
  function toast(message) {
    clearTimeout(toastTimer);
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    toastTimer = setTimeout(() => {
      $('#toast').hidden = true;
    }, 4800);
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
  const periodMonth = () => (view === 'dashboard' && period === 'year' ? null : displayedMonth);
  const periodData = () => core.periodTransactions(data.transactions, displayedYear, periodMonth());
  const newId = () =>
    globalThis.crypto?.randomUUID?.() ??
    `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

  function storageWarning(message) {
    $('#storageWarning').hidden = !message;
    $('#storageMessage').textContent = message;
    $('#recoverRaw').hidden = rawRecovery === null;
    $('#saveState').replaceChildren(
      icon(message ? 'info' : 'check'),
      document.createTextNode(message ? 'Chưa thể tự động lưu' : 'Dữ liệu được tự động lưu'),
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
    const validated = core.validateData(next);
    const serialized = JSON.stringify(validated);
    // Chừa chỗ cho metadata để mọi bản xuất ra đều nhập lại được trong giới hạn tệp.
    if (new Blob([JSON.stringify(validated, null, 2)]).size > MAX_BACKUP_BYTES - 512) {
      throw new Error(
        'Dữ liệu vượt giới hạn bản sao lưu 5 MB. Hãy xuất dữ liệu hiện tại và giảm bớt mục trước khi thêm mới.',
      );
    }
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
    $('meta[name="theme-color"]').content = dark ? '#1b201d' : '#f7f8f4';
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
      `Tổng tiền của mỗi quỹ gồm số dư đầu kỳ và tiền thu trong ${periodLabel}.`;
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
    const incomeByCategory = new Map();
    for (const { type, category, amount } of records) {
      if (type === 'income') {
        incomeByCategory.set(category, (incomeByCategory.get(category) ?? 0) + amount);
      }
    }
    const sources = core.CATEGORIES.filter(({ id }) => incomeByCategory.has(id))
      .map(({ id, name }) => ({ name, amount: incomeByCategory.get(id) }))
      .sort((first, second) => second.amount - first.amount);
    renderBreakdown('#incomeBreakdown', sources);
    $('#noIncome').hidden = sources.length > 0;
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
    }
    $('#totalBalance').className = balance < 0 ? 'expense-text' : '';
    const yearView = periodMonth() === null;
    const periodLabel = yearView ? `năm ${displayedYear}` : `tháng ${displayedMonth + 1}`;
    document.querySelectorAll('.metric-period').forEach((node) => {
      node.textContent = periodLabel;
    });
    $('#balancePeriod').textContent = `cuối ${periodLabel}`;
    renderFundBreakdown(funds, yearView ? periodLabel : `${periodLabel}/${displayedYear}`);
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
    const focusDate = days.includes(selectedDate) ? selectedDate : `${monthPrefix}-01`;
    const fragment = document.createDocumentFragment();
    days.forEach((key, index) => {
      const date = core.parseDate(key);
      const moon = lunar.toLunar(key);
      const holidays = lunar.holidays(key);
      const events = dayEvents(key);
      const transactions = dayTransactions(key);
      const total = core.totals(transactions);
      const button = element(
        'button',
        `day-cell${key.startsWith(monthPrefix) ? '' : ' outside-month'}${index % 7 === 6 ? ' sunday' : ''}${key === todayKey ? ' is-today' : ''}${key === selectedDate ? ' is-selected' : ''}`,
      );
      button.type = 'button';
      button.dataset.date = key;
      button.tabIndex = key === focusDate ? 0 : -1;
      button.disabled = !core.supportedDate(key);
      if (key === todayKey) button.setAttribute('aria-current', 'date');
      button.setAttribute(
        'aria-label',
        `${dateLabel(key, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${moon ? `, âm lịch ${moon.day}/${moon.month}${moon.leap ? ' nhuận' : ''}` : ''}, ${events.length} sự kiện${holidays.length ? `, ${holidays.map((item) => item.title).join(', ')}` : ''}${total.count ? `, số dư ${core.currency(total.balance)}` : ''}`,
      );
      const row = element('div', 'date-row');
      row.append(element('span', 'solar-day', date.day));
      if (moon)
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
        total.count ? core.compactMoney(total.balance) : '',
      );
      if (total.count)
        net.title = `Thu: ${core.currency(total.income)} · Chi: ${core.currency(total.expense)} · Dư: ${core.currency(total.balance)}`;
      const items = [
        ...holidays.map((item) => ({
          title: item.title,
          className: 'holiday',
        })),
        ...events.map((event) => ({
          title: `${event.time ? `${event.time} ` : ''}${event.title}`,
          className: event.color,
        })),
      ];
      const list = element('div', 'day-items');
      items.slice(0, 2).forEach((item) => {
        const pill = element('span', `day-pill ${item.className}`);
        pill.title = item.title;
        pill.append(element('span', '', item.title));
        list.append(pill);
      });
      button.append(row, net, list);
      if (items.length > 2)
        button.append(element('span', 'day-more', `+${items.length - 2} mục khác`));
      fragment.append(button);
    });
    grid.append(fragment);
    $('#calendarCount').textContent =
      `${data.events.filter((event) => event.date.startsWith(monthPrefix)).length} sự kiện trong tháng`;
    renderUpcoming();
  }
  function renderUpcoming() {
    const prefix = `${displayedYear}-${core.pad(displayedMonth + 1)}`;
    const start = todayKey.startsWith(prefix) ? Number(todayKey.slice(-2)) : 1;
    const upcoming = [];
    for (let day = start; day <= core.daysInMonth(displayedYear, displayedMonth); day++) {
      const key = `${prefix}-${core.pad(day)}`;
      lunar.holidays(key).forEach((holiday) =>
        upcoming.push({
          date: key,
          title: holiday.title,
          detail: holiday.kind === 'lunar' ? 'Ngày lễ âm lịch' : 'Ngày lễ hằng năm',
          holiday: true,
        }),
      );
      dayEvents(key).forEach((event) =>
        upcoming.push({
          date: key,
          title: event.title,
          detail: event.time || 'Cả ngày',
          holiday: false,
        }),
      );
    }
    const list = $('#upcomingList');
    list.replaceChildren();
    $('#upcomingCount').textContent = upcoming.length ? `${upcoming.length} dịp & sự kiện` : '';
    upcoming.slice(0, 3).forEach((item) => {
      const button = element('button', 'upcoming-list-item');
      button.type = 'button';
      const date = element('span', 'upcoming-date');
      date.append(
        element('strong', '', Number(item.date.slice(-2))),
        document.createTextNode(`TH ${displayedMonth + 1}`),
      );
      const copy = element('div');
      copy.append(element('strong', '', item.title), element('p', '', item.detail));
      button.append(
        date,
        copy,
        element(
          'span',
          `small-badge${item.holiday ? '' : ' personal'}`,
          item.holiday ? 'Ngày lễ' : 'Cá nhân',
        ),
      );
      button.addEventListener('click', () => openDay(item.date));
      list.append(button);
    });
    if (!upcoming.length)
      list.append(
        emptyState(
          'calendar',
          'Một khoảng trống cho điều mới.',
          'Chọn một ngày và thêm kế hoạch của riêng bạn.',
        ),
      );
    const total = core.totals(
      core.periodTransactions(data.transactions, displayedYear, displayedMonth),
    );
    $('#calendarInsight').textContent = total.count
      ? `Bạn đã ghi ${total.count} giao dịch trong tháng. Thu trừ chi trong tháng là ${core.currency(total.balance)}.`
      : 'Ghi lại thu chi mỗi ngày để hiểu hơn thói quen của bạn.';
  }
  function renderTransactions() {
    const records = periodData();
    const transactions = core.filterTransactions(records, {
      query: $('#transactionSearch').value,
      type: $('#typeFilter').value,
      category: $('#categoryFilter').value,
    });
    $('#transactionCount').textContent =
      `${transactions.length} giao dịch${transactions.length !== records.length ? ` / ${records.length} trong kỳ` : ' trong kỳ đã chọn'}`;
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
    if (!transactions.length)
      list.append(
        emptyState(
          'receipt',
          records.length ? 'Không có giao dịch phù hợp.' : 'Chưa có giao dịch trong kỳ này.',
          records.length
            ? 'Thử đổi từ khóa, danh mục hoặc bộ lọc thu chi.'
            : 'Ghi một khoản thu hoặc chi. Phần còn lại, Vanh Flow sẽ tính giúp bạn.',
          {
            label: records.length ? 'Xóa bộ lọc' : 'Ghi giao dịch đầu tiên',
            handler: () => {
              if (records.length) {
                $('#transactionSearch').value = '';
                $('#typeFilter').value = '';
                $('#categoryFilter').value = '';
                renderTransactions();
              } else openDay(preferredDate(), 'money');
            },
          },
        ),
      );
  }
  function render() {
    const dashboard = view === 'dashboard';
    $('#calendarView').hidden = dashboard;
    $('#dashboardView').hidden = !dashboard;
    $('#calendarLegend').hidden = dashboard;
    $('#periodMode').hidden = !dashboard;
    $('#monthSelect').hidden = dashboard && period === 'year';
    $('#pageTitle').textContent = dashboard ? 'Thu chi của bạn' : 'Lịch của bạn';
    $('#pageSubtitle').textContent = dashboard
      ? 'Hiểu dòng tiền, dành chỗ cho những ưu tiên.'
      : 'Mỗi ngày một chút, cuộc sống cân bằng hơn.';
    $('#pageCrumb').textContent = dashboard ? 'Thu chi' : 'Lịch';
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
      NhipCharts.spending(
        $('#spendingChart'),
        $('#categoryBreakdown'),
        $('#donutTotal'),
        periodData(),
      );
      NhipCharts.cashflow(
        $('#cashflowChart'),
        $('#cashflowInsight'),
        periodData(),
        displayedYear,
        period === 'year' ? null : displayedMonth,
      );
      renderTransactions();
    } else renderCalendar();
    if (dayDialog.open) renderDay();
    setTheme();
  }

  function preferredDate() {
    const prefix = `${displayedYear}-${core.pad(displayedMonth + 1)}`;
    return todayKey.startsWith(prefix)
      ? todayKey
      : selectedDate.startsWith(prefix)
        ? selectedDate
        : `${prefix}-01`;
  }
  function fingerprint(form) {
    return JSON.stringify(
      [...form.querySelectorAll('input,select,textarea')].map((input) => [
        input.id || input.name,
        input.value,
        input.type === 'radio' ? input.checked : null,
      ]),
    );
  }
  function hasDraft() {
    return (
      dayDialog.open &&
      (fingerprint($('#eventForm')) !== eventBaseline ||
        fingerprint($('#moneyForm')) !== moneyBaseline)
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
  async function discardDraft() {
    return (
      !hasDraft() ||
      (await ask(
        'Bỏ thay đổi chưa lưu?',
        'Các mục đã lưu vẫn được giữ. Nội dung đang nhập trong biểu mẫu sẽ bị bỏ.',
        'Bỏ thay đổi',
      ))
    );
  }
  function resetEventForm() {
    $('#eventForm').reset();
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
    const categories = core.categoriesFor(type);
    if (legacyCategory && !categories.some(({ id }) => id === legacyCategory)) {
      categories.push(core.CATEGORIES.find(({ id }) => id === legacyCategory));
    }
    select.replaceChildren(...categories.map(({ id, name }) => new Option(name, id)));
    if (categories.some(({ id }) => id === selected)) select.value = selected;
    $('#categoryLabel').textContent = type === 'income' ? 'Nguồn thu' : 'Mục chi';
    $('#transactionFundLabel').textContent = type === 'income' ? 'Thu vào quỹ' : 'Chi từ quỹ';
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
    if (!(await discardDraft())) return false;
    if (selectedDate !== key || !dayDialog.open) {
      dayOffsets.events = 0;
      dayOffsets.money = 0;
    }
    selectedDate = key;
    const date = core.parseDate(key);
    displayedYear = date.year;
    displayedMonth = date.month - 1;
    resetEventForm();
    resetMoneyForm();
    setDayTab(tab);
    render();
    if (!dayDialog.open) {
      renderDay();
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
    const category = core.CATEGORIES.find((item) => item.id === transaction.category);
    const fund = core.FUNDS.find(({ id }) => id === core.fundId(transaction));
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
        `${category.name} · ${fund.name} · ${dateLabel(transaction.date, { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
      ),
    );
    const amount = element(
      'strong',
      `transaction-amount ${transaction.type === 'income' ? 'income-text' : 'expense-text'}`,
      `${transaction.type === 'income' ? '+' : '-'}${core.currency(transaction.amount)}`,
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
    $('#dayEventCount').textContent = events.length;
    $('#dayMoneyCount').textContent = transactions.length;
    renderDayList('events', events, eventRow);
    renderDayList('money', transactions.slice().reverse(), transactionRow);
    if (!events.length)
      $('#dayEvents').append(
        emptyState(
          'calendar',
          'Hôm nay còn nhiều khoảng trống.',
          'Thêm một kế hoạch, một cuộc hẹn hay điều cần nhớ.',
        ),
      );
    if (!transactions.length)
      $('#dayTransactions').append(
        emptyState(
          'wallet',
          'Chưa có khoản thu chi nào.',
          'Ghi lại bên dưới. Số dư sẽ hiện ngay trên lịch.',
        ),
      );
  }
  async function editEvent(id) {
    const event = data.events.find((item) => item.id === id);
    if (!event || !(await openDay(event.date, 'events'))) return;
    eventEdit = id;
    eventSnapshot = JSON.stringify(event);
    $('#eventTitle').value = event.title;
    $('#eventTime').value = event.time;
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
    fillMoneyCategories(transaction.type, transaction.category, transaction.category);
    $('#transactionFund').value = core.fundId(transaction);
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
    if (
      !(await ask(
        collection === 'events' ? 'Xóa sự kiện này?' : 'Xóa giao dịch này?',
        `${record.title || record.note || core.CATEGORIES.find((item) => item.id === record.category)?.name} sẽ bị xóa khỏi thiết bị. Thao tác này không thể hoàn tác.`,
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
      toast('Đã xóa và lưu thay đổi.');
    } catch (error) {
      toast(error.message);
    }
  }
  function saveEvent(event) {
    event.preventDefault();
    setError('#eventError');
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
      const events = eventEdit
        ? data.events.map((item) => (item.id === eventEdit ? record : item))
        : [...data.events, record];
      const edited = !!eventEdit;
      commit({ ...data, events });
      resetEventForm();
      toast(edited ? 'Đã cập nhật sự kiện.' : 'Đã thêm sự kiện. Một điều ít phải nhớ hơn.');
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
      const record = {
        id: moneyEdit || newId(),
        date: selectedDate,
        type: $('input[name="transactionType"]:checked').value,
        amount,
        category: $('#category').value,
        fund: $('#transactionFund').value,
        note: $('#transactionNote').value,
      };
      const transactions = moneyEdit
        ? data.transactions.map((item) => (item.id === moneyEdit ? record : item))
        : [...data.transactions, record];
      const edited = !!moneyEdit;
      commit({ ...data, transactions });
      resetMoneyForm();
      toast(
        edited ? 'Đã cập nhật giao dịch.' : 'Đã lưu giao dịch. Thu chi đã được cập nhật trên lịch.',
      );
    } catch (error) {
      setError('#moneyError', error.message);
    }
  }
  function formatAmount() {
    const input = $('#amount');
    const raw = input.value;
    input.removeAttribute('aria-invalid');
    setError('#moneyError');
    if (!/^[\d,]*$/.test(raw)) {
      input.setAttribute('aria-invalid', 'true');
      setError(
        '#moneyError',
        'Chỉ nhập chữ số nguyên dương. Không dùng dấu âm, dấu chấm, chữ hoặc số thập phân.',
      );
      return;
    }
    const digitsBeforeCaret = raw
      .slice(0, input.selectionStart ?? raw.length)
      .replaceAll(',', '').length;
    const digits = raw.replaceAll(',', '').replace(/^0+(?=\d)/, '');
    input.value = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    let caret = 0;
    let counted = 0;
    while (caret < input.value.length && counted < digitsBeforeCaret) {
      if (input.value[caret] !== ',') counted++;
      caret++;
    }
    input.setSelectionRange(caret, caret);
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
  function exportBackup() {
    loadData();
    render();
    if (storageFault === 'corrupt') {
      downloadJson(rawRecovery ?? loadedRaw ?? '', `vanh-flow-du-lieu-goc-${todayKey}.json`);
      toast('Đã xuất dữ liệu gốc chưa xử lý. Hãy giữ tệp này để phục hồi.');
      return;
    }
    const now = new Date();
    const backup = {
      ...data,
      meta: { ...data.meta, lastBackupAt: now.toISOString() },
      exportedAt: now.toISOString(),
    };
    downloadJson(
      JSON.stringify(backup, null, 2),
      `vanh-flow-backup-${core.dateKey(now)}-${core.pad(now.getHours())}${core.pad(now.getMinutes())}.json`,
    );
    try {
      commit(backup);
      toast('Đã tạo tệp sao lưu. Hãy giữ tệp ở nơi an toàn.');
    } catch (error) {
      toast(`Đã tạo tệp sao lưu, nhưng chưa lưu được mốc sao lưu. ${error.message}`);
    }
  }
  function openImport() {
    importToken++;
    importData = null;
    $('#importFile').value = '';
    $('#importPreview').hidden = true;
    $('#confirmImport').disabled = true;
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
    setError('#importError');
    if (!file) return;
    try {
      if (!/\.json$/i.test(file.name)) throw new Error('Hãy chọn tệp có phần mở rộng .json.');
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Tệp vượt quá giới hạn 5 MB.');
      const content = await file.text();
      if (token !== importToken) return;
      let parsed;
      try {
        parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
      } catch {
        throw new Error('Nội dung JSON không hợp lệ. Hãy chọn bản sao lưu được xuất từ Vanh Flow hoặc Nhịp trước đây.');
      }
      importData = core.validateData(parsed);
      $('#importFileName').textContent = file.name;
      $('#importSummary').textContent =
        `${importData.events.length} sự kiện · ${importData.transactions.length} giao dịch hợp lệ`;
      $('#importPreview').hidden = false;
      $('#confirmImport').disabled = false;
    } catch (error) {
      if (token === importToken) setError('#importError', error.message);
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
        (data.events.length || data.transactions.length || storageFault === 'corrupt')
      ) {
        if (
          !(await ask(
            'Thay thế toàn bộ dữ liệu?',
            'Sự kiện và giao dịch hiện tại sẽ được thay bằng tệp đã chọn. Hãy chắc chắn bạn đã xuất bản sao lưu cần giữ.',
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
      const before = data.events.length + data.transactions.length;
      const next = core.mergeData(data, incoming, replace);
      const added = next.events.length + next.transactions.length - before;
      commit(next, replace);
      $('#importDialog').close();
      toast(
        replace
          ? `Đã khôi phục ${next.events.length} sự kiện và ${next.transactions.length} giao dịch.`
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
    todayKey = core.dateKey(new Date());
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
    selectedDate = key;
    const date = core.parseDate(key);
    displayedYear = date.year;
    displayedMonth = date.month - 1;
    render();
    document.querySelector(`[data-date="${key}"]`)?.focus({ preventScroll: true });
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
    for (const { id, name } of core.CATEGORIES) $('#categoryFilter').add(new Option(name, id));
    for (const { id, name } of core.FUNDS) $('#transactionFund').add(new Option(name, id));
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
    $('#openDashboard').addEventListener('click', () => changeView('dashboard'));
    $('.brand').addEventListener('click', (event) => {
      event.preventDefault();
      changeView('calendar');
    });
    $('#newEntry').addEventListener('click', () =>
      openDay(preferredDate(), view === 'dashboard' ? 'money' : 'events'),
    );
    $('#addTransaction').addEventListener('click', () => openDay(preferredDate(), 'money'));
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
      const cell = document.querySelector(`[data-date="${selectedDate}"]`);
      if (cell && view === 'calendar') cell.focus({ preventScroll: true });
    });
    $('#eventForm').addEventListener('submit', saveEvent);
    $('#moneyForm').addEventListener('submit', saveMoney);
    $('#amount').addEventListener('input', formatAmount);
    $('#cancelEventEdit').addEventListener('click', async () => {
      if (!hasDraft() || (await discardDraft())) resetEventForm();
    });
    $('#cancelMoneyEdit').addEventListener('click', async () => {
      if (!hasDraft() || (await discardDraft())) resetMoneyForm();
    });
    document.querySelectorAll('input[name="transactionType"]').forEach((input) =>
      input.addEventListener('change', () => {
        if (input.checked) fillMoneyCategories(input.value, $('#category').value);
      }),
    );
    ['#transactionSearch', '#typeFilter', '#categoryFilter'].forEach((id) =>
      $(id).addEventListener(id === '#transactionSearch' ? 'input' : 'change', () => {
        transactionOffset = 0;
        renderTransactions();
      }),
    );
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
    $('#themeButton').addEventListener('click', () => {
      try {
        commit({
          ...data,
          settings: {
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
    $('#confirmImport').addEventListener('click', confirmImport);
    $('#importDialog').addEventListener('close', () => {
      importToken++;
      importData = null;
    });
    $('#helpButton').addEventListener('click', () => $('#helpDialog').showModal());
    document
      .querySelectorAll('[data-close]')
      .forEach((button) =>
        button.addEventListener('click', () =>
          document.getElementById(button.dataset.close).close(),
        ),
      );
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
      if (hasDraft()) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && core.dateKey(new Date()) !== todayKey) {
        updateTodayNote();
        render();
      }
    });
    render();
  }
  boot();
})();
