// Smoke-test the built widget in a fresh browser context. Every request is intercepted.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

if (!process.env.TEST_MODULES) throw Error('Set TEST_MODULES to the installed profile node_modules directory')
const modules = resolve(process.env.TEST_MODULES)
const assets = join(process.env.TEST_WIDGET || join(modules, 'dsh-whale-widget'), 'assets')
const widget = readFileSync(join(assets, 'whale-widget.js'), 'utf8')
const { chromium } = await import(pathToFileURL(join(modules, 'playwright-core/index.mjs')))
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
})

try {
  const page = await browser.newPage({ viewport: { width: 1060, height: 830 } })
  // A weekday afternoon in Beijing. The native widget falls back to its local tariff schedule.
  await page.clock.install({ time: new Date('2026-12-29T17:14:50+08:00') })
  page.setDefaultTimeout(10000)
  const errors = [], calls = []
  page.on('pageerror', e => errors.push(String(e)))
  let quota = { status: 'setup', windows: [], wallet: null }
  let saved = null
  await page.route('**/*', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<meta charset="utf-8"><body><div id="root"><textarea></textarea></div><script src="/dsh-whale/widget.js"></script></body>',
    })
    if (path.endsWith('widget.js')) return route.fulfill({ contentType: 'application/javascript', body: widget })
    if (path.endsWith('/size.json')) return route.fulfill({ json: { ok: true, scale: 1.5, bubbleOn: true, sound: false } })
    if (path.endsWith('/bubble.json')) return route.fulfill({ json: { ok: true, config: saved } })
    if (path.endsWith('.png')) return route.fulfill({ path: join(assets, 'DSniang1.png'), contentType: 'image/png' })
    if (path.endsWith('open-design.json')) {
      assert.equal(request.method(), 'POST')
      calls.push(request.postDataJSON().action)
      quota = {
        status: 'ready', wallet: calls.length === 1 ? '$12.34' : '$0.00',
        windows: [
          { key: 'rolling', label: '5 小时', usedPct: 30.5, resetAt: Date.now() + 2000000 },
          { key: 'weekly', label: '每周', usedPct: 92, resetAt: Date.now() + 300000000 },
        ],
      }
      return route.fulfill({ json: quota })
    }
    if (path.endsWith('api-models.json')) return route.fulfill({ json: {
      ok: true, openDesign: quota, models: [
        { id: 'deepseek', builtin: true, name: 'DeepSeek', balance: 13, currency: 'CNY', todayUsage: 0.2 },
        { id: 'test', openDesign: true, name: 'open-design', plan: { windows: quota.windows, ok: true },
          balance: 12.34, todayUsageCurrency: 'CNY', currency: 'USD', todayUsage: 0.3 },
      ],
    } })
    if (path.endsWith('usage-settings.json')) return route.fulfill({ json: { ok: true, settings: { models: {} } } })
    return route.fulfill({ json: { ok: false } })
  })

  await page.goto('http://localhost/')
  await page.locator('.dshwv-menu-btn').first().dispatchEvent('click')
  await page.getByTitle('查看今日/近7天/全部消费记录').click()
  const card = page.locator('.dshwv-usage-sub .dshwv-od-card')
  await card.getByText('一键获取额度凭据').click()
  await card.getByText('$12.34').waitFor()
  assert.match(await card.innerText(), /5 小时剩余 69.5%/)
  assert.match(await card.innerText(), /每周剩余 8%/)
  assert.equal(await card.getByText(/重置/).count(), 2)
  assert.equal(await card.count(), 1)
  assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await card.getByText('设置', { exact: true }).click()
  const modal = page.locator('.dshwv-usage-card').filter({ has: page.locator('.dshwv-od-card') })
  await modal.getByText('重新授权').waitFor()
  await modal.getByText('关闭', { exact: true }).click()
  await page.locator('.dshwv-usage-sub').getByText('刷新', { exact: true }).click()
  await card.getByText('$0.00').waitFor()
  assert.deepEqual(calls, ['login', 'refresh'])
  const bubble = page.locator('.dshwv-root .dshwv-pop-open .dshwv-text')
  async function showBubble() {
    await page.reload()
    await page.waitForFunction(() => document.querySelector('.dshwv-img')?.naturalWidth > 0)
    const box = await page.locator('.dshwv-img').first().boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await bubble.waitFor()
  }
  await showBubble()
  const rows = bubble.locator(':scope > .dshwv-trow')
  await bubble.getByText('69.5%', { exact: true }).waitFor()
  const heading = '额度来源：你的 OpenDesign 套餐'
  const first = await rows.allTextContents()
  assert.equal(first.length, 5)
  assert.deepEqual(first.slice(0, 4), [heading, '5 小时剩余额度69.5%', '每周剩余额度8%', '独立钱包余额$0.00'])
  assert.match(first[4], /^峰00:\d\d:\d\d$/)
  await page.waitForFunction(old => document.querySelector('.dshwv-pop-open .dshwv-trowline')?.textContent !== old, first[4])
  assert.match(await rows.last().textContent(), /^峰00:\d\d:\d\d$/)
  assert.ok((await rows.last().textContent()) < first[4])
  assert.ok(await rows.evaluateAll(items => items.every(r => r.scrollWidth <= r.clientWidth + 1)))
  if (process.env.BUBBLE_PREVIEW) {
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.dshwv-pop-open .dshwv-text')).opacity === '1')
    await page.locator('.dshwv-root').first().screenshot({ path: process.env.BUBBLE_PREVIEW, animations: 'disabled' })
  }
  quota = { status: 'ready', windows: [{ key: 'weekly', usedPct: 0 }], wallet: '$1.0000' }
  await page.clock.setSystemTime(new Date('2026-12-29T18:02:00+08:00'))
  await showBubble()
  await bubble.getByText('100%', { exact: true }).waitFor()
  const offPeak = await rows.allTextContents()
  assert.deepEqual(offPeak.slice(0, 4), [heading, '5 小时剩余额度—', '每周剩余额度100%', '独立钱包余额$1.00'])
  assert.match(offPeak[4], /^谷\d\d:\d\d:\d\d$/)
  quota = { status: 'noPlan', windows: [], wallet: '$1.0000' }
  await showBubble()
  await bubble.getByText('OpenDesign（无订阅）', { exact: true }).waitFor()
  saved = { v: 1, items: [{ kind: 'custom', modules: [{ type: 'text', text: 'My bubble' }] }], lib: [] }
  await showBubble()
  await bubble.getByText('My bubble', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: menu, login, quota, settings, refresh, source, live countdown, peak, off-peak, no subscription, missing data, zero wallet and saved bubbles')
} finally {
  await browser.close()
}
