// Phases 3, 11, 12 and 13 of the validation programme. Measurements are printed with a MEASURE prefix
// and copied into docs/validation/TEST_EXECUTION_LEDGER.md.
import { expect, test, type Page } from '@playwright/test'
import { Document, FootnoteReferenceRun, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx'

const upload = (page: Page, name: string, buffer: Buffer) => page.getByTestId('paper-upload').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })

/** Analyse, save the version and read back exactly what the app extracted. */
async function extracted(page: Page, name: string, buffer: Buffer) {
  await page.goto('#/paper')
  await page.reload()
  await upload(page, name, buffer)
  await page.getByLabel('Similarity check').uncheck()
  await page.getByRole('button', { name: 'Analyse the whole document' }).click()
  await expect(page.getByTestId('paper-results')).toBeVisible({ timeout: 90_000 })
  await page.getByTestId('versions').getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('Version saved')).toBeVisible()
  return page.evaluate(
    (file) =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('verity-versions')
        open.onsuccess = () => {
          const all = open.result.transaction('versions').objectStore('versions').getAll()
          all.onsuccess = () => {
            const version = all.result.filter((v) => v.paper.name === file).pop()
            resolve([...version.paper.sections.map((s: { title: string }) => s.title), ...version.paper.blocks.map((b: { text: string }) => b.text)].join('\n'))
          }
        }
      }),
    name,
  )
}

const words = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
function coverage(expected: string, got: string) {
  const have = new Set(words(got))
  const want = words(expected)
  return { share: want.filter((w) => have.has(w)).length / want.length, missing: [...new Set(want.filter((w) => !have.has(w)))] }
}

const PARTS = {
  body: 'The efficient classifier offered different findings for every field office, and the fluid flow stayed stable.',
  unicode: 'Müller and Łukasz measured the naïve façade at 25 °C with α and β coefficients.',
  multilingual: 'Les résultats étaient cohérents. Die Ergebnisse waren stabil. Matokeo yalikuwa thabiti.',
  cyrillic: 'Результаты совпали во всех опытах.',
  table: 'Condition Accuracy Baseline 71.4 Proposed 83.9',
  caption: 'Figure 1. Daily rainfall in both garden beds.',
  footnote: 'Volunteers were recruited through the allotment newsletter.',
  reference: '[1] A. Writer, Rainfall in small gardens, 2020.',
}

async function wordFile() {
  const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] })
  const doc = new Document({
    footnotes: { 1: { children: [new Paragraph(PARTS.footnote)] } },
    sections: [{ children: [
      new Paragraph({ text: 'Results', heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun(PARTS.body), new FootnoteReferenceRun(1)] }),
      new Paragraph(PARTS.unicode),
      new Paragraph(PARTS.multilingual),
      new Paragraph(PARTS.cyrillic),
      new Table({ rows: [new TableRow({ children: [cell('Condition'), cell('Accuracy')] }), new TableRow({ children: [cell('Baseline'), cell('71.4')] }), new TableRow({ children: [cell('Proposed'), cell('83.9')] })] }),
      new Paragraph(PARTS.caption),
      new Paragraph({ text: 'References', heading: HeadingLevel.HEADING_1 }),
      new Paragraph(PARTS.reference),
    ] }],
  })
  return Packer.toBuffer(doc)
}

async function pdfFile(page: Page) {
  const sheet = await page.context().newPage()
  await sheet.setContent(`<meta charset="utf-8"><style>body{font:12px "Times New Roman",serif} .two{column-count:2} td{border:1px solid;padding:4px}</style>
    <h2>Results</h2><div class="two"><p>${PARTS.body}</p><p>${PARTS.unicode}</p><p>${PARTS.multilingual}</p><p>${PARTS.cyrillic}</p></div>
    <table><tr><td>Condition</td><td>Accuracy</td></tr><tr><td>Baseline</td><td>71.4</td></tr><tr><td>Proposed</td><td>83.9</td></tr></table>
    <p>${PARTS.caption}</p><p><small>${PARTS.footnote}</small></p><h2>References</h2><p>${PARTS.reference}</p>`)
  const buffer = await sheet.pdf({ format: 'A4' })
  await sheet.close()
  return buffer
}

