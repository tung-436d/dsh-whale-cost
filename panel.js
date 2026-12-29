// Inserted inside the whale widget's closure by build.mjs.
var odSummary = null
var odBusy = ''
var odRevision = 0
var odLabels = {
  setup: '授权后可看 5 小时、每周额度和钱包',
  disabled: '费用插件已关闭 OpenDesign 额度',
  unavailable: '请启用费用插件并重启 DSH',
  denied: '请检查工作区权限或重新授权',
  failed: '查询失败，请在费用设置中检查凭据和工作区',
  cancelled: '授权未完成，可以重试',
  noPlan: '当前没有生效的订阅',
}

function odWallet(data) {
  if (data.wallet === null) return '—'
  return data.wallet + (data.fallback ? '（预检）' : '')
}

// Native text modules remain editable, and saved sequences need no account or model ID.
function odFirstBubble(original) {
  const lines = ['5 小时剩余额度 {od_5h_left}', '每周剩余额度 {od_week_left}', '独立钱包余额 {od_wallet}']
  return { ...original, modules: [
    { type: 'text', text: '额度来源：{od_source}', size: 1, bold: true, color: '#233870' },
    ...lines.map(text => ({ type: 'text', text, size: 2, bold: true, color: '#475c94' })),
    // Reuse the paired native badge and countdown, including the tariff schedule and holiday rules.
    ...original.modules.filter(m => m.type === 'peak'),
  ] }
}

function odBubbleValue(node) {
  const key = node.dataset.dshwvOdValue
  if (key === 'od_source') {
    node.textContent = odSummary?.status === 'noPlan' ? 'OpenDesign（无订阅）'
      : odSummary?.windows.length ? '你的 OpenDesign 套餐' : 'OpenDesign'
    return
  }
  const wallet = key === 'od_wallet'
  const win = odSummary?.windows.find(w => w.key === (key === 'od_5h_left' ? 'rolling' : 'weekly'))
  let text = odSummary ? '—' : '…'
  if (wallet && odSummary?.wallet != null) {
    // Keep sub-cent precision. Only remove redundant trailing zeros beyond cents.
    text = odSummary.wallet.replace(/(\.\d{2,}?)0+$/, '$1')
    node.title = odWallet(odSummary)
  } else if (!wallet && win) {
    text = apiPlanPctText(100 - win.usedPct)
    node.title = odReset(win.resetAt)
  } else {
    node.title = odLabels[odSummary?.status] || '在小鲸鱼记账中刷新额度'
  }
  node.textContent = text
  node.style.color = wallet ? '#24376f' : win?.usedPct > 90 ? '#b44038'
    : key === 'od_5h_left' ? '#405bbb' : '#187c72'
  node.style.fontSize = (text.length > 6 ? Math.max(0.78, 7.8 / text.length) : 1.23) + 'em'
}

