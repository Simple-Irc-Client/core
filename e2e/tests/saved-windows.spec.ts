import { test, expect } from '@playwright/test';
import { createIrcClient, type IrcClient } from '../irc-client';
import { connectViaWizard, testTag, waitForPersistedChannels } from '../helpers';

let bot: IrcClient | undefined;

test.afterEach(() => {
  bot?.disconnect();
  bot = undefined;
});

test.describe('Saved windows', () => {
  test('come back with their history after Disconnect and connecting to the same server again', async ({ page }, testInfo) => {
    const tag = testTag(testInfo);
    const nick = `saved-win-${tag}`;
    bot = await createIrcClient(`saved-win-bot-${tag}`);
    await page.goto('/');
    await connectViaWizard(page, nick, { channels: [] });

    bot.sendMessage(nick, 'kept across a Disconnect');
    const channelNav = page.getByTestId('channels-sidebar');
    await expect(channelNav.getByRole('button', { name: bot.nick, exact: true })).toBeVisible({ timeout: 10_000 });
    await waitForPersistedChannels(page, 'kept across a Disconnect');

    await page.locator('[data-avatar-button]').click();
    await page.getByRole('menuitem', { name: 'Disconnect' }).click();
    await connectViaWizard(page, nick, { channels: [] });

    await channelNav.getByRole('button', { name: bot.nick, exact: true }).click();
    await expect(page.getByTestId('chat-log').getByText('kept across a Disconnect')).toBeVisible({ timeout: 10_000 });
  });
});
