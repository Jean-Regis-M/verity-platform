import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const BODY =
  'Plagiarism is the fraudulent representation of another person\'s language, thoughts, ideas, or expressions as one\'s own original work. ' +
  'It is important to note that the the model is able to estimate $\\hat{y} = \\beta x$ in order to reduce error~\\cite{smith2020,missing}. ' +
  'We collected data from a small garden over several weeks and recorded how the weather changed the growth of each plant in the beds near the shed. ' +
  'Each evening two of us wrote down the height of the plants, the rainfall and the temperature, and compared the notes at the end of the week. ' +
  'The differences between beds were small at first and became clearer after the third week of measurements in late spring.'
const TEX = `\\documentclass{article}
\\title{Garden Study}
\\begin{document}
\\begin{abstract}
We study a small garden and describe what we measured there during one spring.
\\end{abstract}
\\section{Introduction}
${BODY}

\\begin{equation}\\label{eq:one}
y = \\beta x
\\end{equation}
See Equation~\\ref{eq:two}.
\\end{document}
`
const BIB = '@article{smith2020, title={Measuring gardens}, author={Smith, A}, year={2020}}'

function watch(page: Page) {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

async function downloaded(page: Page, button: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button, exact: true }).click()])
  return { name: file.suggestedFilename(), data: readFileSync(await file.path()) }
}

test('a LaTeX paper is analysed section by section and every report format downloads', async ({ page }) => {
  const errors = watch(page)
  await page.goto('#/paper')
  await page.getByTestId('paper-upload').setInputFiles([
    { name: 'garden.tex', mimeType: 'application/x-tex', buffer: Buffer.from(TEX) },
    { name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) },
  ])
  await expect(page.getByRole('heading', { name: 'garden.tex' })).toBeVisible()
  await page.getByRole('button', { name: 'Analyse the whole document' }).click()
  const results = page.getByTestId('paper-results')
  await expect(results).toBeVisible({ timeout: 100_000 })
  await expect(results).toContainText('\\cite{missing} has no entry')
  await expect(results).toContainText('\\ref{eq:two}')
  await expect(results.getByRole('cell', { name: 'Introduction' })).toBeVisible()

  const pdf = await downloaded(page, 'PDF')
  expect(pdf.data.subarray(0, 5).toString()).toBe('%PDF-')
  const word = await downloaded(page, 'Word')
  expect(word.data.subarray(0, 2).toString()).toBe('PK')
  const json = JSON.parse((await downloaded(page, 'JSON')).data.toString())
  expect(json.findings.length).toBeGreaterThan(0)
  expect(json.unprocessed).toEqual([])
  expect(json.findings.some((f: { category: string }) => f.category === 'similarity')).toBe(true)
  expect((await downloaded(page, 'CSV')).data.toString()).toContain('"id","section"')
  expect((await downloaded(page, 'Web page')).data.toString()).toContain(json.reportId)

  // revision: blocked and accepted changes, rejection, and the downloads
  const revision = page.getByTestId('revision')
  await expect(revision).toContainText('What the paper says it contributes')
  await revision.getByRole('button', { name: 'Suggest revisions' }).click()
  const revised = page.getByTestId('revised-paper')
  await expect(revised).toBeVisible()
  await expect(revised).not.toContainText('the the model')
  await revision.getByRole('button', { name: 'Reject section' }).first().click()
  await revision.getByRole('button', { name: 'Accept section' }).first().click()
  const [editorial] = await Promise.all([page.waitForEvent('download'), revision.getByRole('button', { name: 'JSON' }).click()])
  expect(JSON.parse(readFileSync(await editorial.path(), 'utf8')).proposals.length).toBeGreaterThan(0)
  const [tex] = await Promise.all([page.waitForEvent('download'), revision.getByRole('button', { name: 'LaTeX' }).click()])
  const revisedTex = readFileSync(await tex.path(), 'utf8')
  expect(revisedTex).toContain('~\\cite{smith2020,missing}')
  expect(revisedTex).not.toContain('the the model')

  // the PDF we made can be read again, and its text carries the findings
  await page.getByTestId('paper-upload').setInputFiles({ name: pdf.name, mimeType: 'application/pdf', buffer: pdf.data })
  await expect(page.getByRole('heading', { name: pdf.name })).toBeVisible()
  await expect(page.getByText(/^PDF: [\d,]+ words/)).toBeVisible()
  expect(errors).toEqual([])
})

test('the LaTeX workspace improves prose and keeps protected syntax', async ({ page }) => {
  const errors = watch(page)
  await page.goto('#/latex')
  await page.getByRole('textbox', { name: 'LaTeX source' }).fill(TEX)
  await expect(page.getByTestId('latex-protected')).toContainText('Equations protected')
  await page.getByRole('button', { name: 'Humanize the prose' }).click()
  const revised = page.getByRole('textbox', { name: 'Revised source' })
  await expect(revised).toBeVisible()
  const source = await revised.inputValue()
  expect(source).not.toBe(TEX)
  for (const kept of ['$\\hat{y} = \\beta x$', '~\\cite{smith2020,missing}', '\\begin{equation}\\label{eq:one}', '\\ref{eq:two}']) expect(source).toContain(kept)
  expect(source).not.toContain('the the model')
  const file = await downloaded(page, 'Download .tex')
  expect(file.data.toString()).toBe(source)
  expect(errors).toEqual([])
})
