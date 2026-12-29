// The active Cost Meter account owns all authentication and workspace resolution.
// Never forward a Cost Meter state, account identifier, error message or URL to the widget.
export function isOpenDesign(model) {
  if (!model || model.builtin) return false
  if (/^(?:llm-)?open-?design(?:-api)?$/i.test(model.provider)) return true
  const url = String(model.balance?.url || '').replace('{base}', model.baseUrl || '')
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' && hostname === 'amr-api.open-design.ai'
      && /^open[ _-]?design$/i.test(String(model.name).trim())
  } catch { return false }
}

function windowOf(key, label, source) {
  const usedPct = source?.percent
  if (!Number.isFinite(usedPct) || usedPct < 0 || usedPct > 100) return null
  const time = typeof source.resetsAt === 'string' ? Date.parse(source.resetsAt) : NaN
  return { key, label, usedPct, resetAt: Number.isFinite(time) ? time : null }
}

function empty(status) {
  return { status, windows: [], wallet: null, fallback: false }
}

export function summarize(state) {
  const plan = state?.codingPlans?.opendesign
  if (!plan) return empty('unavailable')
  const message = typeof plan.message === 'string' ? plan.message : ''
  if (!plan.enabled || plan.display === 'off') return empty(plan.keyConfigured ? 'disabled' : 'setup')
  const noPlan = /无(?:生效|有效|活跃)?订阅|没有.*订阅|未订阅|未开通|no (?:active )?(?:plan )?subscription/i.test(message)
  if (plan.status !== 'ok') {
    if (noPlan) return empty('noPlan')
    if (!plan.keyConfigured) return empty('setup')
    if (/401|403|失效|unauthorized|access denied/i.test(message)) return empty('denied')
    return empty('failed')
  }
  const data = plan.windows || {}
  const windows = [
    windowOf('rolling', '5 小时', data.fiveHour),
    windowOf('weekly', '每周', data.weekly),
  ].filter(Boolean)
  const amount = data.balance?.text
  const wallet = typeof amount === 'string' && /^\$-?\d{1,12}(?:\.\d{1,12})?$/.test(amount)
    ? amount : null
  const status = noPlan && !windows.length ? 'noPlan'
    : windows.length || wallet !== null ? 'ready' : 'failed'
  return { status, windows, wallet, fallback: wallet !== null && /billing\/preflight/i.test(message) }
}

export async function readOpenDesign(ctx, action = 'read') {
  try {
    const meter = ctx.get('costMeter')
    if (!meter?.getOpenDesignState) return empty('unavailable')
    if (action === 'read') return summarize(await meter.getOpenDesignState())
    if (action === 'refresh') {
      const result = await meter.refreshCodingPlan('opendesign')
      return summarize(result.state ?? await meter.getOpenDesignState())
    }
    if (action !== 'login' && action !== 'enable') return empty('failed')
    const before = await meter.getOpenDesignState()
    const plan = before.codingPlans?.opendesign
    if (!plan) return empty('unavailable')
    if (!plan.enabled || plan.display === 'off') {
      const patch = { enabled: true }
      if (plan.display === 'off') patch.display = 'settings'
      await meter.updateConfig({ codingPlans: { opendesign: patch } })
    }
    if (action === 'enable') return summarize(await meter.getOpenDesignState())
    const result = await meter.loginOpenDesign()
    if (!result.ok) return empty('cancelled')
    return summarize(result.state ?? await meter.getOpenDesignState())
  } catch { return empty('failed') }
}

export function attachQuota(entry, summary, today) {
  // Keep local token accounting and daily estimates separate from the USD wallet.
  // No balance deltas are recorded and no key from an unrelated template is used.
  entry.openDesign = true
  entry.planSupport = true
  entry.plan = { ok: !!summary.windows.length, windows: summary.windows }
  entry.balanceMode = 'api'
  entry.hasBalanceApi = true
  entry.balance = summary.wallet === null ? null : Number(summary.wallet.slice(1))
  entry.currency = 'USD'
  entry.todayUsage = today
  entry.todayUsageCurrency = 'CNY'
  entry.usageSource = 'events'
}
