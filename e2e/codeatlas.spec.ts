import { expect, test } from '@playwright/test'

test('loads the sample project and developer views', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/CodeAtlas-App/')
  await page.getByRole('button', { name: 'Try sample project' }).click()

  await expect(page.getByRole('heading', { name: 'CodeAtlas Sample' })).toBeVisible()
  await expect(page.locator('.project-stats')).toContainText('files')
  await expect(page.locator('.project-stats')).toContainText('dependencies')

  const closeGuide = page.getByRole('button', { name: 'Close guide' })
  if (await closeGuide.isVisible().catch(() => false)) await closeGuide.click()

  await page.getByRole('button', { name: 'Dependencies & Impact' }).click()
  await expect(page.getByRole('heading', { name: 'Dependencies & Impact' })).toBeVisible()

  await page.getByRole('button', { name: 'TODOs & Work' }).click()
  await expect(page.getByRole('heading', { name: 'TODOs & Work' })).toBeVisible()

  await page.getByRole('button', { name: 'Test Explorer' }).click()
  await expect(page.getByRole('heading', { name: 'Test Explorer', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Project test commands' }).locator('..')).toContainText('1 detected')
  await expect(page.getByText('npm test', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy npm test' })).toBeVisible()

  await page.getByRole('button', { name: 'Health & Security' }).click()
  await expect(page.getByRole('button', { name: /Set up AI to review all findings/ })).toBeEnabled()
})

test('opens and closes the onboarding guide with keyboard', async ({ page }) => {
  await page.goto('/CodeAtlas-App/')
  await page.getByRole('button', { name: 'Open onboarding guide' }).click()
  await expect(page.getByRole('dialog', { name: 'Start with a local project' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Start with a local project' })).not.toBeVisible()
})

test('shows mobile navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/CodeAtlas-App/')
  await page.locator('.mobile-menu').click()
  await expect(page.locator('.navrail.open')).toBeVisible()
})
