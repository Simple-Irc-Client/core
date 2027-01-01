import { test, expect, type Locator, type Page } from '@playwright/test';
import { connectViaWizard, openProfileSettings, testTag } from '../helpers';

let page: Page;
let tag: string;

const panelWidth = (testId: string): Promise<number> => page.getByTestId(testId).evaluate((panel) => panel.getBoundingClientRect().width);

const setDarkMode = async (page: Page, dark: boolean): Promise<void> => {
  const html = page.locator('html');
  if (await html.evaluate((element) => element.classList.contains('dark')) !== dark) {
    await page.locator('[data-avatar-button]').click();
    await page.getByRole('menuitem', { name: dark ? 'Dark Mode' : 'Light Mode' }).click();
  }
  await expect(html).toHaveClass(dark ? /\bdark\b/ : /^(?!.*\bdark\b)/);
};

const avatarFallbackContrast = (fallback: Locator): Promise<{ surface: number; letter: number }> =>
  fallback.evaluate((element) => {
    const composite = (foreground: string, background: string): [number, number, number] => {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d');
      if (context === null) { throw new Error('Cannot measure colors without a canvas context'); }
      context.fillStyle = background;
      context.fillRect(0, 0, 1, 1);
      context.fillStyle = foreground;
      context.fillRect(0, 0, 1, 1);
      const pixel = context.getImageData(0, 0, 1, 1).data;
      const red = pixel[0];
      const green = pixel[1];
      const blue = pixel[2];
      if (red === undefined || green === undefined || blue === undefined) { throw new Error('Canvas pixel has no RGB values'); }
      return [red, green, blue];
    };
    const linearChannel = (value: number): number => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([red, green, blue]: [number, number, number]): number =>
      0.2126 * linearChannel(red) + 0.7152 * linearChannel(green) + 0.0722 * linearChannel(blue);
    const contrast = (first: [number, number, number], second: [number, number, number]): number => {
      const firstLuminance = luminance(first);
      const secondLuminance = luminance(second);
      return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
    };

    const composer = element.closest('[data-testid="message-composer"]');
    if (composer === null) { throw new Error('Avatar fallback is outside the message composer'); }
    const style = getComputedStyle(element);
    const surfaceColor = getComputedStyle(composer).backgroundColor;
    const surface = composite(surfaceColor, 'rgb(255, 255, 255)');
    const background = composite(style.backgroundColor, `rgb(${surface.join(',')})`);
    const foreground = composite(style.color, `rgb(${background.join(',')})`);
    return { surface: contrast(background, surface), letter: contrast(foreground, background) };
  });

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async ({ page: testPage }, testInfo) => {
  page = testPage;
  tag = testTag(testInfo);

  await page.goto('/');
  await connectViaWizard(page, `layout-user-${tag}`);
});

