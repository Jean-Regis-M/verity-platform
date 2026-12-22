/** Captures the README screenshots from the running product. Run with SCREENSHOTS=1. */
import { expect, test, type Page } from '@playwright/test'

test.skip(!process.env.SCREENSHOTS, 'only on request')
test.use({ viewport: { width: 1360, height: 860 } })

const PASSAGE = 'Plagiarism is the fraudulent representation of another person\'s language, thoughts, ideas, or expressions as one\'s own original work.'
const DRAFT =
  'It is important to note that in order to utilize the reading room, students must register at the desk. Furthermore, the librarian is able to help with referencing (Smith, 2020). ' +
  'Furthermore, this sentance has a speling mistake. The committee met on Tuesday to review the proposal for the new library, and several members raised concerns about the budget, which had grown by nearly a third since the spring. ' +
  PASSAGE + ' Nobody seemed happy with the delay, but the chair pointed out that a rushed decision would be worse. The next meeting is planned for early March, when the revised drawings should be ready.'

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

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('#/write')
  await shot(page, 'mobile')
})
