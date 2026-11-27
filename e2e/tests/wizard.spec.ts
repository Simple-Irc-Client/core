import { test, expect, type Page } from '@playwright/test';
import { createIrcClient, type IrcClient } from '../irc-client';
import { fillTestServer, getServerPassword, skipBouncerAccount, testServerAddress, testTag } from '../helpers';
import { APP_PORT, GATEWAY_APP_PORT } from '../global-setup';


/** Fill in nick step and advance to the server step. */
const fillNickStep = async (page: Page, nick: string): Promise<void> => {
  await page.getByLabel('Enter your nickname').fill(nick);
  await page.getByRole('button', { name: 'Next' }).click();
};

/** Fill in server step with the project's test server and click Next. */
const fillServerStepAndConnect = async (page: Page): Promise<void> => {
  await fillTestServer(page);
  await page.getByLabel('Server password').fill(getServerPassword());
  await page.getByRole('button', { name: 'Next' }).click();
  await skipBouncerAccount(page);
};

// The dev servers' own sockets (HMR) are left alone: disturbing them reloads the page
const APP_PORTS = new Set([String(APP_PORT), String(GATEWAY_APP_PORT)]);

/**
 * Holds the IRC server's lines back until the returned function releases them, so the wizard stays on
 * "Connecting to server" for as long as the test looks at it instead of passing it before the test can.
 */
const holdServerLines = async (page: Page): Promise<() => void> => {
  let isHeld = true;
  const heldSends: (() => void)[] = [];
  await page.routeWebSocket((url) => !APP_PORTS.has(url.port), (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      if (isHeld) {
        heldSends.push(() => socket.send(message));
      } else {
        socket.send(message);
      }
    });
  });
  return () => {
    isHeld = false;
    for (const send of heldSends.splice(0)) {
      send();
    }
  };
};

/** The IRC connections the page opens, passed through to the server */
const recordServerConnections = async (page: Page): Promise<string[]> => {
  const opened: string[] = [];
  await page.routeWebSocket((url) => !APP_PORTS.has(url.port), (socket) => {
    opened.push(socket.url());
    socket.connectToServer();
  });
  return opened;
};

/** The connections the page opens, closed at once: a test of a real network then never leaves this machine */
const refuseConnections = async (page: Page): Promise<string[]> => {
  const attempted: string[] = [];
  await page.routeWebSocket(/.*/, (socket) => {
    attempted.push(socket.url());
    socket.close();
  });
  return attempted;
};

