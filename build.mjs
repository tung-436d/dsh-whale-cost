// Rebuild the local bundle from the exact upstream npm release. No profile or user data is read.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const version = '0.4.3-cost.3'
const url = 'https://registry.npmjs.org/dsh-whale-widget/-/dsh-whale-widget-0.4.3.tgz'
const expected = 'RHuOCgzPvH8kVSStN66j/X7ZfSWyarjVolTeDXPAZyyoZu2CahSTKoIY/CEN5f67Xe094TmGuaSs543tolOzyQ=='
const out = resolve(here, 'dist')
mkdirSync(out, { recursive: true })
const source = process.argv[2] ? readFileSync(process.argv[2]) : await download()
if (createHash('sha512').update(source).digest('base64') !== expected) throw Error('Unexpected whale package digest')

async function download() {
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) throw Error('npm registry: ' + response.status)
  return Buffer.from(await response.arrayBuffer())
}

// Abort on upstream drift instead of silently emitting a partially integrated package.
function change(input, needle, replacement) {
  if (input.split(needle).length !== 2) throw Error('Expected one occurrence of ' + needle)
  return input.replace(needle, () => replacement)
}

function host(src) {
  src = "import { attachQuota, isOpenDesign, readOpenDesign } from './open-design.mjs'\n" + src
  src = change(src, "const BUILD_VERSION = '0.4.3'", "const BUILD_VERSION = '" + version + "'")
  src = change(src, '    async function apiModelsPayload() {', `    async function apiModelsPayload() {
      const snapshot = readOpenDesign(ctx)`)
  src = change(src, '        if (m.id === API_BUILTIN_ID) {\n          entry.balanceMode', `        if (isOpenDesign(m)) {
          const usage = apiUsageRaw(m.id)
          const local = usage?.day === todayKey() ? Number(usage.eventCost) || 0 : 0
          attachQuota(entry, await snapshot, local)
          out.push(entry)
          continue
        }
        if (m.id === API_BUILTIN_ID) {
          entry.balanceMode`)
  src = change(src, '        models: out,\n', '        models: out,\n        openDesign: await snapshot,\n')
  src = change(src, '    async function apiProbeModel(model) {', `    async function apiProbeModel(model) {
      if (isOpenDesign(model)) {
        const summary = await readOpenDesign(ctx, 'refresh')
        return summary.status === 'ready' ? { ok: true } : { ok: false, error: '请在费用 → 额度 → OpenDesign 检查授权' }
      }`)
  // registerRoute retains the whale widget's host, origin, write and DSH connection checks.
  return change(src, '    // 自定义 API 模型：GET 列表', `    disposers.push(registerRoute({
      kind: 'exact', path: '/dsh-whale/open-design.json',
      handler: async (req, res) => {
        if (req.method !== 'POST') { res.writeHead(405); res.end(); return }
        if (String(req.headers['content-type']).split(';')[0].trim().toLowerCase() !== 'application/json') {
          res.writeHead(415); res.end(); return
        }
        let action
        try { action = JSON.parse(await readBody(req)).action } catch {}
        if (!['refresh', 'enable', 'login'].includes(action)) { res.writeHead(400); res.end(); return }
        const data = await readOpenDesign(ctx, action)
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(data))
      },
    }))

    // 自定义 API 模型：GET 列表`)
}

