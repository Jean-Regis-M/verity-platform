/** Captures the README screenshots from the running product. Run with SCREENSHOTS=1. */
import { expect, test, type Page } from '@playwright/test'

test.skip(!process.env.SCREENSHOTS, 'only on request')
test.use({ viewport: { width: 1360, height: 860 } })

const PASSAGE = 'Plagiarism is the fraudulent representation of another person\'s language, thoughts, ideas, or expressions as one\'s own original work.'
const DRAFT =
  'It is important to note that in order to utilize the reading room, students must register at the desk. Furthermore, the librarian is able to help with referencing (Smith, 2020). ' +
  'Furthermore, this sentance has a speling mistake. The committee met on Tuesday to review the proposal for the new library, and several members raised concerns about the budget, which had grown by nearly a third since the spring. ' +
  PASSAGE + ' Nobody seemed happy with the delay, but the chair pointed out that a rushed decision would be worse. The next meeting is planned for early March, when the revised drawings should be ready.'

const PAPER = String.raw`\documentclass{article}
\begin{document}
\begin{abstract}
We propose a low-cost method that improves the accuracy of garden measurements by 12.5\% in spring.
\end{abstract}
\section{Introduction}
It is important to note that the the sensor is able to record rainfall in order to help growers~\cite{smith2020}. Due to the fact that readings are taken by hand, a large number of errors may occur during the season, and the differences between beds were small at first. Growers in our area keep handwritten notes, which are often incomplete after a busy week. A cheap device that records the same values every hour could give them a steadier picture of each bed. We placed one sensor near the shed and another by the path, and we compared both with the notes that two volunteers wrote each evening. The volunteers did not see the sensor readings until the season ended, so their notes were made without that help.
\section{Results}
We find that the sensor improves accuracy by 11\% over manual notes. ${PASSAGE} See Table~\ref{tab:missing}.
\end{document}`

const shot = async (page: Page, name: string) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `../../docs/screenshots/${name}.png` })
}

test('screenshots', async ({ page }) => {
  const show = (testId: string) =>
    page.getByTestId(testId).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 24))

  await page.goto('')
  await page.getByRole('textbox', { name: 'Your text' }).fill(DRAFT)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await shot(page, 'landing')
  await page.getByRole('button', { name: 'Clear' }).click()

  await page.goto('#/write')
  await page.getByRole('textbox', { name: 'Document editor' }).click()
  await page.keyboard.insertText(DRAFT)
  await expect(page.getByTestId('grammar-list').getByText('Spelling', { exact: true }).first()).toBeVisible()
  await shot(page, 'writing-workspace')

  await page.goto('#/humanize')
  await page.getByRole('button', { name: 'Analyse and rewrite' }).click()
  await expect(page.getByTestId('changes')).toBeVisible()
  await page.getByRole('button', { name: 'Accept all' }).click()
  await show('original')
  await page.mouse.wheel(0, -90)
  await shot(page, 'humanizer')

  await page.goto('#/originality')
  await page.getByRole('button', { name: 'Check for plagiarism' }).click()
  await expect(page.getByTestId('matches')).toContainText('Source text')
  await show('similarity-summary')
  await shot(page, 'originality')

  await page.goto('#/analysis')
  await page.getByRole('button', { name: 'Detect AI content' }).click()
  await expect(page.getByTestId('detection')).toContainText('Writing-style statistics')
  await show('detection')
  await shot(page, 'ai-analysis')

  await page.goto('#/methodology')
  await shot(page, 'methodology')

  await page.goto('#/paper')
  await page.getByText('Paste the document instead').click()
  await page.getByRole('textbox', { name: 'Paste the document' }).fill(PAPER)
  await page.getByRole('button', { name: 'Read pasted text' }).click()
  await page.getByRole('button', { name: 'Analyse the whole document' }).click()
  await expect(page.getByTestId('paper-results')).toBeVisible()
  await show('paper-results')
  await shot(page, 'paper-analyzer')
  await page.getByTestId('revision').getByRole('button', { name: 'Suggest revisions' }).click()
  await expect(page.getByTestId('revised-paper')).toBeVisible()
  await page.getByTestId('revision').getByRole('heading', { name: 'Revise the writing' }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 36))
  await shot(page, 'revision')

  await page.goto('#/latex')
  await page.getByRole('button', { name: 'Use a sample' }).click()
  await page.getByRole('button', { name: 'Humanize the prose' }).click()
  await expect(page.getByRole('textbox', { name: 'Revised source' })).toBeVisible()
  await show('latex-protected')
  await shot(page, 'latex-workspace')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('#/write')
  await shot(page, 'mobile')
})
