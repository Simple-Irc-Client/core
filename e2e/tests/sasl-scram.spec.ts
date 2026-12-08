import { test, expect } from '@playwright/test';
import { registerAccount } from '../irc-client';
import { connectViaWizard, testTag } from '../helpers';
import { skipWithoutIrcv3 } from '../test-server';

test.describe('SASL SCRAM-SHA-256', () => {
  test('logs in with SCRAM-SHA-256 on a server that offers it', async ({ page }, testInfo) => {
    skipWithoutIrcv3('SASL is an IRCv3 extension');
    const login = { account: `scram-${testTag(testInfo)}`, password: 'CorrectHorseBattery42' };
    await registerAccount(login);

    await page.goto('/');
    await connectViaWizard(page, login.account, { login });

    const chatLog = page.getByTestId('chat-log');
    await expect(chatLog.getByText('SASL authentication successful (SCRAM-SHA-256)')).toBeVisible({ timeout: 10_000 });
    await expect(chatLog.getByText(`You are now logged in as ${login.account}`)).toBeVisible();
  });
});
