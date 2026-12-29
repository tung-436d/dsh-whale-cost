import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'
import { attachQuota, isOpenDesign, readOpenDesign, summarize } from './open-design.mjs'

const instant = '2026-11-10T02:20:00Z'
const state = (windows = {}, extras = {}) => ({
  codingPlans: { opendesign: { enabled: true, keyConfigured: true, status: 'ok', windows, ...extras } },
})
const good = state({
  weekly: { percent: 92, resetsAt: instant },
  fiveHour: { percent: 0, resetsAt: '' },
  balance: { text: '$0.00' },
})
const legacy = { id: 'od', name: 'open-design', provider: 'openrouter', keyRef: 'TEST_INFERENCE',
  balance: { url: 'https://amr-api.open-design.ai/api/v1/wallet/balance' } }

test('exact OpenDesign origin and name, other providers left alone', () => {
  assert.equal(isOpenDesign(legacy), true)
  assert.equal(isOpenDesign({ ...legacy, name: 'Other' }), false)
  assert.equal(isOpenDesign({ ...legacy, balance: { url: 'https://amr-api.open-design.ai.example.org' } }), false)
  assert.equal(isOpenDesign({ provider: 'llm-opendesign' }), true)
  assert.equal(isOpenDesign({ provider: 'openrouter', name: 'open-design' }), false)
})

test('window identity, reset, real zero, independent daily cost', () => {
  const data = summarize(good)
  assert.deepEqual(data.windows, [
    { key: 'rolling', label: '5 小时', usedPct: 0, resetAt: null },
    { key: 'weekly', label: '每周', usedPct: 92, resetAt: Date.parse(instant) },
  ])
  assert.equal(data.wallet, '$0.00')
  const row = {}
  attachQuota(row, data, 1.25)
  assert.equal(row.balance, 0)
  assert.equal(row.todayUsage, 1.25)
  assert.equal(row.todayUsageCurrency, 'CNY')
  assert.equal(row.currency, 'USD')
})

test('missing and malformed results never fabricate zeroes', () => {
  const data = summarize(state({ weekly: { percent: 100 }, fiveHour: { percent: null }, balance: { text: 'untrusted' } }))
  assert.equal(data.wallet, null)
  assert.equal(data.windows.length, 1)
  assert.equal(data.windows[0].usedPct, 100)
  const wallet = summarize(state({ balance: { text: '$0.001' } }, { message: '钱包余额来自 billing/preflight。当前没有生效的套餐订阅。' }))
  assert.equal(wallet.status, 'noPlan')
  assert.equal(wallet.fallback, true)
  assert.equal(wallet.wallet, '$0.001')
  assert.deepEqual(wallet.windows, [])
  assert.equal(summarize(state({}, { status: 'off', message: '403' })).status, 'denied')
  assert.equal(summarize(state({}, { status: 'error', message: 'unknown' })).status, 'failed')
  assert.equal(summarize(state({}, { enabled: false, keyConfigured: false })).status, 'setup')
  assert.equal(summarize(state({}, { display: 'off' })).status, 'disabled')
})

test('refresh and login only use fixed Cost Meter operations and never expose its state', async () => {
  const calls = []
  const meter = {
    getOpenDesignState: async () => state({}, { enabled: false, display: 'off', workspaceId: 'secret' }),
    refreshCodingPlan: async id => { calls.push(id); return { state: good } },
    updateConfig: async patch => calls.push(patch),
    loginOpenDesign: async () => { calls.push('login'); return { ok: true, state: good } },
  }
  const ctx = { get: name => { assert.equal(name, 'costMeter'); return meter } }
  assert.equal((await readOpenDesign(ctx)).status, 'disabled')
  assert.equal((await readOpenDesign(ctx, 'refresh')).wallet, '$0.00')
  assert.equal((await readOpenDesign(ctx, 'login')).windows.length, 2)
  assert.deepEqual(calls, ['opendesign', { codingPlans: { opendesign: { enabled: true, display: 'settings' } } }, 'login'])
  assert.equal((await readOpenDesign({ get() {} })).status, 'unavailable')
  const leaked = state({ balance: { text: '$1.00' } }, { apiKey: 'secret', message: 'secret', workspaceId: 'secret' })
  assert.doesNotMatch(JSON.stringify(summarize(leaked)), /secret/)
  assert.doesNotMatch(JSON.stringify(await readOpenDesign({ get() { throw Error('secret') } })), /secret/)
})

