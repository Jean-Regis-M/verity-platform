// What NVDA announces while real workflows are driven by keyboard. Windows only.
//   NVDA_DIR=<portable copy> WEB=http://127.0.0.1:4765 node scripts/nvda-audit.mjs
// NVDA runs with the silent synthesiser and logs its speech. Keys are sent through the browser, so this
// covers focus, names, roles, states and live regions, not NVDA's own browse-mode commands.
// NVDA reads whatever window has focus, so leave the computer alone while this runs. The run stops and
// keeps no speech if the test window loses focus; the raw log is always deleted.
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const NVDA = join(process.env.NVDA_DIR, 'nvda.exe')
const WEB = process.env.WEB ?? 'http://127.0.0.1:4765'
const config = join(tmpdir(), 'verity-nvda-config')
const log = join(config, 'nvda.log')
mkdirSync(config, { recursive: true })
writeFileSync(join(config, 'nvda.ini'), '[general]\n\tlanguage = en\n\tshowWelcomeDialogAtStartup = False\n\taskToExit = False\n[speech]\n\tsynth = silence\n[update]\n\tautoCheck = False\n\tstartupNotification = False\n\taskedAllowUsageStats = True\n\tallowUsageStats = False\n')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const nvda = spawn(NVDA, ['-m', '-c', config, '-f', log, '--log-level=12', '--disable-addons'], { detached: true, stdio: 'ignore' })
nvda.unref()

const PART = 'The rainfall sensor recorded readings in the garden bed during the season, and volunteers compared them with notes. '.repeat(5)
const DOC = ['Abstract', `We present a study of rainfall sensors. ${PART}`, 'Introduction', PART, PART, 'Methods', PART, PART, 'Results', PART, PART, 'Conclusion', PART].join('\n\n')
const steps = []
let browser
let current

/** Speech is read from the log: everything spoken since the step began. */
function spoken(from) {
  const text = readFileSync(log, 'utf8').slice(from)
  return [...text.matchAll(/Speaking \[(.*)\]/g)].map((m) => [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((s) => s[1] ?? s[2]).join(' ')).filter(Boolean)
}
const size = () => readFileSync(log, 'utf8').length

async function step(name, expected, action, wait = 1500) {
  const from = size()
  await action()
  await sleep(wait)
  if (current && !(await current.evaluate(() => document.hasFocus()))) throw new Error('The test window lost focus; stopped without keeping its speech')
  const said = spoken(from)
  const all = said.join(' | ').toLowerCase()
  const missing = expected.filter((e) => !all.includes(e.toLowerCase()))
  steps.push({ step: name, expected, passed: missing.length === 0, missing, spoken: said.slice(0, 30) })
  console.log(missing.length ? 'FAIL' : 'ok  ', name, missing.length ? `missing ${JSON.stringify(missing)}` : '')
}

async function tabTo(page, pattern, limit = 60) {
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab')
    const name = await page.evaluate(() => {
      const el = document.activeElement
      return el?.getAttribute('aria-label') || [...(el?.labels ?? [])].map((l) => l.textContent).join('') || el?.textContent || ''
    })
    if (pattern.test(name.trim())) return
    await sleep(60)
  }
  throw new Error(`Tab never reached ${pattern}`)
}

try {
  await sleep(8000)
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force-renderer-accessibility', '--start-maximized'] })
  const page = await (await browser.newContext({ viewport: null, acceptDownloads: true })).newPage()
  await page.bringToFront()
  current = page
  await step('open the home page', ['Verity'], () => page.goto(`${WEB}/#/`), 4000)
  await step('tab to the main navigation', ['link'], async () => { await page.keyboard.press('Tab'); await sleep(500); await page.keyboard.press('Tab') })
  await step('open the paper analyser from the navigation', ['Research paper', 'link'], () => tabTo(page, /^Research paper|^Paper/))
  await step('activate that link', ['Research paper analyzer'], () => page.keyboard.press('Enter'), 3000)
  await step('reach the file chooser', ['Choose a paper'], () => tabTo(page, /Choose a paper/))
  await step('upload a document', ['rain.txt'], () => page.getByTestId('paper-upload').setInputFiles({ name: 'rain.txt', mimeType: 'text/plain', buffer: Buffer.from(DOC) }), 3000)
  await step('reach the analyse button', ['Analyse the whole document', 'button'], () => tabTo(page, /Analyse the whole document/))
  await step('analysis progress and completion are announced', ['complete'], async () => { await page.keyboard.press('Enter'); await page.getByTestId('paper-results').waitFor({ timeout: 100000 }) }, 4000)
  await step('open how a measure is computed', ['How writing quality is measured'], () => tabTo(page, /How writing quality is measured/, 120))
  await step('expanded state is announced', ['expanded'], () => page.keyboard.press('Enter'))
  await step('reach the report download', ['PDF', 'button'], () => tabTo(page, /^PDF$/, 120))
  await step('open settings', ['Settings'], () => page.goto(`${WEB}/#/settings`), 3000)
  await step('a settings control has a name and role', ['button'], () => tabTo(page, /theme|dark|light|delete|clear|export/i))
  await step('open the validation page', ['Validation'], () => page.goto(`${WEB}/#/validation`), 3000)
  await step('a results table region is named', ['region'], () => tabTo(page, /./, 1).then(() => page.locator('[role="region"]').first().focus()), 2500)
} finally {
  const version = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${NVDA}').VersionInfo.ProductVersion; [Environment]::OSVersion.VersionString`]).toString().trim().split(/\r?\n/)
  writeFileSync('../../data/benchmarks/nvda_audit.json', JSON.stringify({ generated_at: new Date().toISOString(), nvda: version[0], os: version[1], browser: `Chrome ${browser?.version()}`, synthesiser: 'silence (speech read from the log)', steps }, null, 1))
  await browser?.close()
  spawn(NVDA, ['-q'], { stdio: 'ignore' })
  await sleep(5000)
  rmSync(config, { recursive: true, force: true })
}
