import { test, expect, type Locator, type Page } from '@playwright/test';
import { connectViaWizard, testTag } from '../helpers';
import { skipWithoutIrcv3, testServer } from '../test-server';

/** Goes through the wizard, which asks NickServ about the nick, and opens Status */
const connectAndOpenStatus = async (page: Page): Promise<Locator> => {
  await page.goto('/');
  await connectViaWizard(page, `ns-check-${testTag(test.info())}`);
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  await expect(page.getByTestId('chat-header-name')).toHaveText('Status');
  return page.getByTestId('chat-log');
};

test.describe('Wizard NickServ check', () => {
  test('NickServ\'s answer about the nick is in Status', async ({ page }) => {
    skipWithoutIrcv3('the legacy server has no services');

    const statusLog = await connectAndOpenStatus(page);

    // NickServ writes nothing unasked about a nick that isn't registered: this is its answer, worded as the server likes
    await expect(statusLog.locator('.sic-msg[data-category="notice"]', { hasText: 'NickServ' })).toBeVisible({ timeout: 10_000 });
  });

  test('a network without NickServ shows no error about it', async ({ page }) => {
    test.skip(testServer().ircv3, 'the IRCv3 server has services');

    const statusLog = await connectAndOpenStatus(page);

    await expect(statusLog.locator('.sic-msg').first()).toBeVisible({ timeout: 10_000 });
    await expect(statusLog.locator('.sic-msg[data-category="error"]', { hasText: 'NickServ' })).toHaveCount(0);
  });
});
