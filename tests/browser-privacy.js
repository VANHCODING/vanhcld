async (page) => {
  const root = 'http://127.0.0.1:4173'
  const browser = page.context().browser()
  const source = await browser.newContext()
  const destination = await browser.newContext()
  const check = (condition, message) => { if (!condition) throw new Error(message) }
  const password = 'Mật khẩu sao lưu dài cho bài test'
  const title = 'Lịch riêng cho kiểm thử'
  const key = 'nhip.personal.v1'
  try {
    const app = await source.newPage()
    const response = await app.goto(root)
    check(response.headers()['x-frame-options'] === 'DENY', 'Preview server must disallow embedding')
    check(response.headers()['x-content-type-options'] === 'nosniff', 'Preview server must set nosniff')
    check((await source.request.post(root)).status() === 405, 'Preview server must reject writes')
    for (const path of ['/package.json', '/tests/browser-smoke.js', '/assets/%00']) {
      check((await source.request.get(root + path)).status() === 404, 'Preview server must only serve public files')
    }
    const policy = await app.evaluate(async () => {
      const blocked = new Promise((resolve) => {
        document.addEventListener('securitypolicyviolation', (event) => resolve(event.effectiveDirective), { once: true })
      })
      try { await fetch('/assets/core.js') } catch { return await blocked }
      return ''
    })
    check(policy === 'connect-src', 'Application policy must block script-initiated connections')
    const fontOk = await app.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].some((font) => font.family === 'Jakarta' && font.status === 'loaded')
    })
    check(fontOk, 'Compressed font must load under CSP')
    await app.locator('#newEntry').click()
    await app.locator('#eventTitle').fill(title)
    await app.locator('#saveEvent').click()
    await app.locator('#closeDay').click()
    const fetchBackup = async () => {
      await app.locator('#helpButton').click()
      await app.locator('#openEncryptedBackup').click()
      await app.locator('#backupPassword').fill(password)
      await app.locator('#backupPasswordConfirm').fill(password)
      const download = app.waitForEvent('download')
      await app.locator('#confirmEncryptedExport').click()
      await app.locator('#encryptedBackupDialog').waitFor({ state: 'hidden' })
      return download
    }
    const download = await fetchBackup()
    check(download.suggestedFilename().endsWith('.vflow'), 'Encrypted backups must keep their file extension')
    const stream = await download.createReadStream()
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const buffer = Buffer.concat(chunks)
    const encrypted = JSON.parse(buffer.toString())
    check(!buffer.toString().includes(title) && !buffer.toString().includes(password),
      'Encrypted file must omit the original text and password')
    const second = await fetchBackup()
    const secondStream = await second.createReadStream()
    const secondChunks = []
    for await (const chunk of secondStream) secondChunks.push(chunk)
    const next = JSON.parse(Buffer.concat(secondChunks).toString())
    check(encrypted.salt !== next.salt && encrypted.iv !== next.iv, 'Each backup must have new salt and IV')
    const filePath = 'output/playwright/security-backup.vflow'
    await download.saveAs(filePath)
    check((await source.request.get(root + '/' + filePath)).status() === 404, 'A backup inside the workspace must stay private')

    const reader = await destination.newPage()
    await reader.goto(root)
    await reader.locator('#importButton').click()
    const file = reader.locator('#importFile')
    const corrupted = Buffer.from(encrypted.ciphertext, 'base64')
    corrupted[0] ^= 1
    await file.setInputFiles({ name: 'changed.vflow', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...encrypted, ciphertext: corrupted.toString('base64') })) })
    const unlock = async (value) => {
      await reader.locator('#unlockPassword').fill(value)
      await reader.locator('#unlockBackup').click()
    }
    await unlock(password)
    await reader.locator('#importError').waitFor()
    check(await reader.locator('#confirmImport').isDisabled(), 'Changed ciphertext must not be importable')
    await file.setInputFiles(filePath)
    await unlock('Mật khẩu sai để kiểm thử')
    await reader.locator('#importError').waitFor()
    check(await reader.locator('#confirmImport').isDisabled(), 'Wrong password must not be importable')
    check(await reader.evaluate((key) => localStorage.getItem(key), key) === null,
      'Failed decryption must leave storage untouched')
    await unlock(password)
    await reader.locator('#confirmImport').click()
    const imported = await reader.evaluate((key) => JSON.parse(localStorage.getItem(key)), key)
    check(imported.events[0]?.title === title, 'Correct password must restore data on the other device')
    return { status: 'passed', csp: policy, backup: 'encrypted round-trip', font: 'woff2' }
  } finally {
    await source.close()
    await destination.close()
  }
}
