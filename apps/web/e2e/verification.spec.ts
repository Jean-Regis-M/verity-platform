import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const V1 = `Abstract

We propose a low-cost method that improves the accuracy of garden measurements by 12.5% in spring.

Introduction

It is important to note that the the sensor is able to record rainfall in order to help growers. Due to the fact that readings are taken by hand, a large number of errors may occur during the season.

Method

We placed one sensor near the shed and another by the path, and we compared both with the notes that two volunteers wrote each evening.
`

const V2 = V1.replace('It is important to note that the the sensor is able to record rainfall in order to', 'The sensor can record rainfall to').replace(
  'Due to the fact that readings are taken by hand, a large number of errors',
  'Because readings are taken by hand, many errors',
)

async function analyse(page: Page, name: string, text: string) {
  await page.getByTestId('paper-upload').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await page.getByRole('button', { name: 'Analyse the whole document' }).click()
  await expect(page.getByTestId('paper-results')).toBeVisible({ timeout: 90_000 })
}

test('a saved version is verified against its revision, survives a reload and can be deleted', async ({ page }) => {
  await page.goto('#/paper')
  await analyse(page, 'draft.txt', V1)
  const panel = page.getByTestId('versions')
  await panel.getByRole('button', { name: 'Save this version' }).click()
  await expect(panel.getByRole('button', { name: 'Version saved' })).toBeDisabled()

  // a new visit: the version is still there before any file is chosen
  await page.reload()
  await expect(page.getByTestId('versions')).toContainText('Saved versions (1)')

  await analyse(page, 'revised.txt', V2)
  const result = page.getByTestId('verification')
  await expect(result).toContainText('Verified improvement')
  await expect(result.getByRole('row', { name: /Grammar alerts/ })).toContainText('better')
  await expect(result.getByRole('row', { name: /Writing alerts/ })).toContainText('better')
  await expect(result).toContainText('not evidence about authorship')
  if (process.env.SCREENSHOTS) {
    await panel.evaluate((e) => e.scrollIntoView())
    await page.screenshot({ path: '../../docs/screenshots/revision-verification.png' })
  }

  for (const format of ['PDF', 'Word', 'Web page', 'JSON']) {
    const [file] = await Promise.all([page.waitForEvent('download'), result.getByRole('button', { name: format, exact: true }).click()])
    const bytes = readFileSync(await file.path())
    expect(bytes.length, format).toBeGreaterThan(500)
    if (format === 'Web page') expect(bytes.toString()).toContain('Verified improvement')
    if (format === 'JSON') expect(JSON.parse(bytes.toString()).later.number).toBe(2)
    if (format === 'PDF' && process.env.KEEP_REPORTS) await file.saveAs(`${process.env.KEEP_REPORTS}/verification.pdf`)
  }

  await panel.getByRole('button', { name: 'Save as a revision of draft.txt' }).click()
  await expect(panel).toContainText('Saved versions (2)')
  await expect(result).toContainText('Verified improvement')
  await panel.getByText('Saved versions (2)').click()
  await expect(panel).toContainText('Version 2')

  page.once('dialog', (d) => d.accept())
  await panel.getByRole('button', { name: 'Delete' }).click()
  await expect(panel).not.toContainText('Saved versions (')
})

test('unchanged and worse uploads are not called improvements, and Delete all removes versions', async ({ page }) => {
  await page.goto('#/paper')
  await analyse(page, 'draft.txt', V2)
  const panel = page.getByTestId('versions')
  await panel.getByRole('button', { name: 'Save this version' }).click()
  await expect(panel.getByRole('button', { name: 'Version saved' })).toBeVisible()

  await analyse(page, 'same.txt', V2)
  await expect(page.getByTestId('verification')).toContainText('No material improvement detected')
  await analyse(page, 'worse.txt', V1)
  await expect(page.getByTestId('verification')).toContainText('Regression detected')

  await page.goto('#/settings')
  await page.getByRole('button', { name: 'Delete all' }).click()
  await page.waitForTimeout(1500)
  await page.goto('#/paper')
  await expect(page.getByText('No document yet')).toBeVisible()
  await expect(page.getByTestId('versions')).toHaveCount(0)
})
