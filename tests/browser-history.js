async (page) => {
  const context = await page.context().browser().newContext({
    viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh', hasTouch: true,
  })
  const app = await context.newPage()
  const at = (selector) => app.locator(selector)
  const check = (condition, message) => { if (!condition) throw new Error(message) }
  const rows = () => at('#transactionList .transaction-description strong').allTextContents()
  const expense = (id, date, note, fund = 'living') => ({
    id, date, note, fund, type: 'expense', category: 'food', amount: 146000,
  })
  try {
    await app.clock.setFixedTime(new Date('2026-12-03T05:00:00Z'))
    await app.addInitScript((transactions) => localStorage.setItem('nhip.personal.v1',
      JSON.stringify({ app: 'nhip', version: 1, events: [], transactions })), [
      expense('dec', '2026-12-03', 'Ăn sáng tháng 12'),
      expense('nov', '2026-11-08', 'Tiền ăn tháng 11'),
      expense('personal', '2026-11-09', 'Ăn uống cá nhân', 'general'),
      expense('previous', '2025-12-01', 'Bữa tối năm trước'),
    ])
    await app.goto('http://127.0.0.1:4173/')
    await at('#navDashboard').click()
    await at('#fundFilter').selectOption('living')
    check((await rows()).join() === 'Ăn sáng tháng 12', 'Default scope must follow December')
    await at('#transactionScope').selectOption('year')
    check((await rows()).join() === 'Ăn sáng tháng 12,Tiền ăn tháng 11', 'Year scope must include November')
    check(await at('#totalExpense').getAttribute('title') === '146.000 ₫', 'History scope must preserve dashboard totals')
    await app.getByRole('button', { name: 'Sửa giao dịch: Tiền ăn tháng 11' }).click()
    check(await at('#entryDate').inputValue() === '2026-11-08', 'Older transaction must open on its own date')
    await at('#closeDay').click()
    check(await at('#monthSelect').inputValue() === '11', 'Editing older history must preserve December')

    await at('#transactionScope').selectOption('all')
    check((await rows()).join() === 'Ăn sáng tháng 12,Tiền ăn tháng 11,Bữa tối năm trước',
      'All-history scope must include prior years in newest-first order')
    await at('#transactionSearch').fill('sinh hoat 8/11/2026 146.000')
    check((await rows()).join() === 'Tiền ăn tháng 11', 'Search must match fund, displayed date and formatted amount')
    await at('#transactionSearch').fill('')
    await at('#transactionScope').selectOption('range')
    await at('#transactionFrom').fill('2026-11-08')
    await at('#transactionTo').fill('2026-11-08')
    check((await rows()).join() === 'Tiền ăn tháng 11', 'Range must include both endpoints')
    await at('#transactionTo').fill('2026-11-07')
    check(await at('#transactionRangeError').isVisible(), 'Reversed range must show an error')
    await at('#transactionTo').fill('')
    check((await rows()).length === 2, 'An open-ended range must include later transactions')
    await at('#resetTransactionFilters').click()
    check(await at('#transactionRange').isHidden(), 'Reset must hide custom dates')
    check(await at('#fundFilter').inputValue() === '' && await at('#transactionFrom').inputValue() === '',
      'Reset must clear filters and dates together')
    check((await rows()).length === 1, 'Reset must return to the current month')
    await at('[data-period=year]').click()
    check((await rows()).length === 3, 'Default scope must follow the dashboard year mode')
    for (const width of [1024, 700, 390, 320]) {
      await app.setViewportSize({ width, height: 800 })
      await at('#transactionScope').selectOption('range')
      check(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `Filters must fit the ${width}px viewport`)
    }
    return { status: 'passed', history: 'month, year, all time, date range', mobile: '320px' }
  } finally {
    await context.close()
  }
}
