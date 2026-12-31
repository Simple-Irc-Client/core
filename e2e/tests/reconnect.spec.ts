import { test, expect, type Page } from '@playwright/test';
import { connectViaWizard, dropConnection, installWebSocketKillSwitch, testTag } from '../helpers';

const notConnected = (page: Page) => page.getByText('Not connected to server').first();

test.describe('Reconnect', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await installWebSocketKillSwitch(page);
    await page.goto('/');
    await connectViaWizard(page, `reconnect-user-${testTag(testInfo)}`, { channels: [] });
    await expect(page.locator('#message-input')).toBeVisible({ timeout: 10_000 });
  });

  test('a lost connection comes back by itself', async ({ page }) => {
    // Its onclose handler sets isConnected=false at once
    await dropConnection(page);
    await expect(page.getByText(/Connection lost - reconnecting/).first()).toBeVisible({ timeout: 15_000 });

    await expect(notConnected(page)).not.toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#message-input')).toBeEnabled({ timeout: 10_000 });
  });

  test('after /quit the app stays disconnected until Connect is clicked', async ({ page }) => {
    await page.locator('#message-input').fill('/quit bye');
    await page.locator('#message-input').press('Enter');
    await expect(notConnected(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('disconnected-banner')).toBeVisible();
    await expect(page.getByTestId('channels-sidebar').getByText('Not connected to server')).toHaveCount(0);
    await expect(page.getByTestId('users-sidebar').getByText('Not connected to server')).toHaveCount(0);

    await page.getByRole('button', { name: 'Connect' }).click();

    await expect(notConnected(page)).not.toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#message-input')).toBeEnabled({ timeout: 10_000 });
  });
});
