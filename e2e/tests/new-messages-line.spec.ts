import { test, expect, type Page } from '@playwright/test';
import { createIrcClient, type IrcClient } from '../irc-client';
import { connectViaWizard, testTag } from '../helpers';

let bot: IrcClient;
let page: Page;
let channel: string;
let otherChannel: string;

/** Lets the test take the keyboard away from the app and give it back, as switching to another program does */
const installFocusSwitch = async (): Promise<void> => {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Document.prototype.hasFocus = () => (globalThis as any).__hasFocus ?? true;
  });
};

const setFocus = async (hasFocus: boolean): Promise<void> => {
  await page.evaluate((value) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).__hasFocus = value;
    globalThis.dispatchEvent(new Event(value ? 'focus' : 'blur'));
  }, hasFocus);
};

test.beforeEach(async ({ page: testPage }, testInfo) => {
  page = testPage;
  const tag = testTag(testInfo);
  channel = `#new-msgs-${tag}`;
  otherChannel = `#new-other-${tag}`;

  bot = await createIrcClient(`newmsgbot-${tag}`);
  await bot.join(channel);
  await bot.join(otherChannel);

  await installFocusSwitch();
  await page.goto('/');
  await connectViaWizard(page, `newmsg-tester-${tag}`, { channels: [channel, otherChannel] });
  await openChannel(channel);
});

test.afterEach(() => {
  bot.disconnect();
});

const openChannel = async (name: string): Promise<void> => {
  await page.getByTestId('channels-sidebar').getByRole('button', { name, exact: true }).click();
  await expect(page.getByTestId('chat-header-name')).toContainText(name);
  // A hovered channel shows its Leave button in place of the unread badge
  await page.getByTestId('chat-log').hover();
};

const unreadBadge = (name: string, count: number) =>
  page.getByTestId('channels-sidebar').getByRole('button', { name, exact: true }).locator('..')
    .getByLabel(count === 1 ? '1 unread message' : `${count} unread messages`);

const newMessagesLine = () => page.getByRole('separator').filter({ hasText: 'New messages' });

/** The log row the line sits in, which holds the first message not read yet */
const rowUnderLine = () => page.getByTestId('chat-log').locator('[data-message-id]').filter({ has: newMessagesLine() });

test.describe('New messages line', () => {
  test('marks where the messages that came while the user was in another window start', async () => {
    bot.sendMessage(otherChannel, 'read before leaving');
    await openChannel(otherChannel);
    await expect(page.getByTestId('chat-log').getByText('read before leaving')).toBeVisible({ timeout: 10_000 });
    await openChannel(channel);

    bot.sendMessage(otherChannel, 'first while away');
    bot.sendMessage(otherChannel, 'second while away');
    await expect(unreadBadge(otherChannel, 2)).toBeVisible({ timeout: 10_000 });
    await openChannel(otherChannel);

    await expect(newMessagesLine()).toBeVisible();
    await expect(rowUnderLine()).toContainText('first while away');
    await expect(rowUnderLine()).not.toContainText('read before leaving');
  });

  test('shows no line in a window with nothing new', async () => {
    bot.sendMessage(channel, 'read as it came');
    await expect(page.getByTestId('chat-log').getByText('read as it came')).toBeVisible({ timeout: 10_000 });

    await openChannel(otherChannel);
    await openChannel(channel);

    await expect(page.getByTestId('chat-log').getByText('read as it came')).toBeVisible();
    await expect(newMessagesLine()).toHaveCount(0);
  });

  test('counts what comes into the open window while the app is in the background as unread, and marks it on return', async () => {
    await setFocus(false);
    bot.sendMessage(channel, 'written while you were elsewhere');
    await expect(unreadBadge(channel, 1)).toBeVisible({ timeout: 10_000 });
    await expect(newMessagesLine()).toHaveCount(0);

    await setFocus(true);

    await expect(rowUnderLine()).toContainText('written while you were elsewhere');
    await expect(unreadBadge(channel, 1)).toHaveCount(0);
  });

  test('opens the window at the line when the new messages fill more than the screen', async () => {
    const count = 60;
    for (let i = 1; i <= count; i++) {
      bot.sendMessage(otherChannel, `backlog ${i}`);
    }
    await expect(unreadBadge(otherChannel, count)).toBeVisible({ timeout: 15_000 });

    await openChannel(otherChannel);

    await expect(newMessagesLine()).toBeInViewport();
    await expect(rowUnderLine().getByText('backlog 1', { exact: true })).toBeVisible();
    await expect(page.getByTestId('chat-log').getByText(`backlog ${count}`, { exact: true })).not.toBeInViewport();

    const jumpButton = page.getByRole('button', { name: 'Jump to the newest messages' });
    await expect(jumpButton).toBeVisible();
    await jumpButton.click();
    await expect(page.getByTestId('chat-log').getByText(`backlog ${count}`, { exact: true })).toBeInViewport();
    await expect(jumpButton).toBeHidden();
  });
});
