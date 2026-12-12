// Chạy qua Playwright CLI; dùng context riêng, không đụng dữ liệu trình duyệt đang dùng.
async (page) => {
  const context = await page
    .context()
    .browser()
    .newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Ho_Chi_Minh' })
  const app = await context.newPage()
  await app.clock.setFixedTime(new Date('2026-11-15T05:00:00Z'))
  const results = []
  const errors = []
  app.on('pageerror', (error) => errors.push(error.message))
  const check = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  const passed = (message) => results.push(message)
  const state = () => app.evaluate(() => JSON.parse(localStorage.getItem('nhip.personal.v1')))
  const upload = async (name, content) =>
    app
      .locator('#importFile')
      .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) })
  try {
    await app.goto('http://127.0.0.1:4173/')
    check((await app.title()).startsWith('Vanh Flow'), 'Browser title must use Vanh Flow')
    check((await app.locator('.brand').textContent()).includes('Vanh Flow'), 'Brand must use Vanh Flow')
    check((await app.locator('.brand').getAttribute('aria-label')).startsWith('Vanh Flow'), 'Accessible brand must use Vanh Flow')
    const initialUrl = app.url()
    const initialHistory = await app.evaluate(() => {
      window.__navigationMarker = 'same-document'
      return history.length
    })
    await app.locator('#navDashboard').click()
    check(await app.locator('#dashboardView').isVisible(), 'Dashboard navigation must switch views')
    check(app.url() === initialUrl, 'Dashboard must not change the URL')
    await app.locator('.brand').click()
    check(await app.locator('#calendarView').isVisible(), 'Brand must return to calendar')
    await app.locator('#openDashboard').click()
    check(await app.locator('#dashboardView').isVisible(), 'Dashboard shortcut must switch views')
    await app.locator('#navCalendar').click()
    check(app.url() === initialUrl, 'All view controls must keep one URL')
    check(await app.evaluate(() => history.length) === initialHistory, 'View switches must not add history entries')
    check(await app.evaluate(() => window.__navigationMarker) === 'same-document', 'View switches must not reload the document')
    passed('Same-URL navigation, brand/shortcut links and no reload or added history')
    await app.reload()
    await app.keyboard.press('Tab')
    check(
      await app
        .locator('.skip-link')
        .evaluate(
          (link) => link.matches(':focus-visible') && link.getBoundingClientRect().width > 1,
        ),
      'Keyboard navigation must reveal the skip link',
    )
    await app.keyboard.press('Tab')
    await app.locator('#yearSelect').selectOption('2026')
    await app.locator('#monthSelect').selectOption('10')
    check((await app.locator('.day-cell').count()) === 42, 'Calendar grid must contain 42 days')
    check(
      !/NaN|undefined|Infinity/.test(await app.locator('body').innerText()),
      'Empty state must not contain invalid numbers',
    )
    passed('Empty application and calendar rendering')

    await app.locator('[data-date="2026-11-16"]').click()
    const payload = '<img src=x onerror="window.__xss=1"> & " </script>'
    await app.locator('#eventTitle').fill('Lên kế hoạch tuần')
    await app.locator('#eventTime').fill('09:00')
    await app.locator('#eventNotes').fill(payload)
    await app.getByRole('button', { name: 'Thêm sự kiện', exact: true }).click()
    check((await state()).events.length === 1, 'Event must autosave')
    check((await app.locator('#dayEvents img').count()) === 0, 'Notes must not inject an image')
    check((await app.evaluate(() => window.__xss)) === undefined, 'XSS must never execute')
    await app.getByRole('button', { name: 'Sửa sự kiện: Lên kế hoạch tuần', exact: true }).click()
    check(
      (await app.locator('#eventNotes').inputValue()) === payload,
      'Special characters must round-trip',
    )
    await app.locator('#eventTitle').fill('Lên kế hoạch tuần mới')
    await app.locator('#eventNotes').fill('Ba ưu tiên nhỏ cho tuần tới.')
    await app.locator('#saveEvent').click()
    check((await state()).events[0].title === 'Lên kế hoạch tuần mới', 'Event edits must persist')
    for (const title of ['Cà phê cùng bạn', 'Đọc sách 20 phút', 'Đi bộ buổi chiều', payload]) {
      await app.locator('#eventTitle').fill(title)
      await app.locator('#saveEvent').click()
    }
    check((await state()).events.length === 5, 'All 5 events must persist')
    check((await app.locator('#dayEvents img').count()) === 0, 'Event titles must be literal text')
    passed('Event creation, editing, autosave and XSS-safe title/notes')

    await app.getByRole('tab', { name: /^Thu chi/ }).click()
    await app.locator('#amount').fill('-200000')
    await app.locator('#saveMoney').click()
    check((await state()).transactions.length === 0, 'Negative money must be rejected')
    check(
      await app.locator('#moneyError').isVisible(),
      'Invalid money must show an actionable error',
    )
    await app.locator('#amount').fill('1500000')
    check(
      (await app.locator('#amount').inputValue()) === '1,500,000',
      'Money must format while typing',
    )
    await app.locator('#amount').fill('1234')
    await app.locator('#amount').evaluate((input) => input.setSelectionRange(1, 1))
    await app.locator('#amount').press('Delete')
    check(await app.locator('#amount').inputValue() === '134', 'Delete must skip the thousands separator')
    await app.locator('#amount').fill('200000')
    await app.locator('#category').selectOption('food')
    await app.locator('#transactionFund').selectOption('living')
    await app.locator('#transactionNote').fill('Cà phê sáng')
    await app.locator('#saveMoney').click()
    await app.locator('label:has(input[name="transactionType"][value="income"])').click()
    await app.locator('#category').selectOption('family')
    await app.locator('#transactionFund').selectOption('living')
    await app.locator('#amount').fill('500000')
    await app.locator('#transactionNote').fill('Thưởng dự án')
    await app.locator('#saveMoney').click()
    check((await state()).transactions.length === 2, 'Income and expense must autosave')
    await app.getByRole('button', { name: 'Sửa giao dịch: Cà phê sáng', exact: true }).click()
    check(await app.locator('#transactionFund').inputValue() === 'living', 'Edit must restore the fund')
    await app.locator('#amount').fill('250000')
    await app.locator('#saveMoney').click()
    check(
      (await state()).transactions.find((item) => item.type === 'expense').amount === 250000,
      'Transaction edit must update amount',
    )
    await app.getByRole('button', { name: 'Sửa giao dịch: Cà phê sáng', exact: true }).click()
    await app.locator('#amount').fill('200000')
    await app.locator('#saveMoney').click()
    await app.locator('#closeDay').click()
    const day = app.locator('[data-date="2026-11-16"]')
    check(
      (await day.locator('.day-net').innerText()) === '+300k',
      'Calendar must display net +300k',
    )
    check((await day.locator('.day-pill').count()) === 2, 'Only two items may be rendered')
    check(
      (await day.locator('.day-more').innerText()) === '+3 mục khác',
      'Overflow count must be accurate',
    )
    await app.reload()
    check(
      (await state()).events.length === 5 && (await state()).transactions.length === 2,
      'Data must survive reload',
    )
    passed('Money validation, live formatting, CRUD, daily net, 2-item cap and reload persistence')

    await app.locator('#navDashboard').click()
    check(
      (await app.locator('#totalIncome').innerText()).replace(/\D/g, '') === '500000',
      'Dashboard income is incorrect',
    )
    check(
      (await app.locator('#totalExpense').innerText()).replace(/\D/g, '') === '200000',
      'Dashboard expense is incorrect',
    )
    const incomeToggle = app.locator('[aria-controls="incomeDetails"]')
    const balanceToggle = app.locator('[aria-controls="balanceDetails"]')
    await incomeToggle.press('Enter')
    check(
      (await app.locator('#incomeBreakdown').innerText()).includes('Tiền bố mẹ cho'),
      'Income disclosure must show the saved source after reload',
    )
    await balanceToggle.click()
    check(await app.locator('#incomeDetails').isHidden(), 'Only one summary disclosure should be open')
    const livingBalance = app.locator('#fundBreakdown .fund-breakdown-row').filter({ hasText: 'Sinh hoạt' })
    const livingAmounts = async () => (await livingBalance
      .locator('.fund-remaining strong, .fund-available, .fund-spent').allTextContents())
      .map((text) => text.replace(/\D/g, ''))
      .join(',')
    check(await livingAmounts() === '300000,500000,200000', 'Fund details must show remaining, available and spent')
    await app.locator('#transactionSearch').fill('ca phe')
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 1,
      'Accent-insensitive search must work',
    )
    await app.locator('#typeFilter').selectOption('income')
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 0,
      'Combined filters must work',
    )
    await app.locator('#transactionSearch').fill('')
    await app.locator('#typeFilter').selectOption('')
    await app.locator('#categoryFilter').selectOption('food')
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 1,
      'Category filter must work',
    )
    const categoryFilter = app.locator('#categoryFilter')
    const categoryValues = () => categoryFilter.locator('option').evaluateAll(
      (options) => options.map((option) => option.value).join(','),
    )
    await app.locator('#typeFilter').selectOption('expense')
    check(await categoryValues() === ',food,transport,personal-spending,education,other', 'Expense filter must list expense categories')
    check(await categoryFilter.inputValue() === 'food', 'Compatible category must stay selected')
    await app.locator('#typeFilter').selectOption('income')
    check(await categoryValues() === ',salary,family,other', 'Income filter must list income categories')
    check(await categoryFilter.inputValue() === '', 'Incompatible category must reset')
    await categoryFilter.selectOption('family')
    await app.locator('#fundFilter').selectOption('living')
    check((await app.locator('#transactionList .transaction-row').count()) === 1, 'Fund must compose with type and category')
    await app.locator('#fundFilter').selectOption('general')
    check((await app.locator('#transactionList .transaction-row').count()) === 0, 'A different fund must exclude the transaction')
    await app.getByRole('button', { name: 'Xóa bộ lọc' }).click()
    check(await app.locator('#fundFilter').inputValue() === '', 'Clearing filters must reset the fund')
    check(await categoryValues() === ',food,transport,personal-spending,education,salary,family,other', 'Clearing filters must restore all categories')
    check((await app.locator('#transactionList .transaction-row').count()) === 2, 'Clearing filters must restore both transactions')
    passed('Category options follow transaction type, and fund filtering composes and clears')
    await app.locator('#monthSelect').selectOption('11')
    check(
      (await app.locator('#totalIncome').innerText()).replace(/\D/g, '') === '0',
      'Empty month must show zero',
    )
    check(await livingAmounts() === '300000,300000,0', 'A quiet month must show carried balance and no new spending')
    await balanceToggle.click()
    check(
      !/NaN|undefined|Infinity/.test(await app.locator('#dashboardView').innerText()),
      'Empty charts must not divide by zero',
    )
    await app.locator('[data-period="year"]').click()
    check(
      (await app.locator('#totalBalance').innerText()).replace(/\D/g, '') === '300000',
      'Year mode must aggregate all months',
    )
    check(
      await app.locator('#monthSelect').isHidden(),
      'Year mode must hide irrelevant month selector',
    )
    await app.locator('#themeButton').click()
    await app.reload()
    check(
      (await app.locator('html').getAttribute('data-theme')) === 'dark',
      'Dark mode must persist',
    )
    await app.locator('#themeButton').click()
    await app.locator('#monthSelect').selectOption('10')
    passed('Dashboard month/year aggregation, search/filters, empty charts and persistent themes')

    const downloadPromise = app.waitForEvent('download')
    await app.locator('#exportButton').click()
    const download = await downloadPromise
    check(download.suggestedFilename().endsWith('.json'), 'Backup must be a JSON file')
    check(download.suggestedFilename().startsWith('vanh-flow-backup-'), 'Backup filename must use Vanh Flow')
    const backupPath = 'output/playwright/roundtrip-backup.json'
    await download.saveAs(backupPath)
    const beforeBackup = await state()
    await app.locator('#importButton').click()
    await upload('invalid.json', '{"bad":')
    await app.locator('#importError').waitFor({ state: 'visible' })
    check(await app.locator('#importError').isVisible(), 'Malformed JSON must be rejected')
    check(
      await app.locator('#confirmImport').isDisabled(),
      'Invalid import must not be confirmable',
    )
    await upload(
      'negative.json',
      JSON.stringify({
        ...beforeBackup,
        transactions: [{ ...beforeBackup.transactions[0], amount: -1 }],
      }),
    )
    check(
      await app.locator('#confirmImport').isDisabled(),
      'Invalid records must reject the entire backup',
    )
    check(
      JSON.stringify((await state()).transactions) === JSON.stringify(beforeBackup.transactions),
      'Rejected import must leave data unchanged',
    )
    await app.locator('#importFile').setInputFiles(backupPath)
    await app.locator('#confirmImport').click()
    check(
      (await state()).events.length === 5 && (await state()).transactions.length === 2,
      'Merging same backup must not duplicate data',
    )
    passed('Real JSON download/upload, malformed and invalid-record rejection, idempotent merge')

    await app.locator('#navCalendar').click()
    await app.locator('[data-date="2026-11-16"]').click()
    await app.getByRole('button', { name: `Xóa sự kiện: ${payload}`, exact: true }).click()
    await app.locator('#confirmDialog button[value="cancel"]').click()
    check((await state()).events.length === 5, 'Cancel deletion must preserve data')
    await app.getByRole('button', { name: `Xóa sự kiện: ${payload}`, exact: true }).click()
    await app.locator('#confirmAction').click()
    await app.waitForFunction(
      () => JSON.parse(localStorage.getItem('nhip.personal.v1')).events.length === 4,
    )
    check((await state()).events.length === 4, 'Confirmed event deletion must persist')
    await app.locator('#eventTitle').fill('Bản nháp chưa lưu')
    await app.locator('#closeDay').click()
    check(
      await app.locator('#confirmDialog').isVisible(),
      'Closing a draft must ask before discarding',
    )
    await app.locator('#confirmAction').click()
    await app.locator('#dayDialog').waitFor({ state: 'hidden' })
    check((await state()).events.length === 4, 'Discarding draft must not add an event')
    passed('Event deletion/cancellation and draft protection')

    for (const width of [320, 390, 768, 1440]) {
      await app.setViewportSize({ width, height: 1000 })
      const layout = await app.evaluate(() => {
        const cell = document.querySelector('[data-date="2026-11-16"]')
        const lastItem = cell.querySelector('.day-more')
        return {
          body: document.documentElement.scrollWidth <= innerWidth,
          cell:
            !lastItem ||
            lastItem.getBoundingClientRect().bottom <= cell.getBoundingClientRect().bottom,
        }
      })
      check(layout.body, `Calendar horizontal overflow at ${width}px`)
      check(layout.cell, `Calendar cell content clipped at ${width}px`)
    }
    await app.setViewportSize({ width: 390, height: 844 })
    await app.locator('#toast').waitFor({ state: 'hidden' })
    check(
      (await app.locator('#totalIncome .metric-compact').innerText()) === '500k',
      'Mobile summary must show a readable compact amount',
    )
    check(
      await app.evaluate(() => !document.activeElement.classList.contains('skip-link')),
      'Closing a drawer must not move focus to the skip link',
    )
    check(
      await app
        .locator('.skip-link')
        .evaluate((link) => getComputedStyle(link).clipPath === 'inset(50%)'),
      'Unfocused skip link must remain clipped on mobile',
    )
    await app.screenshot({ path: 'output/playwright/calendar-mobile.png', fullPage: true })
    await app.setViewportSize({ width: 1440, height: 1100 })
    await app.screenshot({ path: 'output/playwright/calendar-populated.png', fullPage: true })
    await app.locator('#navDashboard').click()
    for (const width of [320, 390, 768, 1440]) {
      await app.setViewportSize({ width, height: 1000 })
      check(
        await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `Dashboard overflow at ${width}px`,
      )
    }
    await app.setViewportSize({ width: 1440, height: 1000 })
    await app.screenshot({ path: 'output/playwright/dashboard-desktop.png', fullPage: true })
    await app.setViewportSize({ width: 390, height: 844 })
    await app.locator('#themeButton').click()
    await app.screenshot({ path: 'output/playwright/dashboard-mobile-dark.png', fullPage: true, animations: 'disabled' })
    await app.locator('#themeButton').click()
    passed(
      'Calendar/dashboard responsive layouts at 320, 390, 768, 1440px and light/dark screenshots',
    )

    await app.locator('#navCalendar').click()
    await app.locator('[data-date="2026-11-16"]').click()
    const oldRaw = await app.evaluate(() => localStorage.getItem('nhip.personal.v1'))
    await app.evaluate(() => {
      window.__setItem = Storage.prototype.setItem
      Storage.prototype.setItem = () => {
        throw new DOMException('quota', 'QuotaExceededError')
      }
    })
    await app.locator('#eventTitle').fill('Không được lưu khi đầy bộ nhớ')
    await app.locator('#saveEvent').click()
    check(
      await app.locator('#eventError').isVisible(),
      'Storage quota failure must show a form error',
    )
    check(
      (await app.evaluate(() => localStorage.getItem('nhip.personal.v1'))) === oldRaw,
      'Quota failure must preserve stored data',
    )
    await app.evaluate(() => {
      Storage.prototype.setItem = window.__setItem
    })
    await app.locator('#closeDay').click()
    await app.locator('#confirmAction').click()
    await app.locator('#dayDialog').waitFor({ state: 'hidden' })
    passed('Quota-exceeded failure preserves prior data and unsaved form')

    await app.evaluate(() => localStorage.setItem('nhip.personal.v1', '{broken-json'))
    await app.reload()
    check(await app.locator('#storageWarning').isVisible(), 'Corrupt storage must be reported')
    await app.locator('#themeButton').click()
    check(
      (await app.evaluate(() => localStorage.getItem('nhip.personal.v1'))) === '{broken-json',
      'Corrupt storage must never be overwritten',
    )
    await app.locator('#importButton').click()
    await app.locator('#importFile').setInputFiles(backupPath)
    check(
      await app.locator('input[name="importMode"][value="merge"]').isDisabled(),
      'Corrupt storage must require explicit replacement',
    )
    await app.locator('#confirmImport').click()
    await app.locator('#confirmAction').click()
    await app.locator('#storageWarning').waitFor({ state: 'hidden' })
    check((await state()).events.length === 5, 'Valid backup must recover corrupt storage')
    passed('Corrupt storage protection and explicit backup restore')
    await app.setViewportSize({ width: 1440, height: 1000 })
    await app.locator('#navDashboard').click()
    await app.getByRole('button', { name: 'Xóa giao dịch: Thưởng dự án', exact: true }).click()
    await app.locator('#confirmAction').click()
    await app.waitForFunction(
      () => JSON.parse(localStorage.getItem('nhip.personal.v1')).transactions.length === 1,
    )
    check(
      (await app.locator('#totalBalance').innerText()).includes('-'),
      'Deleting income must recalculate balance',
    )
    const current = await state()
    const bulk = {
      ...current,
      events: [],
      transactions: Array.from({ length: 25 }, (_, index) => ({
        id: `test-tx-${index}`,
        date: '2026-11-17',
        type: 'expense',
        category: 'food',
        amount: index + 1,
        note: `Kiểm thử ${index}`,
      })),
    }
    await app.locator('#importButton').click()
    await upload('bulk.json', JSON.stringify(bulk))
    await app.locator('#confirmImport').click()
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 20,
      'Pagination must start at 20',
    )
    await app.locator('#loadMore').click()
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 6,
      'Pagination must show only the remaining rows',
    )
    check(await app.locator('#loadMore').isDisabled(), 'Last page must disable next')
    await app.locator('#previousTransactions').click()
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 20,
      'Previous page must restore 20 rows',
    )
    await app.locator('#importButton').click()
    await app.locator('#importFile').setInputFiles(backupPath)
    await app.locator('input[name="importMode"][value="replace"]').check()
    await app.locator('#confirmImport').click()
    await app.locator('#confirmAction').click()
    await app.locator('#importDialog').waitFor({ state: 'hidden' })
    check((await state()).transactions.length === 2, 'Replacement must remove extra records')
    passed('Transaction deletion, recalculation, pagination and replacement')
    await app.locator('#navCalendar').click()
    await app.locator('[data-date="2026-11-16"]').click()
    await app
      .getByRole('button', { name: 'Sửa sự kiện: Lên kế hoạch tuần mới', exact: true })
      .click()
    await app.locator('#eventTitle').fill('Thay đổi từ tab chính')
    const other = await context.newPage()
    await other.clock.setFixedTime(new Date('2026-11-15T05:00:00Z'))
    await other.goto('http://127.0.0.1:4173/')
    await other.locator('[data-date="2026-11-16"]').click()
    await other
      .getByRole('button', { name: 'Sửa sự kiện: Lên kế hoạch tuần mới', exact: true })
      .click()
    await other.locator('#eventTitle').fill('Thay đổi từ tab phụ')
    await other.locator('#saveEvent').click()
    await app.waitForFunction(() =>
      JSON.parse(localStorage.getItem('nhip.personal.v1')).events.some(
        (item) => item.title === 'Thay đổi từ tab phụ',
      ),
    )
    await app.locator('#saveEvent').click()
    check(await app.locator('#eventError').isVisible(), 'A stale edit must report a conflict')
    check(
      !(await state()).events.some((item) => item.title === 'Thay đổi từ tab chính'),
      'A stale edit must not overwrite newer data',
    )
    await app.locator('#closeDay').click()
    await app.locator('#confirmAction').click()
    await app.locator('#dayDialog').waitFor({ state: 'hidden' })
    await other.close()
    await app.locator('#monthSelect').selectOption('11')
    await app.locator('#nextMonth').click()
    check(
      (await app.locator('#yearSelect').inputValue()) === '2027' &&
        (await app.locator('#monthSelect').inputValue()) === '0',
      'December rollover is incorrect',
    )
    await app.locator('#prevMonth').click()
    check(
      (await app.locator('#yearSelect').inputValue()) === '2026' &&
        (await app.locator('#monthSelect').inputValue()) === '11',
      'January rollover is incorrect',
    )
    passed('Cross-tab updates, stale edit protection and year rollover')
    const prefixed = await context.newPage()
    await prefixed.route('**/repository/**', async (route) => {
      const url = new URL(route.request().url())
      url.pathname = url.pathname.replace('/repository/', '/')
      await route.fulfill({ response: await route.fetch({ url: url.href }) })
    })
    const repositoryUrl = 'http://127.0.0.1:4173/repository/index.html?preview=1'
    await prefixed.goto(`${repositoryUrl}#dashboard`)
    check(await prefixed.locator('#dashboardView').isVisible(), 'Old dashboard links must still open dashboard')
    check(prefixed.url() === repositoryUrl, 'Old hashes must be removed without losing path or query')
    await prefixed.locator('#navCalendar').click()
    check(prefixed.url() === repositoryUrl, 'Repository navigation must keep the URL unchanged')
    check(
      (await prefixed.locator('.day-cell').count()) === 42,
      'Relative assets must work under a GitHub Pages repository path',
    )
    await prefixed.reload()
    check(
      (await prefixed.locator('.day-cell').count()) === 42,
      'Clean URL must survive reload under a repository path',
    )
    await prefixed.close()
    passed('GitHub Pages repository-relative assets, clean URLs and old-link compatibility')

    await app.evaluate(() => {
      const key = 'nhip.personal.v1'
      const backup = JSON.parse(localStorage.getItem(key))
      backup.transactions = [
        ['shopping', 'savings', 'expense', 100000],
        ['bills', 'emergency', 'expense', 100000],
        ['entertainment', 'general', 'expense', 100000],
        ['salary', 'general', 'income', 500000],
        ['side-income', 'general', 'income', 300000],
      ].map(([category, fund, type, amount], index) => ({
        id: `legacy-${index}`, date: '2026-11-16', category, fund, type, amount, note: '',
      }))
      localStorage.setItem(key, JSON.stringify(backup))
    })
    await app.reload()
    await app.locator('#navDashboard').click()
    const spending = app.locator('#categoryBreakdown .category-row')
    check(await spending.count() === 1 && /Chi tiêu cá nhân.*300\.000/s.test(await spending.innerText()),
      'Historical expenses must appear together in the chart')
    await app.locator('#categoryFilter').selectOption('personal-spending')
    check(await app.locator('#transactionList .transaction-row').count() === 3,
      'The new category filter must include all three old categories')
    await incomeToggle.click()
    check(/Lương, thưởng và làm thêm.*800\.000/s.test(await app.locator('#incomeBreakdown').innerText()),
      'Historical salary and extra income must appear together')
    await balanceToggle.click()
    check((await app.locator('#fundBreakdown dt').allTextContents()).join(',') === 'Cá nhân,Sinh hoạt',
      'Only the active funds should be shown')
    const personal = app.locator('#fundBreakdown .fund-breakdown-row').filter({ hasText: 'Cá nhân' })
    check(/500\.000/.test(await personal.locator('strong').innerText()),
      'Retired fund transactions must be included in the personal balance')
    await app.getByRole('button', { name: 'Sửa giao dịch: Chi tiêu cá nhân', exact: true }).first().click()
    check(await app.locator('#category').inputValue() === 'personal-spending',
      'Editing an old transaction must select the merged category')
    check((await app.locator('#transactionFund option').allTextContents()).join(',') === 'Cá nhân,Sinh hoạt',
      'The form must only offer active funds')
    passed('Legacy transactions use the merged categories and active funds throughout the UI')

    const blockedContext = await page.context().browser().newContext()
    try {
      await blockedContext.addInitScript(() => {
        Storage.prototype.getItem = () => {
          throw new DOMException('blocked', 'SecurityError')
        }
      })
      const blocked = await blockedContext.newPage()
      await blocked.goto('http://127.0.0.1:4173/')
      check(
        await blocked.locator('#storageWarning').isVisible(),
        'Blocked storage must not pretend autosave works',
      )
      await blocked.locator('#newEntry').click()
      await blocked.locator('#eventTitle').fill('Không có quyền lưu')
      await blocked.locator('#saveEvent').click()
      check(
        await blocked.locator('#eventError').isVisible(),
        'Blocked storage must preserve unsaved form and report an error',
      )
    } finally {
      await blockedContext.close()
    }
    passed('Blocked-storage startup and save failure handling')
    check(errors.length === 0, `Browser errors: ${errors.join('; ')}`)
    return { status: 'passed', checks: results, browserErrors: errors }
  } finally {
    await context.close()
  }
}
