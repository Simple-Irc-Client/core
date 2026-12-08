import { test, expect, type Page } from '@playwright/test';

/** Another site's page with the client in an iframe, as a site owner puts it on their page */
const embed = async (page: Page, baseURL: string | undefined, query = ''): Promise<void> => {
  await page.setContent(`<body style="background: #fff"><iframe src="${new URL(`/${query}`, baseURL).href}" width="800" height="600"></iframe></body>`);
};

const wizardIn = (page: Page) => page.frameLocator('iframe').locator('[data-background]');

test.describe('Wizard on another site\'s page', () => {
  test('uses the theme\'s plain background instead of the gradient', async ({ page, baseURL }) => {
    await embed(page, baseURL);

    await expect(wizardIn(page)).toHaveAttribute('data-background', 'plain');
    await expect(page.frameLocator('iframe').getByRole('button', { name: 'Next' })).toBeVisible();
  });

  test('lets the page underneath show through with background=none', async ({ page, baseURL }) => {
    await embed(page, baseURL, '?background=none');

    await expect(wizardIn(page)).toHaveAttribute('data-background', 'transparent');
    const bodyBackground = await wizardIn(page).evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBackground).toBe('rgba(0, 0, 0, 0)');
  });

  test('keeps the gradient on the client\'s own page', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('[data-background]')).toHaveAttribute('data-background', 'gradient');
  });
});