// Optional smoke test with the two real installed packages and a fully isolated DSH home.
const modules = process.env.TEST_MODULES
test('actual Cost Meter parser and whale routes, simulated account and connection', { skip: !modules }, async t => {
  const dir = mkdtempSync(join(process.cwd(), 'test-home-'))
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const cleanup = []
  t.after(() => {
    for (const fn of cleanup.reverse()) fn?.()
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, '.dshw-api.json'), JSON.stringify({ models: [legacy] }))
  const pkg = file => import(pathToFileURL(resolve(modules, file)))
  const { queryOpenDesignQuota } = await pkg('dsh-cost-meter/lib/opendesign.js')
  const { TYPERT } = await pkg('dsh-cost-meter/lib/typert-registration.js')
  for (const method of ['getOpenDesignState', 'updateConfig', 'loginOpenDesign', 'refreshCodingPlan']) {
    assert.ok(TYPERT.invocations.some(row => row.method === method))
  }
  const row = (durationSeconds, used, policyId) => ({ durationSeconds, policyId, usedCredits: String(used),
    remainingCredits: String(100 - used), limitCredits: '100', resetsAt: instant })
  const identity = { workspaceId: 'sample', workspaceMemberId: 'member' }
  const result = await queryOpenDesignQuota('vela_ctrl_test', 'zh', (_, key) => key, {
    workspaceId: 'sample', fetchImpl: async url => Response.json(url.endsWith('/wallet/balance')
      ? { ...identity, billingScopeVersion: 2, balanceUsd: '12.34' }
      : { ...identity, codingPlan: { ...identity, eligible: true, windows: [row(604800, 21, 'b'), row(18000, 42, 'a')] } }),
  })
  const service = { getOpenDesignState: async () => state(result.windows), refreshCodingPlan: async () => ({ state: good }) }
  const { default: widget } = await pkg('dsh-whale-widget/lib/index.js')
  const routes = new Map(), resolved = []
  const ctx = {
    effect(fn) { cleanup.push(fn()) }, on() { return () => {} }, inject(_, fn) { fn(this) },
    credentials: { async resolve(key) { resolved.push(key); return null } },
    get(id) { return id === 'costMeter' ? service : this[id] },
    connection: { requestRejection() { return null } },
    webServer: { register({ path, handler }) { routes.set(path, handler) }, tapIndex() {} },
  }
  widget.apply(ctx)
  async function send(path, method, body, headers = {}) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
    req.method = method
    req.headers = { host: 'localhost', 'content-type': 'application/json', ...headers }
    const res = { writeHead(n) { this.statusCode = n }, end(s) { this.data = s && JSON.parse(s) } }
    await routes.get('/dsh-whale/' + path + '.json')(req, res)
    return res
  }
  const { data } = await send('api-models', 'GET')
  assert.equal(data.ok, true, data.error)
  assert.deepEqual(data.openDesign.windows.map(w => w.usedPct), [42, 21])
  assert.equal(data.models.find(m => m.id === 'od').balance, 12.34)
  assert.ok(!resolved.includes(legacy.keyRef))
  assert.equal((await send('open-design', 'POST', { action: 'refresh' })).data.wallet, '$0.00')
  assert.equal((await send('open-design', 'POST', { action: 'bad' })).statusCode, 400)
  assert.equal((await send('open-design', 'GET')).statusCode, 405)
  assert.equal((await send('open-design', 'POST', { action: 'login' }, { origin: 'https://example.org' })).statusCode, 403)
})
