const VanhSyncUI = (() => {
  'use strict';
  const key = 'vanh.flow.sync.active.v1';
  const $ = (id) => document.getElementById(id);
  const labels = { events: 'Sự kiện', transactions: 'Giao dịch', budgets: 'Ngân sách', recurring: 'Khoản định kỳ' };

  // The acknowledged snapshot can be several MB. It must not compete with
  // the calendar's localStorage quota. CryptoKey is stored non-extractably.
  function store(value) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('vanh.flow.sync', 1);
      const fail = () => reject(new Error('Không thể lưu cấu hình đồng bộ trên thiết bị này.'));
      open.onupgradeneeded = () => open.result.createObjectStore('link');
      open.onerror = fail;
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction('link', value === undefined ? 'readonly' : 'readwrite');
          const table = tx.objectStore('link');
          const op = value === undefined ? table.get('session') :
            value === null ? table.delete('session') : table.put(value, 'session');
          tx.oncomplete = () => resolve(op.result);
          tx.onabort = fail;
        } catch {
          fail();
        } finally {
          db.close();
        }
      };
    });
  }

  function describe(record, core) {
    if (!record) return 'Đã xóa';
    const category = core.CATEGORIES.find(c => c.id === record.category)?.name;
    const fund = id => core.FUNDS.find(f => f.id === id)?.name;
    const type = { income: 'Thu', expense: 'Chi', transfer: 'Chuyển quỹ' }[record.type];
    const budget = record.scope === 'fund' ? fund(record.key)
      : core.CATEGORIES.find(c => c.id === record.key)?.name;
    const color = { olive: 'Xanh ngọc', blue: 'Xanh dương', rose: 'Hồng', amber: 'Vàng' }[record.color];
    return [record.title, record.date.split('-').reverse().join('/'), record.time,
      record.reminderMinutes === undefined ? '' : record.reminderMinutes === 0 ? 'Nhắc đúng giờ' : 'Nhắc trước ' + record.reminderMinutes + ' phút',
      color, type, record.amount && core.currency(record.amount), category, fund(record.fund),
      fund(record.toFund), budget, record.interval && 'Mỗi ' + record.interval + ' tháng',
      record.notes || record.note].filter(Boolean).join(' · ');
  }

  function start(core, client) {
    const dialog = $('syncDialog');
    const form = $('syncConnect');
    const input = $('syncCode');
    const actions = $('syncActions');
    const state = $('syncStatus');
    const warning = $('syncError');
    const decisions = new Map();
    let conflicts = [];
    let linked = false;
    let timer;
    let running = false;
    let applying = false;
    let dirty = false;
    let failures = 0;
    let lastSuccess = null;
    const active = () => localStorage.getItem(key) === '1';
    const lock = fn => navigator.locks ? navigator.locks.request('vanh-flow-sync', fn) : fn();
    const foreground = () => !document.hidden || client.pollInTray;

    function status(mode, text, detail = '') {
      state.textContent = text;
      $('syncButton').dataset.state = mode;
      $('syncButton').title = 'Đồng bộ thiết bị · ' + text;
      $('syncButton').setAttribute('aria-label', $('syncButton').title);
      $('syncFooter').textContent = text;
      $('syncFooter').hidden = !linked;
      warning.textContent = detail;
      warning.hidden = !detail;
      form.hidden = linked;
      actions.hidden = !linked;
      $('syncCount').textContent = lastSuccess && linked
        ? lastSuccess.toLocaleString('vi-VN') : '';
      for (const element of dialog.querySelectorAll('button:not([data-close]),input')) element.disabled = running;
    }

    function showConflict() {
      const item = conflicts[0];
      $('syncConflict').hidden = !item;
      if (!item) return;
      $('conflictTitle').textContent = labels[item.kind] + ' · Còn ' + conflicts.length + ' mục cần chọn';
      $('conflictLocal').textContent = describe(item.left, core);
      $('conflictRemote').textContent = describe(item.right, core);
    }

    function later(delay) {
      clearTimeout(timer);
      if (linked) timer = setTimeout(() => run(), delay);
    }

    function reset() {
      clearTimeout(timer);
      decisions.clear();
      conflicts = [];
      lastSuccess = null;
      dirty = false;
      failures = 0;
      showConflict();
      status('off', 'Chưa kết nối');
    }

    async function run(code = '') {
      if (running || (!linked && !code)) return;
      clearTimeout(timer);
      running = true;
      dirty = false;
      status('busy', 'Đang đồng bộ…');
      try {
        await lock(async () => {
          if (!code && !active()) {
            linked = false;
            return;
          }
          if (code && active()) throw new Error('Thiết bị vừa được kết nối ở tab khác. Hãy tải lại.');
          const session = code ? await VanhSync.credentials(code) : await store();
          if (!session) throw new Error('Thiếu khóa đồng bộ. Hãy ngắt kết nối rồi nhập lại mã.');
          const outcome = await VanhSync.exchange(session, {
            ...client,
            apply(next) {
              applying = true;
              try { client.apply(next); } finally { applying = false; }
            },
          }, decisions);
          const updated = outcome.session || session;
          if (code || updated !== session) await store(updated);
          if (code) {
            localStorage.setItem(key, '1');
            linked = true;
            input.value = '';
          }
          conflicts = outcome.conflicts || [];
          if (!conflicts.length) {
            decisions.clear();
            lastSuccess = new Date();
          }
        });
        failures = 0;
        running = false;
        if (!linked) return reset();
        showConflict();
        if (conflicts.length) status('issue', 'Cần chọn bản giữ lại',
          'Hai thiết bị đã sửa cùng một mục. Chọn bản cần giữ để tiếp tục đồng bộ.');
        else if (dirty) status('busy', 'Đang chờ gửi');
        else status('ok', 'Đã đồng bộ');
      } catch (error) {
        running = false;
        failures++;
        status('issue', linked ? 'Chờ đồng bộ' : 'Chưa kết nối', error.message || 'Không thể đồng bộ.');
      } finally {
        running = false;
        if (linked && !conflicts.length && (foreground() || dirty))
          later(dirty ? 500 : failures ? Math.min(60000, 3000 * 2 ** Math.min(failures, 5)) : 20000);
      }
    }

    function saved() {
      if (!linked || applying) return;
      dirty = true;
      if (!running && !conflicts.length) {
        status('busy', 'Đang chờ gửi');
        later(500);
      }
    }
    function resume() {
      if (linked && foreground() && !running && !conflicts.length) later(100);
    }
    for (const side of ['local', 'remote']) {
      $(side === 'local' ? 'chooseLocal' : 'chooseRemote').addEventListener('click', () => {
        const item = conflicts.shift();
        if (!item) return;
        decisions.set(item.name, { pair: item.pair, side });
        showConflict();
        if (!conflicts.length) run();
      });
    }
    function open() {
      dialog.showModal();
      if (!linked) input.focus();
    }
    $('syncButton').addEventListener('click', open);
    $('syncFooter').addEventListener('click', open);
    dialog.addEventListener('close', () => { input.value = ''; });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!running && input.value.trim()) run(input.value);
    });
    $('syncNow').addEventListener('click', () => run());
    $('syncDisconnect').addEventListener('click', async () => {
      if (running || !(await client.confirmDisconnect())) return;
      try {
        await lock(async () => {
          await store(null);
          localStorage.removeItem(key);
          linked = false;
          reset();
        });
        input.focus();
      } catch (error) { status('issue', 'Không thể ngắt kết nối', error.message); }
    });
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && dirty && !running && !conflicts.length) run();
      else resume();
    });
    window.addEventListener('storage', event => {
      if (event.key === key || event.key === null) {
        linked = active();
        reset();
        resume();
      } else if (event.key === core.STORAGE_KEY) resume();
    });
    try { linked = active(); } catch { /* the main form reports unavailable storage */ }
    reset();
    if (linked) run();
    return { saved, connected: () => linked };
  }
  return { start };
})();
