// Run against the production bundle, with a private Chrome profile and an in-memory IPC fixture.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  chromiumSandbox: true,
  ignoreDefaultArgs: ['--hide-scrollbars'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1160, height: 760 }, colorScheme: 'light' })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (u.origin !== 'https://keyfolio.test') return route.abort()
    return route.fulfill({ path: resolve('dist', u.pathname.slice(1) || 'index.html') })
  })
  await page.addInitScript(() => {
    let items = []
    let saved = []
    let templates = []
    const filterList = () => ({ items: structuredClone(saved), damaged: false })
    window.fieldCalls = []
    window.copyCount = 0
    const statusSummary = ({ note, ...s }) => ({ ...s, hasNote: !!note.trim() })
    const summary = () =>
      items.map(({ password, totp, codes, notes, phone, recovery, statuses, ...a }) => ({
        ...a,
        statuses: statuses.map(statusSummary),
        loginStatus: a.loginStatus ? statusSummary(a.loginStatus) : null,
        distributionStatus: a.distributionStatus ? statusSummary(a.distributionStatus) : null,
        hasTotp: !!totp,
        hasCodes: !!codes,
        hasPhone: !!phone,
        hasRecovery: !!recovery,
      }))
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        const a = args?.account && JSON.parse(JSON.stringify(args.account))
        switch (cmd) {
          case 'default_file':
            return ['/test/Keyfolio.sqlite3', false]
          case 'enter':
            if (window.rejectPassword) throw '主密码不正确'
            return { items: summary(), filters: filterList(), damaged: window.damaged ?? 0 }
          case 'list':
            if (window.failList) throw '列表读取失败'
            return { items: summary(), filters: filterList(), damaged: window.damaged ?? 0 }
          case 'pick_file':
            return '/test/recovered.sqlite3'
          case 'recover_as':
            if (window.failRecovery) throw '无法创建文件'
            window.damaged = 0
            return { items: summary(), filters: filterList(), damaged: 0 }
          case 'note_templates':
            return { items: structuredClone(templates), damaged: false }
          case 'save_note_template': {
            const template = JSON.parse(JSON.stringify(args.template))
            template.id ||= crypto.randomUUID()
            template.revision++
            templates = [...templates.filter((t) => t.id !== template.id), template]
            return structuredClone(template)
          }
          case 'delete_note_template':
            templates = templates.filter((t) => t.id !== args.id)
            return
          case 'export_kdbx': {
            window.noteTemplate = args.noteTemplate
            window.exportCalls = (window.exportCalls ?? 0) + 1
            if (window.failExport) throw '文件已存在'
            window.exported = args.groups.map(({ name, accounts }) => ({
              name,
              logins: accounts.map((row) => {
                if (Object.keys(row).sort().join() !== 'id,revision') throw '意外导出字段'
                return items.find((a) => a.id === row.id && a.revision === row.revision).login
              }),
            }))
            window.emptyPassword = args.password === ''
            return !window.cancelExport
          }
          case 'save_filter': {
            if (window.failFilter) throw '保存失败'
            const filter = JSON.parse(JSON.stringify(args.filter))
            filter.id ||= crypto.randomUUID()
            filter.revision++
            saved = [...saved.filter((f) => f.id !== filter.id), filter]
            return structuredClone(filter)
          }
          case 'delete_filter':
            saved = saved.filter((item) => item.id !== args.id)
            return
          case 'save': {
            const now = new Date().toISOString()
            const old = items.find((i) => i.id === a.id)
            const { statusChange, loginStatus, distributionStatus, ...fields } = a
            const statuses = structuredClone(old?.statuses ?? [])
            if (statusChange) {
              const { index, value, target } = statusChange
              if (target) fields[target] = value
              else if (index === null) statuses.push(value)
              else if (value === null) statuses.splice(index, 1)
              else statuses[index] = value
            }
            window.sentFields = Object.keys(a)
            const updated = {
              ...old,
              ...fields,
              statuses,
              id: a.id || crypto.randomUUID(),
              created: a.created || now,
              updated: now,
              revision: a.revision + 1,
            }
            items = [updated, ...items.filter((i) => i.id !== a.id)]
            return updated.id
          }
          case 'remove':
            if (args.linked !== items.filter((i) => i.parent === args.id).length)
              throw new Error('Unexpected link count')
            items = items
              .filter((i) => i.id !== args.id)
              .map((i) => (i.parent === args.id ? { ...i, parent: '' } : i))
            return
          case 'detail': {
            const item = items.find((i) => i.id === args.id)
            return {
              ...summary().find((i) => i.id === args.id),
              hasPassword: !!item.password,
              hasNotes: !!item.notes?.trim(),
            }
          }
          case 'read_field':
          case 'copy_field': {
            const { id, revision, field } = args
            const item = items.find((i) => i.id === id)
            if (!item || item.revision !== revision) throw '账号已更改'
            window.fieldCalls.push([cmd, field])
            const value =
              field === 'loginStatusNote'
                ? item.loginStatus.note
                : field === 'distributionStatusNote'
                  ? item.distributionStatus.note
                  : typeof field === 'string'
                    ? item[field]
                    : 'code' in field
                      ? item.codes
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean)[field.code]
                      : item.statuses[field.statusNote].note
            if (cmd === 'read_field') return value
            window.copyCount++
            window.copied = value
            return
          }
          case 'copy_text':
            window.copyCount++
            window.copied = args.text
            return
          case 'otp':
            if (window.delayOtp) {
              await new Promise((resolve) => {
                window.finishOtp = resolve
              })
              return ['87654321', Math.floor(Date.now() / 1000) + 30, 30]
            }
            return ['123456', Math.floor(Date.now() / 1000) + 30, 30]
          case 'lock':
            return
          default:
            throw new Error('Unknown command ' + cmd)
        }
      },
    }
  })
  const el = (s) => page.locator(s)
  const copyCount = () => page.evaluate(() => window.copyCount)
  const checkCopy = async (target, value, options) => {
    const before = await copyCount()
    await target.click(options)
    assert.equal(await copyCount(), before + 1)
    assert.equal(await page.evaluate(() => window.copied), value)
  }
  const positions = (...selectors) =>
    page.evaluate(
      (selectors) =>
        selectors.map((selector) => {
          const node = document.querySelector(selector)
          if (!node) return null
          const { x, y, width, height } = node.getBoundingClientRect()
          return [x, y, width, height]
        }),
      selectors,
    )
  const click = (text) => page.getByText(text, { exact: true }).first().click()
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: resolve(tmpdir(), 'keyfolio-' + name + '.png') })
  }
  const checkPresets = async (count, name) => {
    const icons = el('.icon-choice img')
    assert.equal(await icons.count(), count)
    const urls = await icons.evaluateAll(async (images) => {
      await Promise.all(images.map((image) => image.decode()))
      return images.map((image) => image.src)
    })
    assert.equal(new Set(urls).size, count)
    assert.ok(
      urls.every((url) => url.startsWith('https://keyfolio.test/') || url.startsWith('data:image/')),
    )
    await shot(name)
  }
  const enter = async () => {
    await page.getByPlaceholder('主密码', { exact: true }).fill('demo-pass')
    await page.getByPlaceholder('确认主密码').fill('demo-pass')
    await click('创建账号库')
  }
  await page.goto('https://keyfolio.test')
  await el('input[placeholder="确认主密码"]').waitFor()
  await shot('gate')
  const combo = (name) => page.getByRole('combobox', { name, exact: true })
  const option = (name) => page.getByRole('option', { name, exact: true })
  const groups = el('.condition-group')
  const rules = el('.rule')
  const choose = async (row, label, value) => {
    await row.getByRole('combobox', { name: label, exact: true }).click()
    await option(value).click()
  }
  const selectField = (name) => choose(rules.last(), '筛选字段', name)
  const dateInput = (label) => page.getByRole('textbox', { name: label, exact: true })
  const calendarDay = (label) => page.getByRole('button', { name: label, exact: true })
  await combo('主题').click()
  await option('深色').click()
  await el('html[data-theme=dark]').waitFor({ state: 'attached' })
  await combo('主题').click()
  await option('跟随系统').click()
  await enter()
  assert.equal(await combo('排序').innerText(), '名称排序')
  await combo('排序').click()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  assert.equal(await combo('排序').innerText(), '最近添加')
  await click('添加账号')
  await el('.pick-icon').click()
  await checkPresets(4, 'email-presets')
  await page.getByTitle('Gmail', { exact: true }).click()
  assert.equal(await combo('服务类型').inputValue(), 'Gmail')
  await page.getByPlaceholder('name@example.com').fill('alicia@example.com')
  await click('生成密码')
  assert.ok(
    await el('.generator').evaluate(
      (panel) =>
        panel.getBoundingClientRect().bottom <=
        document.querySelector('dialog footer').getBoundingClientRect().top,
    ),
  )
  const slider = page.getByRole('slider', { name: '密码长度' })
  const lengthInput = page.getByRole('spinbutton', { name: '输入密码长度' })
  const generated = el('.generator code')
  const generatorPositions = () =>
    positions(
      'dialog',
      '.generator',
      '.generator code',
      '.generator input[type=range]',
      '.generator .choices',
    )
  const inline = await generatorPositions()
  for (const length of ['8', '128', '7', '64']) {
    await lengthInput.fill(length)
    assert.deepEqual(await generatorPositions(), inline)
  }
  await lengthInput.fill('32')
  assert.equal(await slider.inputValue(), '32')
  await slider.press('ArrowRight')
  assert.equal(await lengthInput.inputValue(), '33')
  assert.equal((await generated.innerText()).length, 33)
  await page.getByRole('checkbox', { name: '符号' }).press('Space')
  assert.match(await generated.innerText(), /^[A-Za-z0-9]{33}$/)
  await shot('generator-light')
  await click('使用此密码')
  assert.equal((await el('#password').inputValue()).length, 33)
  await click('双重验证与备用码')
  await page.getByLabel('TOTP 密钥', { exact: true }).fill('JBSWY3DPEHPK3PXP')
  await click('保存账号')
  await el('.otp').waitFor()
  await checkCopy(el('.detail h2'), 'Gmail')
  await checkCopy(el('.field').first().locator('small'), 'alicia@example.com')
  await checkCopy(el('.field').first(), 'alicia@example.com', { position: { x: 5, y: 5 } })
  await checkCopy(el('.otp strong'), '123456')
  await checkCopy(page.getByTitle('复制验证码'), '123456')
  await click('添加状态')
  await page.getByPlaceholder('如 待验证、临时受限').fill('待验证')
  await dateInput('更改日期').fill('2024-01-01')
  await dateInput('到期日期').fill('2024-01-15')
  await dateInput('到期日期').click()
  await shot('calendar')
  assert.ok(await page.getByTitle('上个月').isDisabled())
  await el('.month-title').click()
  await page.getByTitle('下一年').click()
  await page.getByTitle('上一年').click()
  await el('.month-grid button').first().click()
  await page.getByTitle('下个月').click()
  await calendarDay('2024-02-01').click()
  assert.equal(await dateInput('到期日期').inputValue(), '2024-02-01')
  await click('保存状态')
  await el('.status').waitFor()
  for (const service of ['Facebook', 'Instagram', 'X']) {
    await click('添加平台')
    if (service === 'Facebook') {
      await combo('关联邮箱').click()
      await option('不关联').click()
      await combo('关联邮箱').click()
      await option('Gmail · alicia@example.com').click()
    }
    await page.getByPlaceholder('如 Instagram').fill(service)
    if (service === 'Instagram')
      await page
        .getByPlaceholder('用户名或邮箱地址')
        .fill('alexandra-long-login-that-would-overflow@example.com')
    await click('保存账号')
    await el('.relation').first().click()
    await el('.otp').waitFor()
  }
  await el('.toast').waitFor({ state: 'hidden' })
  await shot('main')
  await page.emulateMedia({ colorScheme: 'dark' })
  await el('html[data-theme=dark]').waitFor({ state: 'attached' })
  await page.setViewportSize({ width: 860, height: 600 })
  await page.waitForFunction(() => document.documentElement.clientWidth === 860)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  await shot('dark')
  await click('添加平台')
  await el('.pick-icon').click()
  await checkPresets(10, 'platform-presets')
  await page.getByTitle('Microsoft', { exact: true }).click()
  assert.equal(await el('.pick-icon img.microsoft-logo').count(), 1)
  await click('取消')
  await click('放弃修改')
  await click('密码生成器')
  await click('排除易混淆字符')
  assert.equal(await page.getByRole('checkbox', { name: '排除易混淆字符' }).isChecked(), false)
  await lengthInput.fill('')
  assert.equal(await slider.inputValue(), '8')
  const standalone = await generatorPositions()
  const bounds = await slider.boundingBox()
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(bounds.x + 9, y)
  await page.mouse.down()
  for (const fraction of [0.25, 0.5, 0.75, 1, 0.5]) {
    await page.mouse.move(bounds.x + bounds.width * fraction, y, { steps: 4 })
    assert.deepEqual(await generatorPositions(), standalone)
  }
  await page.mouse.up()
  assert.equal(await lengthInput.inputValue(), '68')
  assert.equal((await generated.innerText()).length, 68)
  await shot('generator-dark')
  await slider.press('End')
  assert.equal(await lengthInput.inputValue(), '128')
  assert.deepEqual(await generatorPositions(), standalone)
  assert.ok(
    await generated.evaluate((node) => {
      node.scrollTop = node.scrollHeight
      return node.scrollTop > 0 && node.scrollWidth === node.clientWidth
    }),
  )
  await checkCopy(generated, await generated.textContent())
  await el('.generator [title="复制密码"]').click()
  assert.equal(await page.evaluate(() => window.copied), await generated.textContent())
  assert.equal((await generated.textContent()).length, 128)
  await page.getByTitle('重新生成').click()
  assert.equal(await generated.evaluate((node) => node.scrollTop), 0)
  assert.deepEqual(await generatorPositions(), standalone)
  await slider.press('Home')
  assert.equal(await lengthInput.inputValue(), '8')
  assert.deepEqual(await generatorPositions(), standalone)
  await page.getByTitle('关闭', { exact: true }).click()
  await click('编辑')
  await shot('edit')
  await el('.pick-icon').click()
  await el('input[type=file]').setInputFiles('src-tauri/icons/128x128.png')
  await el('.pick-icon img[src^="data:image/png"]').waitFor()
  await click('保存账号')
  await el('.detail header img[src^="data:image/png"]').waitFor()
  await page.getByTitle('复制名称').click()
  assert.equal(await page.evaluate(() => window.copied), 'Gmail')
  const noteIndicator = el('.status summary').getByRole('img', { name: '有备注' })
  assert.equal(await noteIndicator.count(), 0)
  await el('.status summary').click()
  await click('编辑状态')
  await el('dialog textarea').fill('已联系支持')
  await dateInput('到期日期').click()
  await page.keyboard.press('Escape')
  assert.equal(await el('dialog').count(), 1)
  await page.keyboard.press('Escape')
  await click('继续编辑')
  assert.equal(await el('dialog textarea').inputValue(), '已联系支持')
  await page.evaluate(() => {
    window.fieldCalls = []
  })
  await click('保存状态')
  await el('dialog').waitFor({ state: 'detached' })
  await noteIndicator.waitFor()
  const moreInfo = el('.detail summary').filter({ hasText: '更多信息' })
  const accountNote = moreInfo.getByRole('img', { name: '有备注' })
  assert.ok(await moreInfo.isVisible())
  assert.equal(await accountNote.count(), 0)
  assert.equal(await el('.status[open]').count(), 0)
  assert.equal(await page.getByText('已联系支持').count(), 0)
  assert.deepEqual(await page.evaluate(() => window.fieldCalls), [])
  await noteIndicator.click()
  await page.getByText('已联系支持').waitFor()
  assert.deepEqual(await page.evaluate(() => window.fieldCalls), [['read_field', { statusNote: 0 }]])
  const dates = el('.detail > .dates')
  const statusDates = el('.status .field + .dates')
  assert.match(await dates.innerText(), /添加日期.*\d{2}:\d{2}\s*更新日期.*\d{2}:\d{2}/)
  assert.match(await statusDates.innerText(), /更改日期\s*2024-01-01\s*到期日期\s*2024-02-01/)
  for (const row of [dates, statusDates]) {
    assert.equal(await row.locator('summary, button').count(), 0)
    assert.ok(await row.evaluate((node) => node.scrollWidth <= node.clientWidth))
    const [first, second] = await row
      .locator('time')
      .evaluateAll((times) => times.map((time) => time.getBoundingClientRect().top))
    assert.equal(first, second)
  }
  await checkCopy(el('.status .field p'), '已联系支持')
  await page.getByTitle('复制状态备注').click()
  assert.equal(await page.evaluate(() => window.copied), '已联系支持')
  await click('编辑状态')
  await dateInput('到期日期').click()
  await click('清空')
  await click('保存状态')
  await el('dialog').waitFor({ state: 'detached' })
  await el('.status summary').click()
  assert.match(await statusDates.innerText(), /^更改日期\s*2024-01-01$/)
  await click('编辑状态')
  await el('dialog textarea').fill('')
  await click('保存状态')
  await el('.status:not([open]) summary').waitFor()
  assert.equal(await noteIndicator.count(), 0)
  await el('.relation').first().click()
  await click('添加状态')
  await combo('状态名称').click()
  await option('待验证').click()
  assert.equal(await combo('状态名称').inputValue(), '待验证')
  await click('取消')
  await click('放弃修改')
  await page.getByTitle('删除账号').click()
  await click('确认删除')
  await el('dialog').waitFor({ state: 'detached' })
  assert.equal(await el('.account').count(), 3)
  await page.getByTitle('筛选账号').click()
  assert.ok(await page.getByText('应用筛选', { exact: true }).isDisabled())
  await selectField('自定义状态')
  await combo('自定义状态').click()
  await shot('options')
  await option('待验证').click()
  await click('添加条件')
  await selectField('添加日期')
  await rules.last().getByRole('combobox', { name: '筛选字段' }).click()
  await page.keyboard.press('Escape')
  await el('.popup').waitFor({ state: 'detached' })
  await dateInput('添加日期从').click()
  await dateInput('添加日期从').fill('2023-02-29')
  assert.equal(await dateInput('添加日期从').evaluate((input) => input.validity.valid), false)
  await dateInput('添加日期从').fill('2024-02-28')
  await dateInput('添加日期从').press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  assert.equal(await dateInput('添加日期从').inputValue(), '2024-02-29')
  await dateInput('添加日期至').fill('2024-03-01')
  await dateInput('添加日期至').click()
  await shot('small-calendar')
  assert.ok(await calendarDay('2024-02-28').isDisabled())
  await calendarDay('2024-02-29').click()
  await dateInput('添加日期至').click()
  await click('清空')
  await dateInput('添加日期从').click()
  await click('清空')
  assert.ok(await page.getByText('应用筛选', { exact: true }).isDisabled())
  await rules.last().getByTitle('删除条件').click()
  await click('应用筛选')
  assert.equal(await el('.account').count(), 1)
  await click('清除筛选')
  // Linked platforms are still visible to the filter when only the email matches the search.
  const preview = el('dialog footer [role=status]')
  const linkedPlatform = await el('.relation span.truncate').first().innerText()
  const searchBox = page.getByRole('textbox', { name: '搜索', exact: true })
  await searchBox.fill('Gmail')
  await page.getByTitle('筛选账号').click()
  await combo('筛选字段').click()
  assert.equal(await option('关联邮箱').count(), 0)
  await option('关联平台').click()
  await choose(rules.last(), '关联平台', linkedPlatform)
  assert.equal(await preview.innerText(), '匹配 1 个账号')
  await click('应用筛选')
  assert.deepEqual(await el('.account strong').allTextContents(), ['Gmail'])
  await searchBox.fill('')
  await page.getByTitle('筛选账号').click()
  await choose(rules.last(), '判断方式', '不包含')
  assert.equal(await preview.innerText(), '匹配 0 个账号')
  await click('取消')
  await click('清除筛选')
  // Mixed groups, negative membership, exact vs keyword, and an isolated draft.
  await page.getByTitle('筛选账号').click()
  await choose(rules.last(), '账号类型', 'Gmail')
  await click('添加条件')
  await choose(rules.last(), '账号类型', 'Outlook')
  await groups.first().getByText('任一满足').click()
  await click('添加条件组')
  await selectField('自定义状态')
  await choose(rules.last(), '判断方式', '含关键词')
  await page.getByPlaceholder('输入关键词').fill('验证')
  assert.equal(await preview.innerText(), '匹配 1 个账号')
  await shot('grouped-filter')
  const nameInput = page.getByLabel('方案名称')
  const savedFilters = el('.saved-filters button')
  await click('保存方案')
  await nameInput.fill('  待验证的邮箱  ')
  await page.evaluate(() => (window.failFilter = true))
  await click('保存')
  await page.getByText('保存失败', { exact: true }).waitFor()
  assert.equal(await savedFilters.count(), 0)
  await page.evaluate(() => (window.failFilter = false))
  await click('保存')
  await el('dialog.small').waitFor({ state: 'detached' })
  assert.equal(await combo('筛选方案').innerText(), '待验证的邮箱')
  assert.equal(await el('.filter span').count(), 0)
  await shot('filter-saved')
  await page.emulateMedia({ colorScheme: 'light' })
  await el('html[data-theme=light]').waitFor({ state: 'attached' })
  await shot('grouped-light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await el('html[data-theme=dark]').waitFor({ state: 'attached' })
  assert.ok(
    await el('dialog footer .add-group').evaluate(
      (b) => b.getBoundingClientRect().bottom <= innerHeight,
    ),
  )
  assert.ok(await el('.filter-fields').evaluate((node) => node.scrollWidth <= node.clientWidth))
  await choose(rules.last(), '判断方式', '不含关键词')
  assert.equal(await preview.innerText(), '匹配 0 个账号')
  await el('.group-mode').getByText('任一满足').click()
  assert.equal(await preview.innerText(), '匹配 3 个账号')
  await choose(rules.last(), '判断方式', '不包含')
  assert.ok(await page.getByText('应用筛选', { exact: true }).isDisabled())
  await choose(rules.last(), '自定义状态', '待验证')
  await click('应用筛选')
  assert.equal(await el('.account').count(), 3)
  assert.equal(await el('.filter span').innerText(), '3')
  await page.getByTitle('筛选账号').click()
  await groups.first().getByTitle('删除条件组').click()
  assert.equal(await preview.innerText(), '匹配 2 个账号')
  await click('取消')
  await page.getByTitle('筛选账号').click()
  assert.equal(await groups.count(), 2)
  await click('重置')
  await click('应用筛选')
  assert.equal(await el('.filter span').count(), 0)
  await page.getByTitle('删除账号').click()
  await page.getByText(/将解除与 2 个平台账号/).waitFor()
  await click('取消')
  assert.equal(await el('.account').count(), 3)
  await page.getByTitle('删除账号').click()
  await click('确认删除')
  await el('dialog').waitFor({ state: 'detached' })
  assert.equal(await el('.account').count(), 2)
  for (let i = 0; i < 9; i++) {
    await click('添加账号')
    await page.getByPlaceholder('如 Gmail').fill('Gmail')
    await page.getByPlaceholder('name@example.com').fill('mail' + i + '@example.com')
    await click('保存账号')
    await el('dialog').waitFor({ state: 'detached' })
    if (i === 0) {
      await click('添加状态')
      await combo('状态名称').fill('待处理')
      await click('保存状态')
    }
  }

  // Rebuilding the list must preserve the viewport even if the edited row moves to the top.
  const listTop = () => el('.directory .list').evaluate((list) => list.scrollTop)
  for (const order of ['最近更新', '最近添加']) {
    await combo('排序').click()
    await option(order).click()
    await el('.account').filter({ hasText: 'mail0@example.com' }).click()
    const before = await listTop()
    assert.ok(before > 0)
    await el('.status summary').click()
    await click('编辑状态')
    await el('dialog textarea').fill(order)
    const retry = order === '最近添加'
    if (retry) await page.evaluate(() => (window.failList = true))
    await click('保存状态')
    if (retry) {
      await page.getByText('已保存修改，列表刷新失败').waitFor()
      await page.evaluate(() => (window.failList = false))
      await click('重新加载')
    }
    await el('.status summary').waitFor()
    assert.equal(await listTop(), before)
    assert.equal(await el('.account.selected small').innerText(), 'mail0@example.com')
    if (order === '最近更新')
      assert.equal(await el('.account small').first().innerText(), 'mail0@example.com')
  }
  await page.getByTitle('筛选账号').click()
  await selectField('关联平台')
  await combo('关联平台').click()
  const choices = el('.option-list')
  assert.ok(await choices.evaluate((node) => node.scrollHeight > node.clientHeight))
  await shot('long-options')
  await combo('搜索关联平台').fill('faceb')
  await page.keyboard.press('Enter')
  assert.match(await combo('关联平台').innerText(), /Facebook/)
  await choose(rules.last(), '判断方式', '不包含')
  await choose(rules.last(), '关联平台', '任意平台')
  assert.equal(await preview.innerText(), '匹配 9 个账号')
  await page.getByTitle('关闭', { exact: true }).click()
  await click('编辑')
  await combo('服务类型').fill('内部邮箱')
  await page.getByPlaceholder('如 Gmail').fill('Outlook 备用')
  await click('保存账号')
  await page.getByTitle('筛选账号').click()
  await choose(rules.last(), '账号类型', '内部邮箱')
  await click('应用筛选')
  assert.deepEqual(await el('.account strong').allTextContents(), ['Outlook 备用'])
  await click('编辑')
  assert.equal(await combo('服务类型').inputValue(), '内部邮箱')
  await click('取消')
  await click('清除筛选')
  await click('锁定账号库')
  await el('.gate').waitFor()
  assert.equal(await el('.detail').count(), 0)

  // Unlock, then apply the saved conditions within the current search, section and sort.
  assert.equal(await savedFilters.count(), 0)
  await page.getByPlaceholder('主密码', { exact: true }).fill('demo-pass')
  await click('解锁')
  await el('nav button').nth(1).click()
  await searchBox.fill('mail1')
  assert.equal(await combo('排序').innerText(), '名称排序')
  await combo('排序').click()
  await option('最近更新').click()
  await savedFilters.getByText('待验证的邮箱').click()
  const exportButton = page.getByTitle('导出当前列表为 KDBX')
  assert.ok(await exportButton.isDisabled())
  assert.equal(await el('.account').count(), 0)
  assert.equal(await el('.directory h1').innerText(), '邮箱账号')
  assert.equal(await searchBox.inputValue(), 'mail1')
  assert.equal(await combo('排序').innerText(), '最近更新')
  await page.getByTitle('筛选账号').click()
  assert.equal(await groups.count(), 2)
  assert.equal(await rules.count(), 3)
  assert.equal(await page.getByPlaceholder('输入关键词').inputValue(), '验证')
  assert.equal(await preview.innerText(), '匹配 0 个账号')
  await groups.last().getByTitle('删除条件组').click()
  assert.equal(await preview.innerText(), '匹配 1 个账号')
  await click('另存为')
  await nameInput.fill('待验证的邮箱')
  await page.getByText('已有同名筛选方案').waitFor()
  assert.ok(await el('dialog.small .primary').isDisabled())
  await nameInput.fill('常用邮箱')
  await click('保存')
  await click('应用筛选')
  assert.equal(await savedFilters.count(), 2)
  assert.deepEqual(await el('.account small').allTextContents(), ['mail1@example.com'])
  assert.ok(
    await el('.saved-filters .scroll').evaluate((node) => node.scrollHeight <= node.clientHeight),
  )
  await shot('saved-sidebar')
  // Export respects search, section and saved conditions, without exposing credentials to the view.
  const readsBefore = await page.evaluate(() => window.fieldCalls.length)
  await exportButton.click()
  const saveFile = page.getByRole('button', { name: '选择保存位置' })
  await saveFile.click()
  await click('返回设置密码')
  assert.equal(await page.evaluate(() => window.exportCalls), undefined)
  await el('#export-password').fill('export-test')
  await page.getByPlaceholder('再次输入数据库密码').fill('different')
  assert.ok(await saveFile.isDisabled())
  await page.getByPlaceholder('再次输入数据库密码').fill('export-test')
  await page.evaluate(() => (window.cancelExport = true))
  await saveFile.click()
  assert.ok(await saveFile.isEnabled())
  await page.evaluate(() => {
    window.cancelExport = false
    window.failExport = true
  })
  await saveFile.click()
  await el('dialog .error').waitFor()
  await page.evaluate(() => (window.failExport = false))
  await saveFile.click()
  await el('dialog').waitFor({ state: 'detached' })
  assert.deepEqual(await page.evaluate(() => window.exported), [
    { name: 'Gmail', logins: ['mail1@example.com'] },
  ])
  assert.equal(await page.evaluate(() => window.emptyPassword), false)
  assert.equal(await page.evaluate(() => window.noteTemplate), '{{备用码}}')
  await searchBox.fill('')
  const expected = await el('.account small').allTextContents()
  assert.equal(expected.length, 8)
  assert.ok(await el('.directory .list').evaluate((list) => list.scrollHeight > list.clientHeight))
  await exportButton.click()
  assert.equal(await el('#export-password').inputValue(), '')
  await el('.export-summary summary').click()
  await shot('export')
  await click('编辑模板')
  const templateText = page.getByLabel('备注模板内容')
  const editor = page.getByRole('dialog', { name: '编辑备注模板' })
  const templateName = page.getByLabel('模板名称')
  assert.equal(await templateText.inputValue(), '{{备用码}}')
  await templateText.fill('账号：X\n电话：{{辅助电话}}\n备用码：\n{{备用码}}')
  await templateText.evaluate((input) => input.setSelectionRange(3, 4))
  await editor.getByRole('button', { name: '账号名', exact: true }).click()
  const handover = '账号：{{账号名}}\n电话：{{辅助电话}}\n备用码：\n{{备用码}}'
  assert.equal(await templateText.inputValue(), handover)
  assert.match(await editor.locator('pre').innerText(), /alex@example.com/)
  assert.equal(await templateText.evaluate((input) => input.selectionStart), 10)
  await shot('note-editor')
  await click('保存模板')
  await templateName.fill('工作交接')
  await click('保存并使用')
  assert.equal(await combo('备注模板').innerText(), '工作交接')
  await click('编辑模板')
  await templateText.fill('{{拼写错误}}')
  assert.ok(await editor.getByText('本次使用').isDisabled())
  await templateText.fill('密钥：{{TOTP密钥}}')
  await editor.getByText('另存为').click()
  await templateName.fill('工作交接')
  assert.ok(await page.getByText('保存并使用').isDisabled())
  await templateName.fill('第二份')
  await click('保存并使用')
  await el('.sensitive').waitFor()
  await click('编辑模板')
  await templateText.fill('更新：{{备注}}')
  await click('更新模板')
  await templateName.fill('新名称')
  await click('确认更新')
  assert.equal(await combo('备注模板').innerText(), '新名称')
  await click('编辑模板')
  assert.equal(await templateText.inputValue(), '更新：{{备注}}')
  await page.getByTitle('删除备注模板').click()
  await click('确认删除')
  await combo('备注模板').click()
  assert.equal(await option('新名称').count(), 0)
  await option('工作交接').click()
  await click('编辑模板')
  await templateText.fill('本次使用 {{备注}}')
  await editor.getByText('本次使用', { exact: true }).click()
  assert.equal(await combo('备注模板').innerText(), '本次自定义')
  await combo('备注模板').click()
  await option('工作交接').click()
  await saveFile.click()
  await click('使用空密码导出')
  await el('dialog').waitFor({ state: 'detached' })
  assert.deepEqual(await page.evaluate(() => window.exported), [{ name: 'Gmail', logins: expected }])
  assert.equal(await page.evaluate(() => window.emptyPassword), true)
  assert.equal(await page.evaluate(() => window.noteTemplate), handover)
  assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage).includes('工作交接'))))
  assert.equal(await page.evaluate(() => window.fieldCalls.length), readsBefore)
  await searchBox.fill('mail1')
  await page.getByTitle('筛选账号').click()
  await combo('筛选方案').click()
  await option('待验证的邮箱').click()
  assert.equal(await groups.count(), 2)
  await groups.last().getByTitle('删除条件组').click()
  assert.match(await combo('筛选方案').innerText(), /已修改/)
  await combo('筛选方案').click()
  await option('待验证的邮箱').click()
  assert.equal(await groups.count(), 2)
  await groups.last().getByTitle('删除条件组').click()
  await click('更新方案')
  await nameInput.fill('工作邮箱')
  await click('确认更新')
  await click('取消')
  await savedFilters.getByText('工作邮箱').click()
  assert.equal(await el('.account').count(), 1)
  await page.getByTitle('筛选账号').click()
  await page.getByTitle('删除筛选方案').click()
  await el('dialog.small').getByText('取消').click()
  assert.equal(await savedFilters.count(), 2)
  await page.getByTitle('删除筛选方案').click()
  await click('确认删除')
  await click('取消')
  assert.equal(await savedFilters.count(), 1)
  assert.equal(await el('.filter span').innerText(), '2')
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('常用邮箱')), false)
  await click('锁定账号库')
  await el('.gate').waitFor()
  await page.evaluate(() => (window.damaged = 1))
  await page.getByPlaceholder('主密码', { exact: true }).fill('demo-pass')
  await click('解锁')
  await savedFilters.getByText('常用邮箱').click()
  await exportButton.click()
  await combo('备注模板').click()
  await option('工作交接').click()
  await click('编辑模板')
  assert.equal(await templateText.inputValue(), handover)
  assert.equal(await editor.getByText('更新模板').count(), 0)
  await editor.getByText('取消').click()
  await click('取消')
  await page.getByTitle('筛选账号').click()
  assert.equal(await page.getByTitle('删除筛选方案').count(), 0)
  assert.equal(await page.getByText('更新方案').count(), 0)
  assert.equal(await page.getByText('另存为').count(), 0)
  await click('取消')
  await click('锁定账号库')
  await el('.gate').waitFor()

  // Keep the original action target when the future-status filter changes at midnight.
  const setDay = async (day) => {
    await page.clock.setFixedTime(new Date(2030, 0, day, 12))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  await page.evaluate(() => localStorage.removeItem('lastPath'))
  await page.reload()
  await setDay(1)
  await enter()
  for (const [name, expires] of [
    ['A', '2030-01-02'],
    ['B', '2030-01-03'],
  ]) {
    await click('添加账号')
    await page.getByPlaceholder('如 Gmail').fill(name)
    await page.getByPlaceholder('name@example.com').fill(name + '@example.com')
    await click('保存账号')
    await click('添加状态')
    await combo('状态名称').fill('状态' + name)
    await dateInput('到期日期').fill(expires)
    await click('保存状态')
  }
  await el('.account').filter({ hasText: 'A@example.com' }).click()
  await click('添加平台')
  await page.getByPlaceholder('如 Instagram').fill('Child')
  await click('保存账号')
  await el('.relation').click()
  await page.getByTitle('筛选账号').click()
  await selectField('自定义状态')
  await choose(rules.last(), '自定义状态', '任意状态')
  await combo('状态期限').click()
  await option('未到期').click()
  await click('应用筛选')
  assert.equal(await el('.account').count(), 2)

  await page.getByTitle('删除账号').click()
  assert.equal(await el('dialog strong').innerText(), 'A@example.com')
  await setDay(2)
  await el('.detail h2').filter({ hasText: /^B$/ }).waitFor()
  assert.equal(await el('dialog strong').innerText(), 'A@example.com')
  assert.match(await el('dialog').innerText(), /将解除与 1 个平台账号/)
  await click('确认删除')
  await el('dialog').waitFor({ state: 'detached' })
  assert.deepEqual(await el('.account strong').allTextContents(), ['B'])

  await el('.status summary').click()
  await click('编辑状态')
  await el('dialog textarea').fill('跨天后保留草稿')
  await setDay(3)
  await el('.directory .empty').waitFor()
  assert.equal(await el('dialog textarea').inputValue(), '跨天后保留草稿')
  await click('保存状态')
  await el('dialog').waitFor({ state: 'detached' })
  await el('nav button').first().click()
  assert.deepEqual((await el('.account strong').allTextContents()).sort(), ['B', 'Child'])
  await el('.account').filter({ hasText: 'B@example.com' }).click()
  await el('.status summary').click()
  await page.getByText('跨天后保留草稿', { exact: true }).waitFor()
  // Reopen the same fixture with unreadable rows alongside the two readable accounts.
  const unlockDamaged = async (count) => {
    await page.evaluate((n) => {
      window.damaged = n
    }, count)
    await page.getByPlaceholder('主密码', { exact: true }).fill('demo-pass')
    await click('解锁')
    await el('.recovery-notice').waitFor()
    assert.match(await el('.recovery-notice').innerText(), new RegExp(count + ' 条记录无法读取'))
    assert.equal(await page.getByText('添加账号', { exact: true }).count(), 0)
    await page.keyboard.press('Control+n')
    assert.equal(await el('dialog').count(), 0)
  }
  await click('锁定账号库')
  await unlockDamaged(1)
  await el('.account').filter({ hasText: 'B@example.com' }).click()
  await el('.status summary').click()
  for (const label of ['编辑', '添加状态', '编辑状态', '添加平台']) {
    assert.equal(await page.getByText(label, { exact: true }).count(), 0)
  }
  assert.equal(await page.getByTitle('删除账号').count(), 0)
  await page.getByTitle('复制邮箱地址').click()
  assert.equal(await page.evaluate(() => window.copied), 'B@example.com')
  await click('设置')
  assert.equal(await page.getByText('另存并切换').count(), 0)
  await el('dialog').getByText('恢复到新库').click()
  assert.match(await el('dialog').innerText(), /2 个可读账号/)
  await page.evaluate(() => {
    window.failRecovery = true
  })
  await click('选择新位置')
  await el('dialog .error').waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('lastPath')), '/test/Keyfolio.sqlite3')
  await click('取消')
  await page.evaluate(() => {
    window.failRecovery = false
  })
  await el('.recovery-notice button').click()
  await click('选择新位置')
  await el('dialog').waitFor({ state: 'detached' })
  assert.equal(await el('.recovery-notice').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('lastPath')), '/test/recovered.sqlite3')
  await click('编辑')
  await click('取消')

  // No readable rows must never be presented as a newly created empty vault.
  await click('锁定账号库')
  await page.reload()
  await unlockDamaged(2)
  await page.getByText('没有可恢复的账号').waitFor()
  assert.equal(await page.getByText('添加第一个账号').count(), 0)
  assert.equal(await page.getByText('恢复到新库').count(), 0)
  await click('锁定账号库')
  await el('.gate').waitFor()
  // A committed write must invalidate the old screen before the next list arrives.
  await page.evaluate(() => localStorage.removeItem('lastPath'))
  await page.reload()
  await enter()
  await click('添加账号')
  await page.getByPlaceholder('如 Gmail').fill('旧名称')
  await page.getByPlaceholder('name@example.com').fill('test@example.com')
  await el('#password').fill('old-fixture')
  await click('保存账号')
  await page.getByTitle('显示密码', { exact: true }).click()
  await page.getByText('old-fixture', { exact: true }).waitFor()
  await page.evaluate(() => {
    const ipc = window.__TAURI_INTERNALS__
    const invoke = ipc.invoke
    window.writes = []
    window.failList = true
    window.failWrite = true
    window.delayList = true
    ipc.invoke = async (cmd, args) => {
      if (cmd === 'save' && window.failWrite) throw '写入失败'
      if (cmd === 'save' || cmd === 'remove') window.writes.push(cmd)
      if (cmd === 'list') {
        if (window.delayList) {
          window.delayList = false
          await new Promise((resolve) => {
            window.releaseList = resolve
          })
        }
      }
      return invoke(cmd, args)
    }
  })
  const checkInvalidated = async () => {
    assert.equal(await el('.detail').count(), 0)
    assert.equal(await page.getByTitle('复制密码', { exact: true }).count(), 0)
    assert.equal(await el('.account').count(), 0)
    assert.equal(await page.getByText('添加第一个账号').count(), 0)
  }
  await click('编辑')
  await page.getByPlaceholder('如 Gmail').fill('新名称')
  await el('#password').fill('new-fixture')
  await click('保存账号')
  await el('dialog .error').filter({ hasText: '写入失败' }).waitFor()
  await click('取消')
  await click('继续编辑')
  assert.equal(await el('#password').inputValue(), 'new-fixture')
  assert.equal(await page.evaluate(() => window.releaseList === undefined), true)
  await page.evaluate(() => {
    window.failWrite = false
  })
  await click('保存账号')
  await page.waitForFunction(() => !!window.releaseList)
  await checkInvalidated()
  await page.evaluate(() => window.releaseList())
  await page.getByText('已保存修改，列表刷新失败').waitFor()
  await page.getByText('列表读取失败', { exact: true }).waitFor()
  await checkInvalidated()
  await page.keyboard.press('Control+n')
  assert.equal(await el('dialog').count(), 0)
  await click('重新加载')
  await page.getByText('列表读取失败', { exact: true }).waitFor()
  await checkInvalidated()
  await page.evaluate(() => {
    window.failList = false
  })
  await click('重新加载')
  await el('.detail h2').filter({ hasText: '新名称' }).waitFor()
  await page.getByTitle('复制密码', { exact: true }).click()
  assert.equal(await page.evaluate(() => window.copied), 'new-fixture')

  await page.evaluate(() => {
    window.failList = true
  })
  await page.getByTitle('删除账号').click()
  await click('确认删除')
  await page.getByText('账号已删除，列表刷新失败').waitFor()
  await page.getByText('列表读取失败', { exact: true }).waitFor()
  await checkInvalidated()
  assert.ok(await el('.lock').isEnabled())
  await page.evaluate(() => {
    window.failList = false
  })
  await click('重新加载')
  await page.getByText('添加第一个账号').waitFor()
  assert.equal(await el('.account').count(), 0)
  assert.deepEqual(await page.evaluate(() => window.writes), ['save', 'remove'])

  // Only real changes should prompt, and backing out must keep the form mounted.
  await click('添加账号')
  await page.keyboard.press('Escape')
  await el('dialog').waitFor({ state: 'detached' })
  await click('添加账号')
  await click('生成密码')
  await click('使用此密码')
  const draftPassword = await el('#password').inputValue()
  assert.ok(draftPassword)
  await page.keyboard.press('Escape')
  await click('继续编辑')
  assert.equal(await el('#password').inputValue(), draftPassword)
  await page.getByTitle('关闭', { exact: true }).click()
  await page.getByText('放弃修改', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await el('#password').inputValue(), draftPassword)
  await click('取消')
  await click('放弃修改')
  await el('dialog').waitFor({ state: 'detached' })
  assert.equal(await el('.account').count(), 0)

  // Saving a matching item should never clear the active view or lose the next row.
  for (const name of ['A', 'B', 'C']) {
    await click('添加账号')
    await page.getByPlaceholder('如 Gmail').fill(name)
    await page.getByPlaceholder('name@example.com').fill(name + '@example.com')
    await click('保存账号')
    await click('添加状态')
    await combo('状态名称').fill('待处理')
    await dateInput('到期日期').fill('2030-01-03')
    await click('保存状态')
  }
  await el('nav button').last().click()
  assert.deepEqual(await el('.account strong').allTextContents(), ['A', 'B', 'C'])
  const search = page.getByRole('textbox', { name: '搜索', exact: true })
  await search.fill('example')
  await page.getByTitle('筛选账号').click()
  await selectField('自定义状态')
  await combo('自定义状态').click()
  await option('待处理').click()
  await click('应用筛选')
  await el('.account').nth(1).click()
  const checkView = async (names) => {
    assert.equal(await el('.directory h1').innerText(), '到期提醒')
    assert.equal(await search.inputValue(), 'example')
    assert.equal(await combo('排序').innerText(), '名称排序')
    assert.equal(await el('.filter span').innerText(), '1')
    assert.deepEqual(await el('.account strong').allTextContents(), names)
  }
  await el('.status summary').click()
  await click('编辑状态')
  await el('dialog textarea').fill('不保存')
  await page.getByTitle('关闭', { exact: true }).click()
  await click('放弃修改')
  await click('编辑状态')
  assert.equal(await el('dialog textarea').inputValue(), '')
  await el('dialog textarea').fill('仍需处理')
  await click('保存状态')
  await checkView(['A', 'B', 'C'])
  assert.equal(await el('.account.selected strong').innerText(), 'B')
  const removeStatus = async () => {
    await el('.status summary').click()
    await click('编辑状态')
    await click('移除')
    await click('确认移除')
  }
  await page.evaluate(() => {
    window.failList = true
  })
  await removeStatus()
  await page.getByText('已保存修改，列表刷新失败').waitFor()
  await page.evaluate(() => {
    window.failList = false
  })
  await click('重新加载')
  await checkView(['A', 'C'])
  assert.equal(await el('.account.selected strong').innerText(), 'C')
  await el('.status summary').click()
  await click('编辑状态')
  await combo('状态名称').fill('延后处理')
  await dateInput('到期日期').fill('2030-01-04')
  await click('保存状态')
  await checkView(['A'])
  assert.equal(await el('.account.selected strong').innerText(), 'A')
  await removeStatus()
  await checkView([])
  assert.equal(await el('.detail').count(), 0)
  await page.getByTitle('筛选账号').click()
  assert.equal(await combo('自定义状态').innerText(), '待处理')
  await page.getByTitle('关闭', { exact: true }).click()
  await el('nav button').nth(1).click()
  await search.fill('A@example.com')
  await click('编辑')
  const address = page.getByPlaceholder('name@example.com')
  await address.fill('temporary@example.com')
  await address.fill('A@example.com')
  await click('取消')
  await el('dialog').waitFor({ state: 'detached' })
  await click('编辑')
  await address.fill('other@example.com')
  await click('保存账号')
  assert.equal(await el('.directory h1').innerText(), '邮箱账号')
  assert.equal(await search.inputValue(), 'A@example.com')
  assert.equal(await el('.account').count(), 0)

  // Auto-filled logins follow the selected parent until the user edits the login.
  await el('nav button').first().click()
  await el('.account').filter({ hasText: 'B@example.com' }).click()
  await click('添加平台')
  const username = page.getByPlaceholder('用户名或邮箱地址')
  const changeParent = async (label) => {
    await combo('关联邮箱').click()
    await option(label).click()
  }
  assert.equal(await username.inputValue(), 'B@example.com')
  await changeParent('C · C@example.com')
  assert.equal(await username.inputValue(), 'C@example.com')
  await changeParent('不关联')
  assert.equal(await username.inputValue(), '')
  await changeParent('B · B@example.com')
  assert.equal(await username.inputValue(), 'B@example.com')
  await username.fill('manual-login')
  await changeParent('C · C@example.com')
  assert.equal(await username.inputValue(), 'manual-login')
  await page.getByPlaceholder('如 Instagram').fill('Fixture')
  await el('#password').fill('private-pw')
  await click('双重验证与备用码')
  await page.getByLabel('TOTP 密钥', { exact: true }).fill('JBSWY3DPEHPK3PXP')
  await page.getByPlaceholder('每行一个').fill('first-code\n\n second-code ')
  await click('辅助信息与备注')
  await page.getByLabel('辅助电话', { exact: true }).fill('5551234')
  await page.getByLabel('辅助邮箱', { exact: true }).fill('recovery@example.com')
  await page.getByLabel('备注', { exact: true }).fill('private-note')

  // Generator errors affect only the generated result.
  await click('生成密码')
  for (const invalid of ['7', '129', '8.5', '']) {
    await lengthInput.fill(invalid)
    assert.ok(await page.getByText('使用此密码', { exact: true }).isDisabled())
    assert.ok(await el('form.modal-form').evaluate((form) => form.checkValidity()))
  }
  await lengthInput.fill('7')
  await page.evaluate(() => {
    window.fieldCalls = []
  })
  await click('保存账号')
  await el('.otp').waitFor()
  const detailTitle = (label) => el('.detail').getByTitle(label, { exact: true })
  const editorTitle = (label) => el('dialog').getByTitle(label, { exact: true })
  assert.deepEqual(await page.evaluate(() => window.fieldCalls), [])
  assert.ok(await accountNote.isVisible())
  assert.equal(await page.getByText('private-note', { exact: true }).count(), 0)
  await checkCopy(el('.field .masked'), 'private-pw')
  assert.deepEqual(await page.evaluate(() => window.fieldCalls), [['copy_field', 'password']])
  const beforeToggle = await copyCount()
  await detailTitle('显示密码').click()
  await el('.detail').getByText('private-pw').waitFor()
  await detailTitle('隐藏密码').click()
  assert.equal(await el('.detail').getByText('private-pw').count(), 0)
  await accountNote.click()
  await page.getByText('private-note', { exact: true }).waitFor()
  assert.equal(await copyCount(), beforeToggle)
  const note = page.getByText('private-note', { exact: true })
  const boundsNote = await note.boundingBox()
  await page.mouse.move(boundsNote.x + 2, boundsNote.y + 8)
  await page.mouse.down()
  await page.mouse.move(boundsNote.x + 45, boundsNote.y + 8, { steps: 4 })
  await page.mouse.up()
  assert.ok(await page.evaluate(() => window.getSelection().toString().length > 0))
  assert.equal(await copyCount(), beforeToggle)
  await checkCopy(note, 'private-note')
  await detailTitle('复制TOTP 密钥').click()
  assert.equal(await page.evaluate(() => window.copied), 'JBSWY3DPEHPK3PXP')
  await detailTitle('复制备用码').click()
  assert.equal(await page.evaluate(() => window.copied), 'first-code\n\n second-code ')
  assert.ok(
    await page.evaluate(
      () =>
        !window.fieldCalls.some(
          ([cmd, field]) => cmd === 'read_field' && ['totp', 'codes'].includes(field),
        ),
    ),
  )
  await detailTitle('显示TOTP 密钥').click()
  await detailTitle('显示备用码').click()
  await checkCopy(detailTitle('复制这条备用码').last(), 'second-code')
  const beforeGap = await copyCount()
  await el('.field')
    .filter({ has: el('.codes') })
    .click({ position: { x: 5, y: 5 } })
  assert.equal(await copyCount(), beforeGap)
  await click('更多信息')
  await el('.codes').waitFor({ state: 'detached' })
  assert.ok(await accountNote.isVisible())
  await click('更多信息')
  await detailTitle('显示备用码').waitFor()
  await detailTitle('显示TOTP 密钥').waitFor()
  assert.equal(await el('.detail').getByText('JBSWY3DPEHPK3PXP').count(), 0)
  await page.evaluate(() => {
    window.fieldCalls = []
  })
  await click('编辑')
  assert.equal(await el('#password').inputValue(), '')
  await changeParent('B · B@example.com')
  assert.equal(await username.inputValue(), 'manual-login')
  const security = el('dialog summary').filter({ hasText: '双重验证与备用码' })
  await security.click()
  await editorTitle('显示TOTP 密钥').waitFor()
  assert.deepEqual(await page.evaluate(() => window.fieldCalls), [])
  await editorTitle('显示密码').click()
  assert.equal(await el('#password').inputValue(), 'private-pw')
  await editorTitle('隐藏密码').click()
  assert.equal(await el('#password').inputValue(), '')
  await editorTitle('显示TOTP 密钥').click()
  await editorTitle('显示备用码').click()
  await el('dialog textarea').waitFor()
  await security.click()
  await el('dialog textarea').waitFor({ state: 'detached' })
  await security.click()
  await editorTitle('显示TOTP 密钥').waitFor()
  await editorTitle('显示备用码').waitFor()
  await click('保存账号')
  assert.deepEqual(
    await page.evaluate(() =>
      window.sentFields.filter((key) =>
        ['password', 'totp', 'codes', 'phone', 'recovery', 'notes'].includes(key),
      ),
    ),
    [],
  )
  await detailTitle('复制密码').click()
  assert.equal(await page.evaluate(() => window.copied), 'private-pw')
  await click('编辑')
  await editorTitle('显示密码').click()
  await el('#password').fill('')
  await click('保存账号')
  await el('.otp').waitFor()
  assert.equal(await detailTitle('复制密码').count(), 0)

  // Hold the next tick across a paint and verify that controls below the code stay put.
  const otpPositions = () =>
    positions('.otp', '.otp strong', '.otp .countdown', '.otp button', '.detail .section-title')
  await el('.otp strong')
    .filter({ hasText: /123\s*456/ })
    .waitFor()
  const beforeRefresh = await otpPositions()
  await page.evaluate(() => {
    window.delayOtp = true
  })
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now() + 31000)))
  await page.waitForFunction(() => !!window.finishOtp)
  await page.waitForFunction(() => document.querySelector('.otp button').disabled)
  assert.deepEqual(await otpPositions(), beforeRefresh)
  assert.doesNotMatch(await el('.otp strong').innerText(), /123/)
  const beforePending = await copyCount()
  await el('.otp strong').click()
  assert.equal(await copyCount(), beforePending)
  await page.evaluate(() => window.finishOtp())
  await el('.otp strong')
    .filter({ hasText: /8765\s*4321/ })
    .waitFor()
  assert.deepEqual(await otpPositions(), beforeRefresh)
  assert.ok(await el('.otp button').isEnabled())
  await click('锁定账号库')
  await page.evaluate(() => {
    window.rejectPassword = true
  })
  const master = page.getByPlaceholder('主密码', { exact: true })
  await master.fill('wrong-master')
  await page.getByTitle('显示主密码').click()
  assert.equal(await master.getAttribute('type'), 'text')
  await click('解锁')
  await page.getByText('主密码不正确').waitFor()
  assert.equal(await master.getAttribute('type'), 'password')
  assert.equal(await master.inputValue(), '')
  // Dedicated statuses coexist with custom statuses and only fetch notes on demand.
  await page.evaluate(() => localStorage.removeItem('lastPath'))
  await page.reload()
  await setDay(5)
  await enter()
  await click('添加账号')
  await page.getByPlaceholder('如 Gmail').fill('Gmail')
  await page.getByPlaceholder('name@example.com').fill('alex@example.com')
  await click('保存账号')
  await click('添加状态')
  await combo('状态名称').fill('待验证')
  await click('保存状态')
  const icons = el('.account.selected .status-icon')
  const iconTitles = () => icons.evaluateAll((nodes) => nodes.map((n) => n.title))
  assert.deepEqual(await iconTitles(), ['登录状态：未设置', '分发状态：未设置'])
  assert.equal(await el('.account .lucide-chevron-right, .account .lucide-shield-check').count(), 0)
  const fixedRows = el('.fixed-statuses')
  const chooseStatus = async (label, value) => {
    await combo(label).click()
    await option(value).click()
  }
  await page.getByRole('button', { name: '设置登录状态' }).click()
  assert.ok(await page.getByText('保存状态', { exact: true }).isDisabled())
  await chooseStatus('登录状态', '正常登录')
  assert.equal(await dateInput('到期日期').count(), 0)
  await dateInput('更改日期').fill('2030-01-01')
  await el('dialog textarea').fill('已复核')
  await click('保存状态')
  await page.getByRole('button', { name: '设置分发状态' }).click()
  await chooseStatus('分发状态', '自用')
  assert.equal(await dateInput('到期日期').count(), 0)
  await chooseStatus('分发状态', '等待处理')
  await dateInput('更改日期').fill('2030-01-03')
  await dateInput('到期日期').fill('2030-01-02')
  assert.equal(await dateInput('到期日期').evaluate((input) => input.validity.valid), false)
  await dateInput('到期日期').fill('2030-01-05')
  await el('dialog textarea').fill('等待确认')
  await shot('distribution-editor')
  await click('保存状态')
  assert.deepEqual(await iconTitles(), ['登录状态：正常登录', '分发状态：等待处理'])
  assert.equal(await fixedRows.locator('.note-indicator').count(), 2)
  assert.deepEqual(await page.evaluate(() => window.fieldCalls), [])
  assert.match(await el('.status summary').innerText(), /待验证/)
  assert.equal(await el('nav .warning').innerText(), '1')
  assert.ok(await fixedRows.locator('.badge.warning').isVisible())
  assert.ok(await fixedRows.evaluate((row) => row.scrollWidth <= row.clientWidth))
  await shot('fixed-statuses')
  const loginRow = fixedRows.locator('details').first()
  const distributionRow = fixedRows.locator('details').last()
  await loginRow.locator('summary').click()
  await checkCopy(loginRow.locator('.field p'), '已复核')
  assert.match(await loginRow.locator('.dates').innerText(), /2030-01-01/)
  await loginRow.locator('summary').click()
  await page.getByTitle('筛选账号').click()
  await selectField('登录状态')
  await chooseStatus('登录状态', '正常登录')
  await click('添加条件')
  await selectField('分发状态')
  await chooseStatus('分发状态', '等待处理')
  await click('应用筛选')
  assert.equal(await el('.account').count(), 1)
  assert.equal(await el('.filter span').innerText(), '2')
  await click('清除筛选')
  await el('nav button').last().click()
  await distributionRow.locator('summary').click()
  await checkCopy(distributionRow.locator('.field p'), '等待确认')
  await click('编辑分发状态')
  assert.equal(await el('dialog textarea').inputValue(), '等待确认')
  await chooseStatus('分发状态', '已转交')
  assert.equal(await dateInput('更改日期').inputValue(), '2030-01-05')
  assert.equal(await dateInput('到期日期').count(), 0)
  await click('保存状态')
  await el('.directory .empty').waitFor()
  assert.equal(await el('nav .warning').count(), 0)
  await el('nav button').first().click()
  assert.deepEqual(await iconTitles(), ['登录状态：正常登录', '分发状态：已转交'])
  await distributionRow.locator('summary').click()
  assert.doesNotMatch(await distributionRow.locator('.dates').innerText(), /到期日期/)
  await loginRow.locator('summary').click()
  await click('编辑登录状态')
  await click('移除')
  await click('确认移除')
  assert.deepEqual(await iconTitles(), ['登录状态：未设置', '分发状态：已转交'])
  assert.match(await el('.status summary').innerText(), /待验证/)
  assert.deepEqual(errors, [])
  console.log('Desktop interaction checks passed')
} finally {
  await browser.close()
}
