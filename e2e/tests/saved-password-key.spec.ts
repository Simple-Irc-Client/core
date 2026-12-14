import { test, expect, type Page } from '@playwright/test';
import { fillNickStep, fillServerStepAndConnect, readEncryptedPassword, skipBouncerAccount, testTag, triggerPasswordRequired } from '../helpers';

const NICKSERV_PASSWORD = 'CorrectHorseBattery42';
/** Where older versions kept the key to saved passwords, as plain base64 */
const LEGACY_KEY_STORAGE = 'sic-ek';

const readLegacyKey = (page: Page): Promise<string | null> =>
  page.evaluate((storageKey) => localStorage.getItem(storageKey), LEGACY_KEY_STORAGE);

const reachPasswordStep = async (page: Page, nick: string): Promise<void> => {
  await fillNickStep(page, nick);
  await fillServerStepAndConnect(page);
  await expect(page.getByText('Select a irc channel')).toBeVisible({ timeout: 15_000 });
  await triggerPasswordRequired(page);
  await expect(page.getByText('The selected nickname is password protected')).toBeVisible({ timeout: 10_000 });
};

const passwordField = (page: Page) => page.getByLabel('Password', { exact: true });

test.describe('Key to saved passwords', () => {
  test('a remembered password opens again after a reload, with no key left in localStorage', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const nick = `pw-key-tester-${testTag(testInfo)}`;
    await page.goto('/');
    await reachPasswordStep(page, nick);

    await passwordField(page).fill(NICKSERV_PASSWORD);
    await page.getByRole('switch', { name: 'Remember password' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('Select a irc channel').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect.poll(() => readEncryptedPassword(page), { timeout: 10_000 }).toBeTruthy();
    expect(await readLegacyKey(page)).toBeNull();

    await page.reload();
    await page.locator('[data-avatar-button]').click();
    await page.getByRole('menuitem', { name: 'Connect' }).click();
    await expect(page.getByTestId('users-sidebar').getByText('Not connected to server')).toBeHidden({ timeout: 15_000 });
    await page.locator('[data-avatar-button]').click();
    await page.getByRole('menuitem', { name: 'Disconnect' }).click();
    await fillNickStep(page, nick);
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);
    await expect(page.getByText('Select a irc channel')).toBeVisible({ timeout: 15_000 });
    await triggerPasswordRequired(page);

    await expect(passwordField(page)).toHaveValue(NICKSERV_PASSWORD, { timeout: 10_000 });
  });

  test('a password saved under the key an older version kept in localStorage still opens, and the key is moved', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const nick = `pw-legacy-key-${testTag(testInfo)}`;
    await page.goto('/');
    const sealedUnderLegacyKey = await page.evaluate(async ({ password, storageKey }) => {
      // @ts-expect-error - a module URL Vite's dev server resolves inside the page
      const encryption = await import('/src/network/encryption.ts');
      const rawKey = crypto.getRandomValues(new Uint8Array(32));
      localStorage.setItem(storageKey, encryption.bytesToBase64(rawKey));
      const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      return encryption.sealBytes(key, password) as Promise<string>;
    }, { password: NICKSERV_PASSWORD, storageKey: LEGACY_KEY_STORAGE });
    await reachPasswordStep(page, nick);

    await page.evaluate(async ({ sealed, owner }) => {
      // @ts-expect-error - a module URL Vite's dev server resolves inside the page
      const settings = await import('/src/features/settings/store/settings.ts');
      settings.setEncryptedPassword(sealed, owner);
    }, { sealed: sealedUnderLegacyKey, owner: nick });

    await expect(passwordField(page)).toHaveValue(NICKSERV_PASSWORD, { timeout: 10_000 });
    await expect.poll(() => readLegacyKey(page)).toBeNull();
  });
});