test.describe('Wizard', () => {
  let bot: IrcClient;
  let tag: string;

  test.beforeEach(async () => {
    tag = testTag(test.info());

    bot = await createIrcClient(`wizardbot-${tag}`);
    await bot.join(`#welcome-${tag}`);
    await bot.setTopic(`#welcome-${tag}`, 'Welcome to the test server!');
  });

  test.afterEach(() => {
    bot?.disconnect();
  });

  test('completes full wizard flow and reaches main page', async ({ page }) => {
    const releaseServerLines = await holdServerLines(page);
    await page.goto('/');

    // Step 1: Nick
    await expect(page.getByText('Hello')).toBeVisible();
    await expect(page.getByLabel('Enter your nickname')).toBeFocused();

    await page.getByLabel('Enter your nickname').fill(`wizard-tester-${tag}`);
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
    await page.getByRole('button', { name: 'Next' }).click();

    // Step 2: Server
    await expect(page.getByText('Choose your server')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Libera.Chat' })).toBeVisible();

    // Enter custom server; the connection type selector appears for custom servers
    await fillTestServer(page);
    await expect(page.getByText('Connection Type')).toBeVisible();
    const typeButton = page.getByRole('button', { name: testServerAddress().type });
    await expect(typeButton).toHaveAttribute('aria-pressed', 'true');

    // Enter server password
    await page.getByLabel('Server password').fill(getServerPassword());

    await page.getByRole('button', { name: 'Next' }).click();

    // A custom server may be a bouncer: its account is asked for, and skipping it connects
    await expect(page.getByRole('heading', { name: 'Bouncer account' })).toBeVisible();
    await page.getByRole('button', { name: 'Skip' }).click();

    // Step 3: Loading
    await expect(page.getByText('Connecting to server')).toBeVisible();
    releaseServerLines();
    await expect(page.getByText('Connected')).toBeVisible({ timeout: 15_000 });

    // Step 4: Channels list
    await expect(page.getByText('Select a irc channel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`#welcome-${tag}`)).toBeVisible({ timeout: 10_000 });

    // Select and join (click the row to select it — it becomes a badge above the table)
    await page.getByRole('button', { name: new RegExp(`^#welcome-${tag}`) }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    // Main page
    await expect(page.locator('#message-input')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: `#welcome-${tag}`, exact: true })).toBeVisible();
  });

  test('returning to the tab on the bouncer step does not connect behind it, so Skip connects once', async ({ page }) => {
    const serverConnections = await recordServerConnections(page);
    await page.goto('/');
    await fillNickStep(page, `bouncer-tab-${tag}`);
    await fillTestServer(page);
    await page.getByLabel('Server password').fill(getServerPassword());
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { name: 'Bouncer account' })).toBeVisible();

    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.getByRole('button', { name: 'Skip' }).click();

    await expect(page.getByText('Connected')).toBeVisible({ timeout: 15_000 });
    expect(serverConnections).toHaveLength(1);
  });

  test('saves nick and server settings for reconnecting', async ({ page }) => {
    await page.goto('/');

    // Complete wizard with specific nick
    await page.getByLabel('Enter your nickname').fill(`reconnect-tester-${tag}`);
    await page.getByRole('button', { name: 'Next' }).click();

    await fillTestServer(page);
    await page.getByLabel('Server password').fill(getServerPassword());
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);

    // Wait for connection and skip channels
    await expect(page.getByText('Select a irc channel')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Skip' }).click();

    // Main page is now visible
    await expect(page.locator('#message-input')).toBeVisible({ timeout: 10_000 });

    // Reload the page — wizard should NOT reappear since settings are saved
    await page.reload();

    // Main page should render immediately (isWizardCompleted persisted in localStorage)
    await expect(page.locator('#message-input')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Hello')).not.toBeVisible();

    // Reconnect using saved settings via the user menu
    await page.locator('[data-avatar-button]').click();
    await page.getByRole('menuitem', { name: 'Connect' }).click();

    // Should reconnect successfully — "Not connected" banner disappears
    await expect(page.getByText('Not connected to server').first()).toBeHidden({ timeout: 30_000 });
  });

  test('empty nick disables Next button', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByLabel('Enter your nickname')).toBeVisible();

    // Clear the nick input (it may have a saved value)
    await page.getByLabel('Enter your nickname').clear();

    // Next button should be disabled
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();

    // Typing a nick enables it
    await page.getByLabel('Enter your nickname').fill('some-nick');
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();

    // Clearing it again disables it
    await page.getByLabel('Enter your nickname').clear();
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  test('a nick already in use gives way to an alternative, and the wizard carries on', async ({ page }) => {
    // The bot is connected with this nick
    await page.goto('/');

    await fillNickStep(page, `wizardbot-${tag}`);
    await fillServerStepAndConnect(page);

    await expect(page.getByText('Connected')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Select a irc channel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Go Back' })).toBeHidden();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sic-settings') ?? '{}').state?.nick)).toBe(`wizardbot-${tag}_`);
  });

  test('wrong server address shows disconnected and Go Back button', async ({ page }) => {
    await page.goto('/');

    await fillNickStep(page, 'wrong-server');

    // Enter a server that doesn't exist
    await page.getByLabel('Server address').fill('localhost');
    await page.getByLabel('Port').clear();
    await page.getByLabel('Port').fill('19999'); // nothing listening here
    await page.getByRole('button', { name: 'WebSocket' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);

    // Should show disconnected/error state since the server doesn't exist
    await expect(page.getByText(/Disconnected|Failed to connect|Something went wrong/).first()).toBeVisible({ timeout: 30_000 });

    // "Go Back" button should be visible
    await expect(page.getByRole('button', { name: 'Go Back' })).toBeVisible();
  });

  test('a custom IPv6 WebSocket server is dialled at its bracketed address', async ({ page }) => {
    const attempted = await refuseConnections(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto('/');

    await fillNickStep(page, `ipv6-${tag}`);
    await page.getByLabel('Server address').fill('2a05:b0c6:5006:b75c::17');
    await page.getByLabel('Port').clear();
    await page.getByLabel('Port').fill('48000');
    await page.getByRole('button', { name: 'WebSocket' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);

    await expect(page.getByRole('button', { name: 'Go Back' })).toBeVisible({ timeout: 15_000 });
    expect(attempted).toContain('wss://[2a05:b0c6:5006:b75c::17]:48000/');
    expect(pageErrors).toHaveLength(0);
  });

  test('a server address the browser cannot dial shows disconnected and Go Back button', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto('/');

    await fillNickStep(page, `invalid-url-${tag}`);
    await page.getByLabel('Server address').fill('irc%example.com');
    await page.getByRole('button', { name: 'WebSocket' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);

    await expect(page.getByText('Disconnected')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go Back' })).toBeVisible();
    expect(pageErrors).toHaveLength(0);
  });

  test('Go Back from failed connection returns to nick step', async ({ page }) => {
    await page.goto('/');

    await fillNickStep(page, 'goback-tester');

    // Connect to non-existent server
    await page.getByLabel('Server address').fill('localhost');
    await page.getByLabel('Port').clear();
    await page.getByLabel('Port').fill('19999');
    await page.getByRole('button', { name: 'WebSocket' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);

    // Wait for error
    await expect(page.getByText(/Disconnected|Failed to connect|Something went wrong/).first()).toBeVisible({ timeout: 30_000 });

    // Click Go Back
    await page.getByRole('button', { name: 'Go Back' }).click();

    // Should return to the nick step
    await expect(page.getByLabel('Enter your nickname')).toBeVisible({ timeout: 5_000 });

    // Nick should be preserved
    await expect(page.getByLabel('Enter your nickname')).toHaveValue('goback-tester');
  });

  test('wrong server password shows error and Go Back button', async ({ page }) => {
    await page.goto('/');

    await fillNickStep(page, 'wrong-pass');

    // Enter the correct server but wrong password
    await fillTestServer(page);
    await page.getByLabel('Server password').fill('incorrect-password');
    await page.getByRole('button', { name: 'Next' }).click();
    await skipBouncerAccount(page);

    // Should show error about password mismatch
    await expect(page.getByText(/Failed to connect|Disconnected/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Go Back' })).toBeVisible();
  });

  test('known server param shows info banner and skips server step', async ({ page }) => {
    const attempted = await refuseConnections(page);
    await page.goto('/?server=Libera.Chat');

    // Nick step should show the blue info banner with known server name
    await expect(page.getByText('You will connect to:')).toBeVisible();
    await expect(page.getByText('Libera.Chat')).toBeVisible();

    // Enter a nick and click Next
    await page.getByLabel('Enter your nickname').fill('param-known');
    await page.getByRole('button', { name: 'Next' }).click();

    // Straight to connecting to Libera.Chat, without the server step
    await expect(page.getByText('Choose your server')).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Go Back' })).toBeVisible({ timeout: 15_000 });
    expect(attempted.some((url) => url.includes('irc.libera.chat'))).toBe(true);
  });

  test('custom server param shows warning banner and skips server step', async ({ page }) => {
    const attempted = await refuseConnections(page);
    await page.goto('/?server=irc.example.com');

    // Nick step should show the yellow warning banner with the custom server
    await expect(page.getByText('You will connect to a custom server:')).toBeVisible();
    await expect(page.getByText('irc.example.com')).toBeVisible();

    // Enter a nick and click Next
    await page.getByLabel('Enter your nickname').fill('param-custom');
    await page.getByRole('button', { name: 'Next' }).click();

    // Straight to connecting to that server, without the server step
    await expect(page.getByText('Choose your server')).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Go Back' })).toBeVisible({ timeout: 15_000 });
    expect(attempted.some((url) => url.includes('irc.example.com'))).toBe(true);
  });

  test('custom server param with port is displayed correctly', async ({ page }) => {
    await page.goto('/?server=irc.example.com:6697');

    // Warning banner should show the full server:port
    await expect(page.getByText('You will connect to a custom server:')).toBeVisible();
    await expect(page.getByText('irc.example.com:6697')).toBeVisible();
  });

  test('no server param shows normal wizard without banner', async ({ page }) => {
    await page.goto('/');

    // No server info/warning banner should be visible
    await expect(page.getByText('You will connect to:')).not.toBeVisible();
    await expect(page.getByText('You will connect to a custom server:')).not.toBeVisible();

    // Normal nick step should show
    await expect(page.getByText('Hello')).toBeVisible();
  });
});
