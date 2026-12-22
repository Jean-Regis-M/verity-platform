// Automated accessibility checks and the document measures. This is not a screen-reader audit.
import { expect, test, type Page } from '@playwright/test'

const ROUTES = ['', 'write', 'humanize', 'originality', 'analysis', 'compare', 'studio', 'paper', 'latex', 'profile', 'history', 'settings', 'privacy', 'validation', 'methodology', 'docs']

const PART = 'The rainfall sensor recorded readings in the garden bed during the season, and volunteers compared them with notes. '.repeat(5)
const DOCUMENT = ['Abstract', `We present a study of rainfall sensors. ${PART}`, 'Introduction', PART, PART, 'Methods', PART, PART, 'Results', PART, PART, 'Conclusion', PART].join('\n\n')

/** Text whose colour is too close to what is behind it (WCAG 2.2, 1.4.3). Disabled and hidden text is skipped. */
function lowContrast(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const rgba = (colour: string) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = colour
      canvas.fillRect(0, 0, 1, 1)
      return [...canvas.getImageData(0, 0, 1, 1).data].map((v, i) => (i === 3 ? v / 255 : v))
    }
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
    const behind = (el: Element | null): number[] => {
      if (!el) return rgba(getComputedStyle(document.body).backgroundColor)
      const colour = rgba(getComputedStyle(el).backgroundColor)
      return colour[3] === 1 ? colour : over(colour, behind(el.parentElement))
    }
    const light = (c: number[]) => [0.2126, 0.7152, 0.0722].reduce((n, w, i) => {
      const v = c[i] / 255
      return n + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    }, 0)
    const bad: string[] = []
    for (const el of document.querySelectorAll('body *')) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join(' ')
      const style = getComputedStyle(el)
      if (!text || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[disabled],[aria-disabled="true"],[aria-hidden="true"],.sr-only,option')) continue
      const background = behind(el)
      const a = light(over(rgba(style.color), background))
      const b = light(background)
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      const size = parseFloat(style.fontSize)
      const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
      if (ratio < needed - 0.05) bad.push(`${ratio.toFixed(2)} < ${needed}: ${text.slice(0, 50)}`)
    }
    return [...new Set(bad)]
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`text contrast, one main heading and no sideways scrolling at 320px (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    const problems: string[] = []
    for (const route of ROUTES) {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(`#/${route}`)
      await expect(page.locator('h1')).toHaveCount(1)
      await expect(page.locator('main')).toHaveCount(1)
      problems.push(...(await lowContrast(page)).map((p) => `/${route} ${p}`))
      await page.setViewportSize({ width: 320, height: 640 })
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (extra > 1) problems.push(`/${route} scrolls sideways by ${extra}px at 320px`)
    }
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(scheme === 'dark')
    expect(problems).toEqual([])
  })
}

test('the document measures show evidence, work by keyboard and compare with a saved version', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('#/paper')
  await page.getByTestId('paper-upload').setInputFiles({ name: 'rain.txt', mimeType: 'text/plain', buffer: Buffer.from(DOCUMENT) })
  await page.getByRole('button', { name: 'Analyse the whole document' }).click()
  await expect(page.getByTestId('paper-results')).toBeVisible({ timeout: 100_000 })

  await expect(page.getByTestId('coverage')).toContainText('5 sections')
  await expect(page.getByTestId('metric-writing-quality')).toContainText(/\d+\/100/)
  await expect(page.getByTestId('metric-argument-coherence')).toContainText(/\d+\/100/)
  await expect(page.getByTestId('metric-citation-integrity')).toContainText('Not assessed')
  await expect(page.getByTestId('metric-semantic-preservation')).toContainText('Not assessed')

  const how = page.getByTestId('metric-academic-structure').locator('summary')
  await how.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('metric-academic-structure')).toContainText('recognised parts')

  await page.getByTestId('versions').getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('Version saved')).toBeVisible()
  await page.getByRole('button', { name: 'Show change over saved versions' }).click()
  await expect(page.getByRole('columnheader', { name: /Version 1/ })).toBeVisible()
  await expect(page.getByText('No measure changed by 2 points or more.')).toBeVisible()
  expect(await lowContrast(page)).toEqual([])
  expect(errors).toEqual([])
})

test('keyboard focus is visible and every control has a name, on every page', async ({ page }) => {
  const problems: string[] = []
  for (const route of ROUTES) {
    await page.goto(`#/${route}`)
    await expect(page.locator('h1')).toHaveCount(1)
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab')
      const found = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return null
        // a visually hidden input shows its focus on the label around it
        const shown = el.closest('label') ?? el
        const visible = [el, shown].some((e) => {
          const s = getComputedStyle(e)
          return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
        })
        const labelled = (el.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join('')
        const name = el.getAttribute('aria-label') || labelled || [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent).join('') || el.textContent || el.getAttribute('title') || ''
        return { visible, name: name.trim(), what: el.outerHTML.slice(0, 90) }
      })
      if (!found) continue
      if (!found.visible) problems.push(`/${route} no visible focus: ${found.what}`)
      if (!found.name) problems.push(`/${route} no accessible name: ${found.what}`)
    }
  }
  expect([...new Set(problems)]).toEqual([])
})

test('text at 200% stays on screen, and reduced motion stops animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const problems: string[] = []
  for (const route of ROUTES) {
    await page.goto(`#/${route}`)
    await expect(page.locator('h1')).toHaveCount(1)
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    const result = await page.evaluate(() => ({
      extra: document.documentElement.scrollWidth - window.innerWidth,
      moving: document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 100).length,
    }))
    if (result.extra > 1) problems.push(`/${route} scrolls sideways by ${result.extra}px`)
    if (result.moving) problems.push(`/${route} has ${result.moving} running animations`)
  }
  expect(problems).toEqual([])
})

test('moving to another page announces it through the heading and title', async ({ page }) => {
  await page.goto('/#/')
  await page.getByRole('link', { name: 'Research paper analyzer' }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page).toHaveTitle(/Research paper.*Verity/)
})
