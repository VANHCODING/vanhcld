// Playwright CLI, isolated data and local time.
async (page) => {
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce',
    timezoneId: 'Asia/Ho_Chi_Minh',
  })
  const app = await context.newPage()
  const at = (selector) => app.locator(selector)
  const check = (ok, message) => { if (!ok) throw new Error(message) }
  const errors = []
  app.on('pageerror', (error) => errors.push(error.message))
  const url = 'http://127.0.0.1:4173/'
  try {
    await app.clock.setFixedTime(new Date('2026-12-12T05:00:00Z'))
    await app.goto(url)
    await app.evaluate(() => {
      const state = NhipCore.emptyData()
      state.events = ['Họp nhóm', 'Ăn trưa', 'Đón bé', 'Tập yoga', 'Thăm nhà', 'Mua sách'].map((title, i) => ({
        id: 'e' + i, title, date: '2026-12-' + [12, 12, 12, 14, 16, 22][i],
        time: '', notes: '', color: NhipCore.COLORS[i % 4],
      }))
      state.transactions = [['salary', 15000000], ['food', 156000], ['transport', 92000],
        ['personal-spending', 9500000], ['education', 450000], ['other', 56000]]
        .map(([category, amount], i) => ({
          id: 't' + i, date: '2026-12-' + (12 + i), type: i ? 'expense' : 'income',
          category, amount, note: '',
        }))
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(state))
    })
    await app.reload()
    await app.evaluate(() => document.fonts.ready)
    const widths = [320, 360, 381, 390, 520, 521, 650, 651, 768, 950, 951, 1024, 1251, 1280, 1440, 1680]
    for (const width of widths) {
      await app.setViewportSize({ width, height: 844 })
      for (const view of ['Calendar', 'Dashboard']) {
        await at('#nav' + view).click()
        const problem = await app.evaluate(() => {
          const box = (id) => document.querySelector(id).getBoundingClientRect()
          if (document.documentElement.scrollWidth > innerWidth) return 'overflow'
          if (box('#yearSelect').right > box('#prevMonth').left || box('#monthSelect').right > box('#yearSelect').left)
            return 'period controls overlap'
          for (const item of document.querySelectorAll(
            '.period-toolbar,.summary-item strong,.metric-label,.category-label span,.day-net,.day-more,.day-cell'
          )) {
            if (item.clientWidth && (item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1))
              return 'clipped ' + item.className + ' ' + item.innerText
          }
        })
        check(!problem, view + ' ' + width + 'px ' + problem)
        if ([320, 390, 1280].includes(width))
          await app.screenshot({ path: 'output/playwright/flow-' + view + '-' + width + '.png', fullPage: true })
      }
    }
    await app.setViewportSize({ width: 320, height: 740 })
    await at('[aria-controls=expenseDetails]').click()
    check((await at('#expenseExact').innerText()).includes('10.254.000 ₫'), 'Exact expense total missing')
    check(await at('#expenseBreakdown dt').count() === 5, 'Expense categories missing')
    await at('[aria-controls=incomeDetails]').click()
    check(await at('#expenseDetails').isHidden(), 'Summary disclosures must be exclusive')
    await at('#addBudget').click()
    await at('#budgetAmount').fill('12,34')
    await at('#budgetForm button[type=submit]').click()
    check(await at('#budgetError').isVisible(), 'Do not silently turn 12,34 into 1234')
    await at('#budgetAmount').fill('1234567')
    await app.keyboard.press('Escape')
    await at('#confirmDialog button[value=cancel]').click()
    check(await at('#budgetAmount').inputValue() === '1,234,567', 'Keep draft on cancel')
    await at('#budgetDialog .icon-button').click()
    await at('#confirmAction').click()
    await at('#budgetDialog').waitFor({ state: 'hidden' })
    await at('#addRecurring').click()
    await at('#recurringNote').fill('Tiền học')
    await app.mouse.click(2, 4)
    await at('#confirmAction').click()
    await at('#recurringDialog').waitFor({ state: 'hidden' })
    await at('#navCalendar').click()
    await at('#nextUpcoming').click()
    check((await at('#upcomingList').innerText()).includes('Tập yoga'), 'Fourth event is unreachable')
    await at('#nextUpcoming').click()
    check(await at('#nextUpcoming').isDisabled(), 'End of upcoming list')
    await at('#previousUpcoming').click()
    check((await at('#upcomingStatus').innerText()).startsWith('4–6'), 'Previous page failed')
    await at('[data-date="2026-12-12"]').click()
    await at('#moneyTab').click()
    await at('#amount').fill('999999999999')
    await at('#saveMoney').click()
    check(await at('#dayDialog #dayStatus').isVisible(), 'Save feedback must be in the dialog')
    check(await at('#dayTotals strong').evaluateAll((items) => items.every((el) =>
      el.scrollWidth <= el.clientWidth && el.offsetHeight < 30)), 'Do not wrap digits across lines')
    await at('#closeDay').click()
    await at('#nextMonth').click()
    check(await at('.day-cell[tabindex="0"]').getAttribute('data-date') === '2027-01-01',
      'Keyboard navigation should start inside the new month')
    await at('.day-cell[tabindex="0"]').press('ArrowLeft')
    check(await app.evaluate(() => document.activeElement.dataset.date === '2026-12-31' &&
      document.activeElement.getBoundingClientRect().bottom <= innerHeight), 'Keyboard target should be visible')

    const midnight = await context.newPage()
    await midnight.clock.install({ time: new Date('2026-12-31T16:59:40Z') })
    await midnight.goto(url)
    await midnight.clock.fastForward(25000)
    check(await midnight.locator('.is-today').getAttribute('data-date') === '2027-01-01',
      'Calendar should refresh at local midnight')
    check(await midnight.locator('#yearSelect').inputValue() === '2027', 'Follow today across years')
    const blocked = await context.newPage()
    await blocked.addInitScript(() => {
      Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError') }
      URL.createObjectURL = () => { window.unexpectedExport = true }
    })
    await blocked.goto(url)
    await blocked.locator('#exportButton').click()
    check(await blocked.evaluate(() => !window.unexpectedExport && !document.querySelector('#toast').hidden),
      'Blocked storage should not export a misleading empty file')
    check(!errors.length, errors.join('\n'))
    return { status: 'passed', widths, errors }
  } finally {
    await context.close()
  }
}