function odBubbleRow(node, text) {
  const match = /^(.*?)\s*\{(od_source|od_5h_left|od_week_left|od_wallet)\}$/.exec(text)
  if (!match) return
  node.textContent = ''
  if (match[2] === 'od_source') {
    const heading = odElement(node, 'span', match[1], { fontSize: '0.8em', whiteSpace: 'nowrap' })
    const source = odElement(heading, 'strong', '', { fontWeight: '800' })
    source.dataset.dshwvOdValue = 'od_source'
    odBubbleValue(source)
    return
  }
  Object.assign(node.style, { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
    width: 'calc(var(--dshw-u) * 515)', maxWidth: '100%', lineHeight: '1.25', gap: '0.2em' })
  odElement(node, 'span', match[1], { whiteSpace: 'nowrap' })
  const value = odElement(node, 'strong', '', { fontVariantNumeric: 'tabular-nums',
    fontWeight: '800', lineHeight: '1.1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })
  value.dataset.dshwvOdValue = match[2]
  odBubbleValue(value)
}

function odReset(timestamp) {
  if (timestamp === null) return '重置时间未知'
  const d = new Date(timestamp)
  const two = x => String(x).padStart(2, '0')
  return two(d.getMonth() + 1) + '/' + two(d.getDate()) + ' ' +
    two(d.getHours()) + ':' + two(d.getMinutes()) + ' 重置'
}

function odElement(parent, tag, label, style) {
  const el = document.createElement(tag)
  el.textContent = label
  Object.assign(el.style, style)
  parent.appendChild(el)
  return el
}

function odCard(data, model, details) {
  const card = document.createElement('section')
  card.className = 'dshwv-od-card'
  card.setAttribute('aria-label', 'OpenDesign 额度与钱包')
  Object.assign(card.style, { background: '#f4f7ff', color: '#203170', border: '1px solid #dce3f6',
    borderRadius: '8px', margin: '6px 0', padding: '7px 9px', fontSize: '11px',
    lineHeight: '1.45', fontVariantNumeric: 'tabular-nums', whiteSpace: 'normal', flexShrink: '0' })
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '5px', flexWrap: 'wrap' }
  const title = odElement(card, 'div', '', row)
  odElement(title, 'strong', 'OpenDesign', { fontSize: '12px' })
  if (model && !details) {
    title.appendChild(apiBtn('设置', 'dshwv-roleimport', () => openApiModelMenu(model.id)))
  } else {
    odElement(title, 'span', '费用插件', { color: '#53658c' })
  }
  const note = odBusy || odLabels[data.status]
  if (note) {
    const status = odElement(card, 'div', note, { marginTop: '5px' })
    status.setAttribute('role', 'status')
  }
  if (data.status === 'ready') {
    for (const [key, label] of [['rolling', '5 小时'], ['weekly', '每周']]) {
      const win = data.windows.find(w => w.key === key)
      const header = odElement(card, 'div', '', { ...row, marginTop: '6px' })
      if (!win) {
        odElement(header, 'span', label + '额度暂不可用', { color: '#53658c' })
        continue
      }
      const left = 100 - win.usedPct
      odElement(header, 'b', label + '剩余 ' + apiPlanPctText(left), { color: left < 10 ? '#ae3b32' : '#203170' })
      const time = odElement(header, 'span', odReset(win.resetAt), { color: '#53658c', fontSize: '10px' })
      if (win.resetAt !== null) time.title = new Date(win.resetAt).toLocaleString()
      const track = odElement(card, 'div', '', { height: '4px', marginTop: '3px', borderRadius: '4px',
        background: '#dce3f6', overflow: 'hidden' })
      odElement(track, 'div', '', { width: left + '%', height: '100%', borderRadius: '4px',
        background: left < 10 ? '#c75446' : key === 'rolling' ? '#516bc3' : '#268577' })
    }
  }
  if (data.status === 'ready' || data.status === 'noPlan') {
    const money = odElement(card, 'div', '', { ...row, marginTop: '7px', paddingTop: '5px', borderTop: '1px solid #dce3f6' })
    odElement(money, 'span', '钱包余额 · USD', {})
    odElement(money, 'b', odWallet(data), {})
    if (data.wallet === null) money.title = '钱包暂不可用，套餐额度独立显示'
  }
  const setup = ['setup', 'denied', 'cancelled', 'disabled'].includes(data.status)
  if (!odBusy && (setup || (details && data.status !== 'unavailable'))) {
    const enable = data.status === 'disabled'
    const login = apiBtn(enable ? '启用额度' : setup ? '一键获取额度凭据' : '重新授权',
      'dshwv-palchip', () => odRequest(enable ? 'enable' : 'login'))
    login.style.marginTop = '6px'
    login.title = '使用费用插件当前账号，授权时在浏览器批准。无需推理 API Key。'
    card.appendChild(login)
  }
  if (details || (note && !odBusy && data.status !== 'noPlan')) {
    odElement(card, 'div', '设置 → 费用 → 额度 → OpenDesign', { marginTop: '5px', color: '#53658c' })
    if (details) odElement(card, 'div', '手动授权可填 Cookie 或 Control Key，工作区可留空。', { color: '#53658c' })
  }
  return card
}

function odRender() {
  if (!odSummary) return
  for (const node of document.querySelectorAll('[data-dshwv-od-value]')) odBubbleValue(node)
  const model = apiModels.find(m => m.openDesign)
  for (const old of document.querySelectorAll('.dshwv-od-card')) {
    old.replaceWith(odCard(odSummary, model, !!old.closest('.dshwv-usage-card')))
  }
}

async function odRequest(action) {
  if (odBusy) return
  odRevision++
  odBusy = action === 'login' ? '请在浏览器中批准授权…' : '正在刷新额度…'
  odRender()
  try {
    const res = await fetch('/dsh-whale/open-design.json', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
      signal: AbortSignal.timeout(action === 'login' ? 660000 : 40000),
    })
    if (!res.ok) throw Error()
    odSummary = await res.json()
  } catch {
    odSummary = { status: 'failed', windows: [], wallet: null }
  } finally {
    odRevision++
    odBusy = ''
    odRender()
  }
  if (action !== 'refresh' && !['failed', 'cancelled'].includes(odSummary.status)) {
    loadApiModels(null, true)
  }
}
