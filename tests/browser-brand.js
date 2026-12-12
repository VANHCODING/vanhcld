async (page) => {
  const context = await page.context().browser().newContext()
  try {
    const app = await context.newPage()
    await app.addInitScript(() => {
      if (!localStorage.getItem('nhip.personal.v1')) {
        localStorage.setItem('nhip.personal.v1', JSON.stringify({
          app: 'nhip',
          version: 1,
          settings: { theme: 'light' },
          meta: { lastBackupAt: null },
          events: [{ id: 'legacy-event', date: '2026-11-16', title: 'Legacy event', time: '', color: 'olive', notes: '' }],
          transactions: [],
        }))
      }
    })
    await app.goto('http://127.0.0.1:4173/')
    await app.evaluate(() => document.fonts.ready)
    if (!(await app.title()).startsWith('Vanh Flow')) throw new Error('Incorrect brand title')
    if ((await app.locator('#navEventCount').textContent()).trim() !== '1') {
      throw new Error('Legacy data must remain visible after rebranding')
    }
    const layouts = []
    for (const width of [320, 390, 768, 951, 1024, 1440]) {
      await app.setViewportSize({ width, height: 900 })
      const result = await app.evaluate(() => {
        const brand = document.querySelector('.brand').getBoundingClientRect()
        const tools = document.querySelector('.sidebar-tools').getBoundingClientRect()
        const sidebar = document.querySelector('.sidebar').getBoundingClientRect()
        return {
          width: innerWidth,
          overflow: document.documentElement.scrollWidth > innerWidth,
          brandFits: brand.right <= sidebar.right,
          controlsOverlap: brand.top < tools.bottom && brand.bottom > tools.top && brand.right > tools.left,
        }
      })
      if (result.overflow || !result.brandFits || result.controlsOverlap) {
        throw new Error(JSON.stringify(result))
      }
      layouts.push(result)
    }
    await app.reload()
    const saved = await app.evaluate(() => JSON.parse(localStorage.getItem('nhip.personal.v1')))
    if (saved.app !== 'nhip' || saved.events[0]?.id !== 'legacy-event') {
      throw new Error('Rebranding must preserve legacy storage and schema')
    }
    return { status: 'passed', legacyData: 'preserved', layouts }
  } finally {
    await context.close()
  }
}
