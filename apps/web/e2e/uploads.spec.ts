import { expect, test, type Page } from '@playwright/test'
import { Document, HeadingLevel, Packer, Paragraph } from 'docx'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import mammoth from 'mammoth'

const BODY = 'We measured rainfall in two garden beds during spring and compared the readings with handwritten notes kept by volunteers.'

async function word() {
  const doc = new Document({
    sections: [{ children: [
      new Paragraph({ text: 'Abstract', heading: HeadingLevel.HEADING_1 }),
      new Paragraph('The sensor improved accuracy by 12.5% in spring.'),
      new Paragraph({ text: 'Methods', heading: HeadingLevel.HEADING_1 }),
      new Paragraph(BODY),
    ] }],
  })
  return Packer.toBuffer(doc)
}

async function project() {
  const zip = new JSZip()
  zip.file('paper/main.tex', '\\documentclass{article}\\begin{document}\n\\input{sections/intro}\n\\input{sections/results}\n\\bibliography{refs}\\end{document}\n')
  zip.file('paper/sections/intro.tex', `\\section{Introduction}\n${BODY}~\\cite{smith2020}.\n`)
  zip.file('paper/sections/results.tex', '\\section{Results}\nThe error fell by 12.5\\% as in $y = 2x$~\\cite{missing2021}.\n')
  zip.file('paper/refs.bib', '@article{smith2020, title={Rain}, author={Smith, A}, year={2020}}\n')
  return zip.generateAsync({ type: 'nodebuffer' })
}

const upload = (page: Page, name: string, buffer: Buffer) => page.getByTestId('paper-upload').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })

async function analyse(page: Page) {
  await page.getByLabel('Similarity check').uncheck()
  await page.getByRole('button', { name: 'Analyse the whole document' }).click()
  await expect(page.getByTestId('paper-results')).toBeVisible({ timeout: 90_000 })
}

test('a Word document is read with its headings and its reports open', async ({ page }) => {
  await page.goto('#/paper')
  await upload(page, 'garden.docx', await word())
  await expect(page.getByText('Word: ')).toContainText('2 sections')
  await analyse(page)
  for (const format of ['Word', 'PDF']) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: format, exact: true }).first().click()])
    const bytes = readFileSync(await file.path())
    if (format === 'Word') expect((await mammoth.extractRawText({ buffer: bytes })).value).toContain('garden.docx')
    else expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    if (process.env.KEEP_REPORTS) await file.saveAs(`${process.env.KEEP_REPORTS}/report.${format === 'PDF' ? 'pdf' : 'docx'}`)
  }
})

test('a multi-file LaTeX ZIP is read in order with its bibliography', async ({ page }) => {
  await page.goto('#/paper')
  await upload(page, 'project.zip', await project())
  await expect(page.getByText('LaTeX project (ZIP): ')).toBeVisible()
  await analyse(page)
  const results = page.getByTestId('paper-results')
  await expect(results).toContainText('missing2021')
  await expect(results).not.toContainText('smith2020 is not')

  await page.goto('#/latex')
  await page.getByTestId('latex-upload').setInputFiles({ name: 'project.zip', mimeType: 'application/zip', buffer: await project() })
  await expect(page.getByTestId('latex-protected')).toContainText('Citation keys protected')
})

test('a file dropped on the upload area is read', async ({ page }) => {
  await page.goto('#/paper')
  const data = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([`Abstract\n\n${text}\n`], 'dropped.txt', { type: 'text/plain' }))
    return transfer
  }, BODY)
  await page.getByText('Or drop it here').dispatchEvent('drop', { dataTransfer: data })
  await expect(page.getByRole('heading', { name: 'dropped.txt' })).toBeVisible()
})

test('broken and unsupported files are explained, and the page keeps working', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('#/paper')
  const empty = await new JSZip().file('notes.txt', 'no tex here').generateAsync({ type: 'nodebuffer' })
  const cases: [string, Buffer][] = [
    ['broken.docx', Buffer.from('PK\u0003\u0004 this is not really a Word file')],
    ['broken.pdf', Buffer.from('%PDF-1.7 truncated')],
    ['nothing.zip', empty],
    ['image.png', Buffer.from('\x89PNG....')],
    ['blank.txt', Buffer.from('   \n')],
  ]
  for (const [name, buffer] of cases) {
    await upload(page, name, buffer)
    await expect(page.getByRole('alert').or(page.getByText('No readable text')).first(), name).toBeVisible()
    await expect(page.getByRole('button', { name: 'Analyse the whole document' }), name).toHaveCount(0)
    if (/^broken/.test(name)) await expect(page.getByRole('alert'), name).toContainText('could not be read')
  }
  await upload(page, 'good.txt', Buffer.from(BODY))
  await expect(page.getByRole('heading', { name: 'good.txt' })).toBeVisible()
  expect(errors).toEqual([])
})