test('phase 3: what is extracted from Word and PDF files', async ({ page }) => {
  await page.goto('#/paper')
  for (const [name, buffer] of [['parts.docx', await wordFile()], ['parts.pdf', await pdfFile(page)]] as const) {
    const text = await extracted(page, name, buffer)
    for (const [part, expected] of Object.entries(PARTS)) {
      const found = coverage(expected, text)
      console.log(`MEASURE extraction ${name} ${part} ${found.share.toFixed(2)} ${found.missing.join(' ')}`)
      expect.soft(found.share, `${name} ${part}`).toBeGreaterThanOrEqual(0.9)
    }
  }
})

test('phase 3: a scanned page is reported as having no text', async ({ page }) => {
  await page.goto('#/paper')
  const sheet = await page.context().newPage()
  await sheet.setContent('<canvas id="c" width="600" height="200"></canvas><script>const x=c.getContext("2d");x.font="30px serif";x.fillText("This is a picture of text",20,100)</script>')
  const buffer = await sheet.pdf({ format: 'A4' })
  await sheet.close()
  await upload(page, 'scan.pdf', buffer)
  await expect(page.getByRole('alert').or(page.getByText(/No readable text/)).first()).toBeVisible()
})

test('phase 11: reading time for long documents', async ({ page }) => {
  await page.goto('#/paper')
  const sentence = 'The second bed received the same amount of water as the first bed during the whole week. '
  for (const count of [2_000, 20_000, 100_000]) {
    const paragraph = sentence.repeat(10)
    const text = `Results\n\n${Array.from({ length: Math.ceil(count / 180) }, (_, i) => `Week ${i}. ${paragraph}`).join('\n\n')}`
    await page.reload()
    const start = Date.now()
    await upload(page, `long-${count}.txt`, Buffer.from(text))
    await expect(page.getByRole('heading', { name: `long-${count}.txt` })).toBeVisible({ timeout: 90_000 })
    console.log(`MEASURE read ${count} words ${Date.now() - start} ms`)
  }
})

test('phase 12: markup in a document is shown as text and never runs', async ({ page }) => {
  await page.goto('#/paper')
  const hostile = '<img src=x onerror="window.__ran=1"> <script>window.__ran=2</script> We compared both garden beds during the spring season and kept careful notes [1].'
  const text = await extracted(page, 'hostile.txt', Buffer.from(`Results\n\n${hostile}`))
  expect(text).toContain('<script>')
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined()
})

const ROUTES = ['', 'write', 'paper', 'latex', 'humanize', 'originality', 'analysis', 'compare', 'profile', 'history', 'settings', 'methodology', 'privacy', 'docs', 'validation']

test('phase 13: every page fits a phone, names its controls and works by keyboard', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const [width, height] of [[375, 812], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    for (const route of ROUTES) {
      await page.goto(`#/${route}`)
      await expect(page.locator('h1').first()).toBeVisible()
      const problems = await page.evaluate(() => {
        const out: string[] = []
        const visible = (el: Element) => (el as HTMLElement).checkVisibility({ visibilityProperty: true })
        for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea')) {
          if (!visible(el)) continue
          const field = el as HTMLInputElement
          const name = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.textContent?.trim() || field.labels?.[0]?.textContent?.trim() || field.placeholder
          if (!name) out.push(`unnamed ${el.outerHTML.slice(0, 90)}`)
        }
        for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt')) out.push(`image without alt ${img.src.slice(-30)}`)
        const spill = document.documentElement.scrollWidth - window.innerWidth
        if (spill > 1) out.push(`page scrolls sideways by ${spill}px`)
        return out
      })
      expect.soft(problems, `${width}px /${route}`).toEqual([])
    }
  }
  await page.goto('#/paper')
  const reached = new Set<string>()
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab')
    reached.add(await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.textContent?.trim().slice(0, 30)}`))
  }
  console.log(`MEASURE keyboard stops ${reached.size}`)
  expect(reached.size).toBeGreaterThan(8)
  expect(errors).toEqual([])
})