test.describe('Layout', () => {
  test('separates content, sidebar, selection, and composer surfaces', async () => {
    const input = page.locator('#message-input');
    await input.fill(`/join #layout-${tag}`);
    await input.press('Enter');
    const channelButton = page.getByRole('button', { name: `#layout-${tag}`, exact: true });
    await expect(channelButton).toBeVisible({ timeout: 10_000 });
    await channelButton.click();

    const background = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).backgroundColor);
    const contentBackground = await background(page.locator('#main-content'));
    const sidebarBackground = await background(page.getByTestId('channels-sidebar'));
    expect(sidebarBackground).not.toBe(contentBackground);

    await expect(channelButton).toHaveAttribute('aria-current', 'page');
    const selectedBackground = await channelButton.evaluate((element) => getComputedStyle(element).backgroundColor);
    const otherBackground = await page.getByRole('button', { name: 'Status', exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(selectedBackground).not.toBe(otherBackground);

    const composer = page.getByTestId('message-composer');
    await expect(composer).toBeVisible();
    expect(await composer.evaluate((element) => getComputedStyle(element).borderRadius)).not.toBe('0px');
    expect(await input.evaluate((element) => getComputedStyle(element).borderWidth)).toBe('0px');

    const headerHeights = await Promise.all([
      page.getByTestId('chat-header-name').evaluate((element) => element.parentElement?.getBoundingClientRect().height),
      page.locator('[data-testid="channels-sidebar"] [data-drawer-gesture-handle]').evaluate((element) => element.getBoundingClientRect().height),
      page.locator('[data-testid="users-sidebar"] [data-drawer-gesture-handle]').evaluate((element) => element.getBoundingClientRect().height),
    ]);
    expect(headerHeights).toEqual([48, 48, 48]);

    const channelsBox = await page.getByTestId('channels-sidebar').boundingBox();
    const mainBox = await page.locator('#main-content').boundingBox();
    const usersBox = await page.getByTestId('users-sidebar').boundingBox();
    if (!channelsBox || !mainBox || !usersBox) { throw new Error('Panels have no measurable boxes'); }
    expect(mainBox.x).toBeCloseTo(channelsBox.x + channelsBox.width, 1);
    expect(usersBox.x).toBeCloseTo(mainBox.x + mainBox.width, 1);

    for (const [name, boundary] of [['Resize channels panel', mainBox.x], ['Resize users panel', usersBox.x]] as const) {
      const handleBox = await page.getByRole('separator', { name }).boundingBox();
      if (!handleBox) { throw new Error(`${name} has no measurable box`); }
      expect(handleBox.x + handleBox.width / 2).toBeCloseTo(boundary, 1);
      expect(handleBox.width).toBe(4);
    }
  });

  test('the emoji picker follows dark mode', async () => {
    /** The picker's own background, as a 0 (black) to 255 (white) brightness */
    const pickerBrightness = async (): Promise<number> => {
      await page.getByRole('button', { name: /emoticons/i }).click();
      const picker = page.locator('.epr-main');
      await expect(picker).toBeVisible();
      const [r = 0, g = 0, b = 0] = (await picker.evaluate((element) => getComputedStyle(element).backgroundColor)).match(/\d+/g)?.map(Number) ?? [];
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      return (r + g + b) / 3;
    };
    await setDarkMode(page, true);
    expect(await pickerBrightness()).toBeLessThan(80);
    await setDarkMode(page, false);
    expect(await pickerBrightness()).toBeGreaterThan(200);
  });

  test('avatar fallback remains readable in the built-in dark themes', async () => {
    for (const [theme, minimumSurfaceContrast] of [['modern', 2], ['irc', 3]] as const) {
      await openProfileSettings(page, 'appearance');
      const themeSelect = page.getByTestId('theme-select');
      await themeSelect.click();
      await page.getByTestId(`theme-${theme}`).click();
      await expect(themeSelect).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await setDarkMode(page, true);

      const fallback = page.locator('[data-avatar-button] span.bg-muted');
      await expect(fallback).toBeVisible();
      const contrast = await avatarFallbackContrast(fallback);
      expect(contrast.surface, `${theme} fallback/background contrast`).toBeGreaterThanOrEqual(minimumSurfaceContrast);
      expect(contrast.letter, `${theme} fallback letter/background contrast`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('dark mode is switched from the user menu, and kept after a reload', async () => {
    const html = page.locator('html');
    const wasDark = await html.evaluate((element) => element.classList.contains('dark'));

    await page.locator('[data-avatar-button]').click();
    await page.getByRole('menuitem', { name: wasDark ? 'Light Mode' : 'Dark Mode' }).click();
    await expect(html).toHaveClass(wasDark ? /^(?!.*\bdark\b)/ : /\bdark\b/);

    await page.reload();
    await expect(html).toHaveClass(wasDark ? /^(?!.*\bdark\b)/ : /\bdark\b/);
  });

  test('the channels panel widens by dragging its edge, and by the arrow keys', async () => {
    await expect(page.locator('#message-input')).toBeVisible({ timeout: 15_000 });
    const handle = page.getByRole('separator', { name: 'Resize channels panel' });
    const before = await panelWidth('channels-sidebar');

    const box = await handle.boundingBox();
    if (box === null) { throw new Error('the resize handle is not shown'); }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => panelWidth('channels-sidebar')).toBeCloseTo(before + 60, 0);

    await handle.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => panelWidth('channels-sidebar')).toBeCloseTo(before + 70, 0);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => panelWidth('channels-sidebar')).toBeCloseTo(before + 60, 0);
  });

  test('the users panel widens by dragging its edge the other way, and never gets narrower than it starts', async () => {
    // The users panel is a channel's
    const input = page.locator('#message-input');
    await input.fill(`/join #layout-${tag}`);
    await input.press('Enter');
    await expect(page.getByTestId('users-sidebar')).toBeVisible({ timeout: 10_000 });
    const handle = page.getByRole('separator', { name: 'Resize users panel' });
    const before = await panelWidth('users-sidebar');

    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => panelWidth('users-sidebar')).toBeCloseTo(before + 10, 0);

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => panelWidth('users-sidebar')).toBeCloseTo(before, 0);
  });
});
