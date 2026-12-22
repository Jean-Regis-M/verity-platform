import { expect, test, type Page } from '@playwright/test'

const DRAFT =
  'It is important to note that in order to utilize the tool, you must read the guide. Furthermore, the tool is able to help (Smith, 2020). Furthermore, this sentance has a speling mistake. ' +
  'Plagiarism is the fraudulent representation of another person\'s language, thoughts, ideas, or expressions as one\'s own original work. ' +
  'My own notes continue here with several more words about the garden, the weather, the bicycles in the shed, and the long walk home after the evening class that we attended together last week in the town.'

function watch(page: Page) {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Document editor' })

async function write(page: Page, text = DRAFT) {
  await page.goto('#/write')
  await editor(page).click()
  await page.keyboard.insertText(text)
  await expect(page.getByTestId('counts')).toContainText('words')
}

test('full journey: write, correct, analyse, check originality, rewrite, export', async ({ page }) => {
  const errors = watch(page)
  await page.goto('')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Check your writing')
  await page.getByRole('link', { name: 'Open the full editor' }).click()

  await write(page)
  const list = page.getByTestId('grammar-list')
  await expect(list.getByText('Spelling', { exact: true }).first()).toBeVisible()
  await list.getByRole('button', { name: 'spelling', exact: true }).first().click()
  await expect(editor(page)).toContainText('spelling mistake')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(editor(page)).toContainText('speling mistake')
  await page.getByRole('button', { name: 'Redo' }).click()

  await page.getByRole('tab', { name: 'Style and clarity' }).click()
  await page.getByRole('button', { name: 'Analyse style and readability' }).click()
  await expect(page.getByText('Words per sentence')).toBeVisible()

  await page.goto('#/analysis')
  await page.getByRole('button', { name: 'Detect AI content' }).click()
  await expect(page.getByTestId('detection')).toContainText('Writing-style statistics')

  await page.goto('#/originality')
  await page.getByLabel(/Search public sources/).uncheck()
  await page.getByRole('button', { name: 'Add text' }).click()
  await page.getByLabel('Reference title').fill('My source')
  await page.getByLabel('Reference text').fill('Plagiarism is the fraudulent representation of another person\'s language, thoughts, ideas, or expressions as one\'s own original work.')
  await page.getByRole('button', { name: 'Check for plagiarism' }).click()
  await expect(page.getByTestId('matches')).toContainText('Identical wording, no attribution')
  await page.getByTestId('matches').getByRole('button', { name: 'Quote and cite' }).first().click()
  await expect(page.getByText(/Added \(/)).toBeVisible()

  await page.goto('#/humanize')
  await page.getByRole('button', { name: 'Analyse and rewrite' }).click()
  await expect(page.getByTestId('changes')).toContainText('can be said as')
  await page.getByRole('button', { name: 'Accept all' }).click()
  await expect(page.getByTestId('revised')).toContainText('(Smith, 2020)')
  await expect(page.getByTestId('verdict')).not.toContainText('Meaning at risk')
  await page.getByRole('button', { name: 'Apply accepted changes to document' }).click()
  await expect(page.getByText(/changes applied/)).toBeVisible()

  await page.goto('#/write')
  await expect(editor(page)).not.toContainText('It is important to note')
  const download = page.waitForEvent('download')
  await page.getByLabel('Export document').selectOption('docx')
  expect((await download).suggestedFilename()).toMatch(/\.docx$/)

  await page.goto('#/history')
  await expect(page.getByRole('button', { name: 'Restore' }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('compare, profile and information pages work', async ({ page }) => {
  const errors = watch(page)
  await page.goto('#/compare')
  const shared = 'The committee met on Tuesday to decide whether the old library building should be restored.'
  await page.getByLabel('Document A').fill(shared + ' It rained.')
  await page.getByLabel('Document B').fill('Minutes. ' + shared)
  await page.getByRole('button', { name: 'Compare documents' }).click()
  await expect(page.getByTestId('comparison')).toContainText('exact')

  await page.goto('#/profile')
  await page.getByLabel(/Writing samples/).fill('We measured the sensor and logged every reading carefully. '.repeat(30))
  await page.getByRole('button', { name: 'Create profile' }).click()
  await expect(page.getByText('Your profile')).toBeVisible()
  await page.getByRole('button', { name: 'Delete profile' }).click()
  await expect(page.getByText('No profile')).toBeVisible()

  for (const [route, heading] of [['methodology', 'Methodology and limitations'], ['privacy', 'Privacy'], ['docs', 'Documentation'], ['settings', 'Settings']]) {
    await page.goto(`#/${route}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
  }
  expect(errors).toEqual([])
})

test('server failure is explained and grammar keeps working', async ({ page }) => {
  await page.route('**/v1/**', (route) => route.abort())
  await write(page, 'This sentance is short.')
  await expect(page.getByTestId('grammar-list').getByText('Spelling', { exact: true }).first()).toBeVisible()
  await page.goto('#/humanize')
  await page.getByRole('button', { name: 'Analyse and rewrite' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not reach the VERITY server')
})

test('mobile layout has a working menu and no sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  for (const route of ['', '#/write', '#/originality', '#/humanize', '#/methodology']) {
    await page.goto(route)
    await expect(page.getByRole('main')).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  }
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Grammar and style' }).click()
  await expect(editor(page)).toBeVisible()
})

test('paste on the home page, run a check, copy and download the report', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors = watch(page)
  await page.goto('')
  await page.getByLabel('Your text').fill(DRAFT)
  await page.getByRole('button', { name: 'Detect AI content' }).click()
  await expect(page.getByTestId('detection')).toContainText('Writing-style statistics')

  for (const [button, pattern] of [['Download Word', /verity-ai-report.*\.docx$/], ['Download web page', /verity-ai-report.*\.html$/]] as const) {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: button }).click()
    expect((await download).suggestedFilename()).toMatch(pattern)
  }

  await page.getByRole('button', { name: 'Copy text' }).click()
  await expect(page.getByText('Copied')).toBeVisible()
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '')).toBe(DRAFT)

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plagiarism checker' }).click()
  await page.getByLabel(/Search public sources/).uncheck()
  await page.getByRole('button', { name: 'Check for plagiarism' }).click()
  await expect(page.getByTestId('matches')).toContainText('Source text')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download Word' }).click()
  expect((await download).suggestedFilename()).toMatch(/verity-plagiarism-report.*\.docx$/)

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Humanizer' }).click()
  await page.getByRole('button', { name: 'Analyse and rewrite' }).click()
  await page.getByRole('button', { name: 'Accept all' }).click()
  await page.getByRole('button', { name: 'Copy improved text' }).first().click()
  await expect(page.getByText('Copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('(Smith, 2020)')

  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByTestId('file-upload').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('A short note read from a file.') })
  await expect(page.getByLabel('Text to improve')).toHaveValue('A short note read from a file.')
  expect(errors).toEqual([])
})

test('text typed outside the editor opens in the editor', async ({ page }) => {
  const errors = watch(page)
  await page.goto('')
  await page.getByLabel('Your text').fill('A sentence typed on the home page.')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Grammar and style' }).click()
  await expect(page.getByRole('textbox', { name: 'Document editor' })).toContainText('typed on the home page')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plagiarism checker' }).click()
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Grammar and style' }).click()
  await expect(page.getByRole('textbox', { name: 'Document editor' })).toBeVisible()
  expect(errors).toEqual([])
})