function client(src) {
  const panel = readFileSync(join(here, 'panel.js'), 'utf8').replaceAll('\r\n', '\n')
  src = change(src, 'var apiModels = []', panel + '\nvar apiModels = []')
  // Change only the first factory item. The widget still loads saved sequences afterwards.
  src = change(src, 'function bubbleParseDefaultItems() {', `BUBBLE_DEFAULT_ITEMS[0] = odFirstBubble(BUBBLE_DEFAULT_ITEMS[0])

function bubbleParseDefaultItems() {`)
  src = change(src, '    tx.textContent = String(rowContent.txt)', `    tx.textContent = String(rowContent.txt)
    if (m.type === 'text') odBubbleRow(tx, m.text)`)
  src = change(src, '  var wasLoaded = apiModelsLoaded', '  var revision = odRevision\n  var wasLoaded = apiModelsLoaded')
  src = change(src, '        apiModels = d.models', `        apiModels = d.models
        if (!odBusy && revision === odRevision && d.openDesign) {
          odSummary = d.openDesign
          odRender()
        }`)
  src = change(src, '    try { loadApiModels(onDone, true) } catch (err) { onDone() }',
    "    odRequest('refresh').finally(function () { loadApiModels(onDone, true) })")
  src = change(src, '  apiModels.forEach(function (am) {\n    var r =', `  apiModels.forEach(function (am) {
    if (am.openDesign && odSummary) return
    var r =`)
  src = change(src, "  var addRow = document.createElement('div')", `  if (odSummary) usagePanel.appendChild(odCard(odSummary, apiModels.find(m => m.openDesign), false))
  var addRow = document.createElement('div')`)
  src = change(src, '    if (m.error) st.textContent', `    if (m.openDesign) {
      card.style.overflowY = 'auto'
      if (odSummary) card.appendChild(odCard(odSummary, m, true))
      st.textContent = '今日会话估算 ' + apiFmtMoney(m.todayUsage, apiTodayCur(m))
    } else if (m.error) st.textContent`)
  src = change(src, "    rowOf('额度（订阅/资源包）',", "    rowOf(m.openDesign ? '手动额度（独立）' : '额度（订阅/资源包）',")
  src = change(src, '    if (apiPlanSupport(modelId)) {', '    if (!m.openDesign && apiPlanSupport(modelId)) {')
  src = change(src, "btns.appendChild(apiBtn('密钥 / 接口',", "btns.appendChild(apiBtn(m.openDesign ? '模型 / 单价' : '密钥 / 接口',")
  src = change(src, "readonlyRow('⚠ 币种不一致', '请在「密钥 / 接口」", "readonlyRow('⚠ 币种不一致', m.openDesign ? '请在「模型 / 单价」里填汇率以启用预算提醒' : '请在「密钥 / 接口」")
  // The native bubble editor can show wallet and subscription as separate modules.
  src = change(src, '  var am = apiModelById(modelId)', '  var am = apiModelById(modelId)\n  if (am && am.openDesign) return true')
  src = change(src, '      var wo = document.createElement(\'option\')\n      wo.value = BUBBLE_PLAN_WIN_OPTS[wi][0]', `      var wo = document.createElement('option')
      if (apiModelById(m.modelId)?.openDesign && BUBBLE_PLAN_WIN_OPTS[wi][0] === 'monthly') continue
      wo.value = BUBBLE_PLAN_WIN_OPTS[wi][0]`)
  src = change(src, '      wo.textContent = BUBBLE_PLAN_WIN_OPTS[wi][1]', `      wo.textContent = apiModelById(m.modelId)?.openDesign && wo.value === 'all' ? '全部（5h / 周）' : BUBBLE_PLAN_WIN_OPTS[wi][1]`)
  src = change(src, '        bubblePalEl.appendChild(chip4)\n        return', '        bubblePalEl.appendChild(chip4)\n        if (!am.openDesign) return')
  src = change(src, "        var planWinHint = apiPlanMultiWin(am.id) ?", "        var planWinHint = am.openDesign ? '；可选 5h / 周' : apiPlanMultiWin(am.id) ?")
  return change(src, "      chip3.textContent = '额度·' + am.name", "      chip3.textContent = (am.openDesign ? '手动额度·' : '额度·') + am.name")
}

const temp = mkdtempSync(join(out, 'build-'))
try {
  const archive = join(temp, 'source.tgz')
  writeFileSync(archive, source)
  execFileSync('tar', ['-xzf', archive, '-C', temp])
  const root = join(temp, 'package')
  const manifest = JSON.parse(readFileSync(join(root, 'package.json')))
  manifest.version = version
  manifest.private = true
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  copyFileSync(join(here, 'open-design.mjs'), join(root, 'lib/open-design.mjs'))
  for (const [path, transform] of [['lib/index.js', host], ['assets/whale-widget.js', client]]) {
    const file = join(root, path)
    writeFileSync(file, transform(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')))
    execFileSync(process.execPath, ['--check', file])
  }
  const bundle = join(out, 'dsh-whale-widget-' + version + '.tgz')
  execFileSync('tar', ['-czf', bundle, '-C', temp, 'package'])
  console.log(bundle)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
