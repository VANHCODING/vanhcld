async (page) => {
  const results = {}
  const check = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  const browser = page.context().browser()
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const delayed = await browser.newContext()
  try {
    const stale = await delayed.newPage()
    await stale.addInitScript(() => {
      const addListener = window.addEventListener.bind(window)
      window.addEventListener = (type, ...args) => {
        if (type !== 'storage') addListener(type, ...args)
      }
      const createUrl = URL.createObjectURL.bind(URL)
      URL.createObjectURL = (blob) => {
        window.__exportBlob = blob
        return createUrl(blob)
      }
    })
    await stale.goto('http://127.0.0.1:4173/')
    await stale.evaluate(() => {
      const data = NhipCore.emptyData()
      data.events.push({
        id: 'first',
        date: '2026-11-16',
        title: 'Ban dau',
        time: '',
        color: 'olive',
        notes: '',
      })
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    await stale.reload()
    const writer = await delayed.newPage()
    await writer.goto('http://127.0.0.1:4173/')
    await writer.evaluate(() => {
      const data = JSON.parse(localStorage.getItem(NhipCore.STORAGE_KEY))
      data.events.push({ ...data.events[0], id: 'second', title: 'Moi tu tab khac' })
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    check(
      (await stale.locator('#navEventCount').textContent()) === '1',
      'Storage delivery must be suppressed for this case',
    )
    await stale.locator('#exportButton').click()
    results.exportedRecords = await stale.evaluate(
      async () => JSON.parse(await window.__exportBlob.text()).events.length,
    )
    check(
      results.exportedRecords === 2,
      'Export must include latest persisted data before storage delivery',
    )

    const app = await context.newPage()
    const other = await context.newPage()
    const errors = []
    app.on('pageerror', (error) => errors.push(error.message))
    await app.goto('http://127.0.0.1:4173/')
    await app.evaluate(() => {
      const data = NhipCore.emptyData()
      data.events.push({
        id: 'live',
        date: '2026-11-16',
        title: 'Giu lai',
        time: '',
        color: 'olive',
        notes: '',
      })
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    await app.reload()
    await other.goto('http://127.0.0.1:4173/')
    const backup = await app.evaluate(() => {
      const data = NhipCore.emptyData()
      data.events.push({
        id: 'backup',
        date: '2026-11-16',
        title: 'Ban sao',
        time: '',
        color: 'olive',
        notes: '',
      })
      return JSON.stringify(data)
    })
    await app.locator('#importButton').click()
    await app
      .locator('#importFile')
      .setInputFiles({
        name: 'backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(backup),
      })
    await app.locator('input[name="importMode"][value="replace"]').check()
    await app.locator('#confirmImport').evaluate((button) => {
      button.click()
      button.click()
    })
    await app.locator('#confirmDialog').waitFor({ state: 'visible' })
    await other.evaluate(() => {
      const data = JSON.parse(localStorage.getItem(NhipCore.STORAGE_KEY))
      data.events.push({ ...data.events[0], id: 'new-live', title: 'Trong luc xac nhan' })
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    await app.waitForFunction(() => document.querySelector('#navEventCount').textContent === '2')
    await app.locator('#confirmAction').click()
    await app.locator('#importError').waitFor({ state: 'visible' })
    check(
      await app.locator('#importDialog').isVisible(),
      'Changed data must require a new confirmation',
    )
    check(
      (await app.evaluate(
        () => JSON.parse(localStorage.getItem(NhipCore.STORAGE_KEY)).events.length,
      )) === 2,
      'New records must survive stale replacement',
    )
    await app.locator('#confirmImport').click()
    await app.locator('#confirmAction').click()
    await app.locator('#importDialog').waitFor({ state: 'hidden' })
    check(
      (await app.evaluate(
        () => JSON.parse(localStorage.getItem(NhipCore.STORAGE_KEY)).events[0].id,
      )) === 'backup',
      'A fresh explicit confirmation must still restore data',
    )
    results.concurrentReplacement = 'Protected; retry succeeded'

    await app.evaluate(() => {
      const data = NhipCore.emptyData()
      data.transactions = Array.from({ length: 5000 }, (_, index) => ({
        id: `t_${index}`,
        date: '2026-11-16',
        type: 'expense',
        amount: 1000,
        category: 'food',
        note: `Khoan ${index}`,
      }))
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    await app.reload()
    await app.locator('#navDashboard').click()
    await app.locator('#yearSelect').selectOption('2026')
    await app.locator('#monthSelect').selectOption('10')
    await app.bringToFront()
    const cdp = await context.newCDPSession(app)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    results.paging = await app.evaluate(async () => {
      const samples = []
      const nodeCounts = []
      for (let index = 0; index < 40; index++) {
        const start = performance.now()
        document.querySelector('#loadMore').click()
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        samples.push(Math.round(performance.now() - start))
        nodeCounts.push(document.querySelectorAll('*').length)
      }
      return {
        rows: document.querySelectorAll('#transactionList .transaction-row').length,
        maxMs: Math.max(...samples),
        lastMs: samples.at(-1),
        minNodes: Math.min(...nodeCounts),
        maxNodes: Math.max(...nodeCounts),
      }
    })
    check(
      results.paging.rows === 20,
      'Dashboard must keep at most 20 rows after 40 next-page clicks',
    )
    check(
      results.paging.maxNodes - results.paging.minNodes < 10,
      'Repeated paging must not accumulate DOM',
    )
    check(
      (await app.locator('#transactionPageStatus').textContent()) === '801–820 / 5000',
      'Page range must track offset',
    )
    await app.locator('#transactionSearch').fill('Khoan 4999')
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 1,
      'Searching must reset page offset',
    )
    check(
      await app.locator('#transactionPagination').isHidden(),
      'Single result must hide pagination',
    )
    await app.locator('#transactionSearch').fill('')
    check(
      (await app.locator('#transactionPageStatus').textContent()) === '1–20 / 5000',
      'Clearing search must restore first page',
    )
    check(
      await app.locator('#previousTransactions').isDisabled(),
      'First page must disable previous',
    )
    await app.evaluate(() => {
      const next = document.querySelector('#loadMore')
      for (let index = 0; index < 249; index++) next.click()
    })
    check(await app.locator('#loadMore').isDisabled(), 'Last page must disable next')
    check(
      (await app.locator('#transactionPageStatus').textContent()) === '4981–5000 / 5000',
      'Last page range must be exact',
    )
    await other.evaluate(() => {
      const data = JSON.parse(localStorage.getItem(NhipCore.STORAGE_KEY))
      data.transactions = data.transactions.slice(0, 21)
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    await app.waitForFunction(
      () => document.querySelector('#transactionPageStatus').textContent === '21–21 / 21',
    )
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 1,
      'Shrinking data must clamp to last valid page',
    )
    await other.evaluate(() => {
      const data = JSON.parse(localStorage.getItem(NhipCore.STORAGE_KEY))
      data.transactions.pop()
      localStorage.setItem(NhipCore.STORAGE_KEY, JSON.stringify(data))
    })
    await app.waitForFunction(
      () => document.querySelector('#transactionPageStatus').textContent === '1–20 / 20',
    )
    check(
      (await app.locator('#transactionList .transaction-row').count()) === 20,
      'Removing final page must return to previous page',
    )
    const overflow = await app.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    check(!overflow, 'Mobile dashboard pagination must not overflow')
    await app.screenshot({
      path: 'output/playwright/dashboard-pagination-mobile.png',
      fullPage: true,
    })
    check(errors.length === 0, `Browser errors: ${errors.join('; ')}`)
    results.browserErrors = errors
    return results
  } finally {
    await context.close()
    await delayed.close()
  }
}
