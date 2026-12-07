import { test, expect } from '@playwright/test';
import { connectViaWizard, dropConnection, installWebSocketKillSwitch, testTag } from '../helpers';

// Named *-reconnect.spec.ts: force-closing every socket runs in the reconnect project, after the rest of the suite

test.describe('User menu', () => {
  test('offers Connect behind the gear once the connection drops', async ({ page }, testInfo) => {
    await installWebSocketKillSwitch(page);
    await page.goto('/');
    await connectViaWizard(page, `menu-${testTag(testInfo)}`, { channels: [] });

    await dropConnection(page);
    await expect(page.getByText('Not connected to server').first()).toBeVisible({ timeout: 15_000 });

    const userMenu = page.locator('[data-avatar-button]');
    await expect(userMenu.locator('svg.lucide-settings')).toBeVisible();
    await expect(page.getByTestId('user-menu-chevron')).toHaveCount(0);
    await userMenu.click();
    await expect(page.getByRole('menuitem', { name: 'Connect' })).toBeVisible();
  });
});
