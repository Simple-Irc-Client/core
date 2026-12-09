import { test, expect } from '@playwright/test';
import { connectViaWizard, testTag } from '../helpers';

test.describe('User menu', () => {
  test('offers Connect behind the gear once the user has quit', async ({ page }, testInfo) => {
    await page.goto('/');
    await connectViaWizard(page, `menu-${testTag(testInfo)}`, { channels: [] });

    await page.locator('#message-input').fill('/quit');
    await page.locator('#message-input').press('Enter');
    await expect(page.getByText('Not connected to server').first()).toBeVisible({ timeout: 15_000 });

    const userMenu = page.locator('[data-avatar-button]');
    await expect(userMenu.locator('svg.lucide-settings')).toBeVisible();
    await expect(page.getByTestId('user-menu-chevron')).toHaveCount(0);
    await userMenu.click();
    await expect(page.getByRole('menuitem', { name: 'Connect' })).toBeVisible();
  });
});
