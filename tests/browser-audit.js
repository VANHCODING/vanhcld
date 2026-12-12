async (page) => {
  const results = []
  const check = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  for (const dense of [false, true]) {
    const context = await page
      .context()
      .browser()
      .newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        timezoneId: 'Asia/Ho_Chi_Minh',
      })
    try {
      const app = await context.newPage()
      const errors = []
      app.on('pageerror', (error) => errors.push(error.message))
      await app.addInitScript(
        ({ dense }) => {
          const date = (index) =>
            dense
              ? '2026-11-16'
              : `2026-${String((index % 12) + 1).padStart(2, '0')}-${String((Math.floor(index / 12) % 28) + 1).padStart(2, '0')}`
          const data = {
            app: 'nhip',
            version: 1,
            settings: { theme: 'light' },
            meta: { lastBackupAt: null },
            events: Array.from({ length: 10000 }, (_, index) => ({
              id: `e_${index}`,
              date: date(index),
              title: `Sự kiện ${index}`,
              time: '09:00',
              color: 'olive',
              notes: 'Ghi chú kiểm thử',
            })),
            transactions: Array.from({ length: 5000 }, (_, index) => ({
              id: `t_${index}`,
              date: date(index),
              type: index % 2 ? 'income' : 'expense',
              amount: 25000,
              category: 'food',
              note: `Kiểm thử ${index}`,
            })),
          }
          if (!localStorage.getItem('nhip.personal.v1'))
            localStorage.setItem('nhip.personal.v1', JSON.stringify(data))
        },
        { dense },
      )
      const cdp = await context.newCDPSession(app)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      await app.goto('http://127.0.0.1:4173/')
      await app.locator('.day-cell').first().waitFor()
      const measure = async (selector) =>
        app.evaluate(async (selector) => {
          const start = performance.now()
          document.querySelector(selector).click()
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
          return Math.round(performance.now() - start)
        }, selector)
      const initial = await app.evaluate(() =>
        Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
      )
      await app.locator('#yearSelect').selectOption('2026')
      await app.locator('#monthSelect').selectOption('10')
      const month = await measure('#nextMonth')
      await measure('#prevMonth')
      const dashboard = await measure('#navDashboard')
      const search = await app.evaluate(async () => {
        const input = document.querySelector('#transactionSearch')
        const start = performance.now()
        input.value = 'kiểm thử 12'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        )
        return Math.round(performance.now() - start)
      })
      await measure('#navCalendar')
      const drawer = await measure('[data-date="2026-11-16"]')
      const rows = await app.locator('#dayEvents .event-row').count()
      const domNodes = await app.locator('*').count()
      const overflow = await app.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      )
      check(!overflow, 'Mobile page must not overflow')
      check(rows <= 20, 'Daily event list must remain bounded at 20 rows')
      check(
        (await app.locator('#dayTransactions .transaction-row').count()) <= 20,
        'Daily money list must remain bounded at 20 rows',
      )
      check(domNodes < 3000, 'Maximum data must not create an unbounded DOM')
      check(drawer < 1500, `Drawer response regression: ${drawer}ms at 4x CPU slowdown`)
      if (dense) {
        const firstTitle = await app
          .locator('#dayEvents .event-copy strong')
          .first()
          .innerText()
        await app.locator('#eventTitle').fill('Bản nháp qua trang')
        await app.locator('[data-day-page="events-next"]').tap()
        check(
          (await app.locator('#dayEvents .event-copy strong').first().innerText()) !==
            firstTitle,
          'Event pagination must change records',
        )
        check(
          (await app.locator('#eventTitle').inputValue()) === 'Bản nháp qua trang',
          'Pagination must preserve a draft',
        )
        check(
          await app.locator('#dayEvents').evaluate((list) => list.scrollTop === 0),
          'Next page must start at its first record',
        )
        await app.locator('[data-day-page="events-prev"]').tap()
        check(
          (await app.locator('#dayEvents .event-copy strong').first().innerText()) ===
            firstTitle,
          'Previous page must restore records',
        )
        await app.locator('#eventTitle').fill('')
        await app.locator('#dayEvents button').first().tap()
        await app.locator('#eventTitle').fill('Đã kiểm thử chỉnh sửa ở giới hạn dữ liệu')
        const save = await measure('#saveEvent')
        check(
          await app.evaluate(() =>
            JSON.parse(localStorage.getItem('nhip.personal.v1')).events.some(
              (record) => record.title === 'Đã kiểm thử chỉnh sửa ở giới hạn dữ liệu',
            ),
          ),
          'Editing maximum data must persist',
        )
        await app.locator('#moneyTab').tap()
        const firstNote = await app
          .locator('#dayTransactions .transaction-description strong')
          .first()
          .innerText()
        await app.locator('[data-day-page="money-next"]').tap()
        check(
          (await app
            .locator('#dayTransactions .transaction-description strong')
            .first()
            .innerText()) !== firstNote,
          'Money pagination must change records',
        )
        await app.locator('[data-day-page="money-prev"]').tap()
        await app.locator('#dayTransactions button').first().tap()
        await app.locator('#amount').fill('0')
        await app.locator('#saveMoney').tap()
        check(
          await app.locator('#moneyError').isVisible(),
          'Touch submit must reject zero money',
        )
        await app.locator('#amount').fill('999999999999')
        await app.locator('#transactionNote').fill('Ghi chú dài '.repeat(20))
        const saveMoney = await measure('#saveMoney')
        check(
          await app.locator('#moneyError').isHidden(),
          'Maximum valid amount must save on mobile',
        )
        for (const [width, height] of [
          [320, 640],
          [390, 844],
          [844, 390],
          [390, 360],
        ]) {
          await app.setViewportSize({ width, height })
          const layout = await app.evaluate(
            (width) => ({
              page: document.documentElement.scrollWidth <= width && innerWidth <= width + 1,
              drawer:
                document.querySelector('.drawer-body').scrollWidth <=
                document.querySelector('.drawer-body').clientWidth,
              entries:
                document.querySelector('#dayTransactions').scrollWidth <=
                document.querySelector('#dayTransactions').clientWidth,
              font: Number.parseFloat(
                getComputedStyle(document.querySelector('#amount')).fontSize,
              ),
              viewport: [innerWidth, document.documentElement.scrollWidth],
              offenders: [...document.querySelectorAll('body > *, .app-shell *')]
                .map((node) => ({
                  name: typeof node.className === 'string' ? node.className : node.tagName,
                  right: Math.round(node.getBoundingClientRect().right),
                  width: Math.round(node.getBoundingClientRect().width),
                }))
                .filter((node) => node.right > width + 1)
                .slice(0, 25),
            }),
            width,
          )
          if (!layout.page)
            await app.screenshot({
              path: 'output/playwright/audit-overflow.png',
              fullPage: true,
            })
          check(
            layout.page && layout.drawer && layout.entries,
            `Touch drawer overflow at ${width}x${height}: ${JSON.stringify(layout)}`,
          )
          check(layout.font >= 16, 'Mobile text inputs must be at least 16px')
          await app.locator('#amount').focus()
          await app.locator('#saveMoney').scrollIntoViewIfNeeded()
          check(
            await app.locator('#saveMoney').evaluate((button) => {
              const box = button.getBoundingClientRect()
              return box.top >= 0 && box.bottom <= innerHeight
            }),
            'Submit must remain reachable with a short viewport',
          )
        }
        await app.setViewportSize({ width: 390, height: 844 })
        await app.screenshot({
          path: 'output/playwright/audit-touch-drawer.png',
          fullPage: true,
        })
        results.push({
          dataset: 'maximum-data-editing',
          save,
          saveMoney,
          touchViewports: 4,
          pagination: 'passed',
        })
      }
      await app.locator('#closeDay').tap()
      await app.locator('#dayDialog').waitFor({ state: 'hidden' })
      const navigationSamples = []
      for (let index = 0; index < 6; index++) {
        navigationSamples.push(await measure('#nextMonth'))
        navigationSamples.push(await measure('#prevMonth'))
      }
      check(
        (await app.locator('.day-cell').count()) === 42,
        'Repeated navigation must not accumulate cells',
      )
      check(
        (await app.locator('*').count()) < 3000,
        'Repeated navigation must not grow the DOM',
      )
      check(errors.length === 0, `Browser errors: ${errors.join('; ')}`)
      check(
        await app.evaluate(() => {
          const data = JSON.parse(localStorage.getItem('nhip.personal.v1'))
          return data.events.length === 10000 && data.transactions.length === 5000
        }),
        'Audit must not lose records',
      )
      results.push({
        dataset: dense ? 'all-in-one-day' : 'spread-over-year',
        events: 10000,
        transactions: 5000,
        cpuSlowdown: 4,
        initial,
        month,
        dashboard,
        search,
        drawer,
        navigationRange: [Math.min(...navigationSamples), Math.max(...navigationSamples)],
        rows,
        domNodes,
        overflow,
        errors,
      })
    } finally {
      await context.close()
    }
  }
  const edgeContext = await page
    .context()
    .browser()
    .newContext({
      viewport: { width: 320, height: 640 },
      isMobile: true,
      hasTouch: true,
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
  try {
    const app = await edgeContext.newPage()
    const errors = []
    app.on('pageerror', (error) => errors.push(error.message))
    await app.goto('http://127.0.0.1:4173/')
    await app.evaluate(() => {
      const data = NhipCore.emptyData()
      data.events = Array.from({ length: 21 }, (_, index) => ({
        id: `edge_e_${index}`,
        date: '2026-11-16',
        title: `Mục ${String(index).padStart(2, '0')}`,
        time: '',
        color: 'olive',
        notes: '',
      }))
      data.transactions = Array.from({ length: 21 }, (_, index) => ({
        id: `edge_t_${index}`,
        date: '2026-11-16',
        type: 'expense',
        amount: 1000,
        category: 'food',
        note: `Khoản ${index}`,
      }))
      localStorage.setItem('nhip.personal.v1', JSON.stringify(data))
    })
    await app.reload()
    await app.locator('#yearSelect').selectOption('2026')
    await app.locator('#monthSelect').selectOption('10')
    await app.locator('[data-date="2026-11-16"]').tap()
    await app.locator('[data-day-page="events-next"]').tap()
    check(
      (await app.locator('#dayEvents .event-row').count()) === 1,
      'Last event page must contain the remaining row',
    )
    check(
      await app.locator('[data-day-page="events-next"]').isDisabled(),
      'Last page must disable next',
    )
    await app.locator('#dayEvents .row-actions button').last().tap()
    await app.locator('#confirmAction').tap()
    await app.waitForFunction(
      () => document.querySelectorAll('#dayEvents .event-row').length === 20,
    )
    check(
      await app.locator('#dayEventsPagination').isHidden(),
      'Deleting the last page must clamp to a valid page',
    )
    await app.locator('#moneyTab').tap()
    await app.locator('[data-day-page="money-next"]').tap()
    check(
      (await app.locator('#dayTransactions .transaction-row').count()) === 1,
      'Last money page must contain the remaining row',
    )
    await app.locator('#dayTransactions .row-actions button').last().tap()
    await app.locator('#confirmAction').tap()
    await app.waitForFunction(
      () => document.querySelectorAll('#dayTransactions .transaction-row').length === 20,
    )
    check(
      await app.locator('#dayTransactionsPagination').isHidden(),
      'Money pagination must clamp after deletion',
    )
    await app.locator('#entryDate').fill('2026-11-17')
    await app.locator('#entryDate').dispatchEvent('change')
    check(
      (await app.locator('#dayTransactions .transaction-row').count()) === 0,
      'Day index must not leak records from the previous date',
    )
    check(
      await app.locator('#dayTransactionsPagination').isHidden(),
      'Empty dates must not retain pagination',
    )
    await app.locator('#closeDay').tap()
    await app.locator('#importButton').tap()
    const oversized = await app.evaluate(() => {
      const data = NhipCore.emptyData()
      data.events = Array.from({ length: 5000 }, (_, index) => ({
        id: `large_${index}`,
        date: '2026-11-16',
        title: 'Ghi chu',
        time: '',
        color: 'olive',
        notes: 'ậ'.repeat(300),
      }))
      return JSON.stringify(data)
    })
    check(
      Buffer.byteLength(oversized) < 5 * 1024 * 1024,
      'Fixture must fit the input byte limit',
    )
    await app.locator('#importFile').setInputFiles({
      name: 'large.json',
      mimeType: 'application/json',
      buffer: Buffer.from(oversized),
    })
    await app.locator('#confirmImport').tap()
    await app.locator('#importError').waitFor({ state: 'visible' })
    check(
      (await app.locator('#importError').innerText()).includes('5 MB'),
      'Import must reserve enough space for its own future export',
    )
    check(
      await app.evaluate(() => {
        const data = JSON.parse(localStorage.getItem('nhip.personal.v1'))
        return data.events.length === 20 && data.transactions.length === 20
      }),
      'Rejected large import must preserve all prior records',
    )
    check(errors.length === 0, `Edge-case browser errors: ${errors.join('; ')}`)
    results.push({
      dataset: 'pagination-and-byte-boundaries',
      eventLastPageDeletion: 'passed',
      moneyLastPageDeletion: 'passed',
      emptyDay: 'passed',
      utf8BackupSizeProtection: 'passed',
      errors,
    })
  } finally {
    await edgeContext.close()
  }
  return results
}
