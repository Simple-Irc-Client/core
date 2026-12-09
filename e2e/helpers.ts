import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { PASSWORD_FILE } from './global-setup';
import { type SaslCredentials } from './irc-client';
import { testServer } from './test-server';

/** Each browser project runs every spec at once on the same servers: this suffix keeps their nicks and channels apart */
export const projectTag = (testInfo: TestInfo): 'cr' | 'ff' => (testInfo.project.name.includes('firefox') ? 'ff' : 'cr');

/** Tests of one spec run at once too: this suffix, unique to one test in one project, keeps their nicks and channels apart */
export const testTag = (testInfo: TestInfo): string => `${projectTag(testInfo)}${testInfo.testId.slice(-5)}`;

/**
 * Wrap `WebSocket` on the page so a test can force every live socket closed,
 * simulating a connection drop (Wi-Fi/cellular handoff, server hiccup) without
 * touching the page itself. Must be called before `page.goto`.
 *
 * Exposes `window.__closeAllWS()` — closes every OPEN/CONNECTING app socket and
 * returns `{ total, closed }` — and `window.__setOffline(offline)`, which sets
 * `navigator.onLine` and fires `offline`/`online`. Same technique the reconnect specs already use
 * inline; shared here so the mobile-reconnect and e2ee-reconnect specs agree on
 * it. Playwright's own `context.setOffline` is avoided on purpose: it doesn't
 * reliably surface a `close` event to the app on every browser.
 */
export const installWebSocketKillSwitch = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const OrigWS = globalThis.WebSocket;
    const allSockets: WebSocket[] = [];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket = function (url: string, protocols?: string | string[]) {
      const ws = protocols ? new OrigWS(url, protocols) : new OrigWS(url);
      // Leave Vite's dev-server sockets alone: once its HMR socket drops, the Vite client reloads the page
      if (![protocols].flat().some((protocol) => protocol === 'vite-hmr' || protocol === 'vite-ping')) {
        allSockets.push(ws);
      }
      return ws;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket.prototype = OrigWS.prototype;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket.CONNECTING = OrigWS.CONNECTING;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket.OPEN = OrigWS.OPEN;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket.CLOSING = OrigWS.CLOSING;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket.CLOSED = OrigWS.CLOSED;

    let isOffline = false;
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => !isOffline });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).__setOffline = (offline: boolean) => {
      isOffline = offline;
      globalThis.dispatchEvent(new Event(offline ? 'offline' : 'online'));
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).__closeAllWS = () => {
      let closed = 0;
      for (const ws of allSockets) {
        if (ws.readyState === OrigWS.OPEN || ws.readyState === OrigWS.CONNECTING) {
          ws.close();
          closed++;
        }
      }
      return { total: allSockets.length, closed };
    };
  });
};

/** Force every live WebSocket on the page closed (see `installWebSocketKillSwitch`); the app reconnects by itself. */
export const dropConnection = async (page: Page): Promise<void> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.evaluate(() => (globalThis as any).__closeAllWS());
};

/** Loses the connection while the browser reports being offline: the app stays disconnected until `comeBackOnline`. */
export const dropConnectionWhileOffline = async (page: Page): Promise<void> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.evaluate(() => (globalThis as any).__setOffline(true));
  await dropConnection(page);
};

/** The browser reports being online again, firing `online` (see `installWebSocketKillSwitch`). */
export const comeBackOnline = async (page: Page): Promise<void> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.evaluate(() => (globalThis as any).__setOffline(false));
};

const ERGO_HOST = 'localhost';
// Port 6697 is blocked by Chrome (ERR_UNSAFE_PORT); use 8097 instead
const ERGO_WSS_PORT = '8097';
// The address the gateway dials; the test servers publish their plain ports on IPv4 loopback only
const GATEWAY_IRC_HOST = '127.0.0.1';

/**
 * Serves preview images (YouTube thumbnails, the simpleircclient.com test images) from a local file, so
 * preview tests don't need the internet. The delay keeps every load asynchronous, as on a real network.
 */
export const serveImagePreviews = async (page: Page, delayMs = 300): Promise<void> => {
  const image = readFileSync(new URL('../public/icon-192.png', import.meta.url));
  await page.route(/^https:\/\/(img\.youtube\.com|simpleircclient\.com\/assets)\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({ contentType: 'image/png', body: image });
  });
};

/** Waits until the image has loaded, and fails if it cannot: the app swaps an image that fails for its fallback */
export const expectImageLoaded = async (image: Locator): Promise<void> => {
  await expect(image).toBeVisible({ timeout: 10_000 });
  expect(await image.evaluate((element: HTMLImageElement) => element.decode().then(() => true, () => false))).toBe(true);
};

/** Read the random server password generated by global-setup */
export const getServerPassword = (): string => readFileSync(PASSWORD_FILE, 'utf8');

/** How the wizard reaches the project's test server: its plain IRC port through the gateway, otherwise ergo's WebSocket. */
export const testServerAddress = (): { host: string; port: string; type: 'Standard' | 'WebSocket' } => {
  const server = testServer();
  return server.viaGateway
    ? { host: GATEWAY_IRC_HOST, port: String(server.ircPort), type: 'Standard' }
    : { host: ERGO_HOST, port: ERGO_WSS_PORT, type: 'WebSocket' };
};

/** Enter the project's test server as a custom server. */
export const fillTestServer = async (page: Page): Promise<void> => {
  const { host, port, type } = testServerAddress();
  await page.getByLabel('Server address').fill(host);
  await page.getByLabel('Port').clear();
  await page.getByLabel('Port').fill(port);
  await page.getByRole('button', { name: type }).click();
};

/** A custom server asks for a bouncer account first; the test IRC servers are no bouncers */
export const skipBouncerAccount = async (page: Page): Promise<void> => {
  await expect(page.getByRole('heading', { name: 'Bouncer account' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip' }).click();
};

/** The bouncer account step logs in with SASL, on a bouncer or on any server offering it */
const fillBouncerAccount = async (page: Page, { account, password }: SaslCredentials): Promise<void> => {
  await expect(page.getByRole('heading', { name: 'Bouncer account' })).toBeVisible();
  await page.getByLabel('Username').fill(account);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Next' }).click();
};

/** How long the wizard waits, once connected, for NickServ to say the nick is registered (WizardLoading) */
const WIZARD_NICKSERV_WAIT_MS = 5_000;

/**
 * Go through the wizard to connect to the project's test server.
 * Enters nick, custom server, server password,
 * and either joins specified channels or skips the channel step.
 */
export const connectViaWizard = async (
  page: Page,
  nick: string,
  options: { channels?: string[]; login?: SaslCredentials } = {},
): Promise<void> => {
  await reachWizardChannelStep(page, nick, options.login);

  // Step 4: Channels - join or skip
  if (options.channels && options.channels.length > 0) {
    // Wait for channel list to finish loading
    await page.getByText('Downloading channels list').waitFor({ state: 'hidden', timeout: 15_000 });

    // Select each channel by clicking its row. The row's accessible name is
    // "<channel> <users> <topic>", so match it anchored at the start to avoid
    // one channel name being a substring of another (e.g. #settings vs.
    // #chan-settings).
    for (const channel of options.channels) {
      const escaped = channel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await page.getByRole('button', { name: new RegExp(`^${escaped}(\\s|$)`) }).click();
    }
    await page.getByRole('button', { name: 'Next' }).click();
  } else {
    await page.getByRole('button', { name: 'Skip' }).click();
  }

  // Wait for main page to render
  await page.locator('#message-input').waitFor({ timeout: 10_000 });
};

/** Fill in nick step and advance to the server step. */
export const fillNickStep = async (page: Page, nick: string): Promise<void> => {
  await page.getByLabel('Enter your nickname').fill(nick);
  await page.getByRole('button', { name: 'Next' }).click();
};

/** Fill in server step with the project's test server and click Next. */
export const fillServerStepAndConnect = async (page: Page): Promise<void> => {
  await fillTestServer(page);
  await page.getByLabel('Server password').fill(getServerPassword());
  await page.getByRole('button', { name: 'Next' }).click();
  await skipBouncerAccount(page);
};

/**
 * Flag the current nick as password-protected and jump to the wizard's
 * password step — exactly what kernel.ts's onNotice does once it sees a
 * "This nickname is registered..." NOTICE from NickServ.
 *
 * We can't send that NOTICE for real here: ergo (the test ircd) hardcodes
 * "NickServ" as a reserved/impersonation-protected nickname, so no bot can
 * ever connect as NickServ to send it. Instead we call the exact same store
 * actions the real notice handler calls. Vite's dev server serves unbundled
 * ES modules, so importing this module URL from inside the page resolves to
 * the very same module instance — and the same live Zustand store — the
 * running app is using, not a separate copy.
 */
export const triggerPasswordRequired = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    // @ts-expect-error - resolved by Vite's dev server at runtime in the browser page;
    // e2e/ isn't part of the tsc project (tsconfig.json only includes "src"), and there
    // is no real module for tsc to resolve here regardless.
    const settings = await import('/src/features/settings/store/settings.ts');
    settings.setIsPasswordRequired(true);
    settings.setWizardStep('password');
  });

/** The NickServ password saved, encrypted, for the current network, as persisted in localStorage */
export const readEncryptedPassword = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => {
    const networks = JSON.parse(localStorage.getItem('sic-networks') ?? '{}') as { state?: { activeNetworkId?: string } };
    const settings = JSON.parse(localStorage.getItem('sic-settings') ?? '{}') as { state?: { serverPasswords?: Record<string, { encrypted: string }> } };
    const networkId = networks.state?.activeNetworkId;
    return networkId === undefined ? undefined : settings.state?.serverPasswords?.[networkId]?.encrypted;
  });

/** Goes through the wizard's nick, server and loading steps to the channel step, connected to the project's test server */
export const reachWizardChannelStep = async (page: Page, nick: string, login?: SaslCredentials): Promise<void> => {
  // The page's clock, so the wizard's wait for NickServ can be passed at once
  await page.clock.install();

  // Step 1: Nick
  await page.getByLabel('Enter your nickname').fill(nick);
  await page.getByRole('button', { name: 'Next' }).click();

  // Step 2: Server
  await fillTestServer(page);

  // Enter server password
  await page.getByLabel('Server password').fill(getServerPassword());

  await page.getByRole('button', { name: 'Next' }).click();
  // Either connects and goes to the loading step
  await (login === undefined ? skipBouncerAccount(page) : fillBouncerAccount(page, login));

  // Step 3: Loading - wait for connection, then past the password check
  await page.getByText('Connected').waitFor({ timeout: 15_000 });
  await page.clock.fastForward(WIZARD_NICKSERV_WAIT_MS);
  await page.getByText('Select a irc channel').waitFor({ timeout: 15_000 });
};

export type ProfileSettingsTab = 'profile' | 'appearance' | 'notifications' | 'privacy';

/** The dialog reopens on the last tab used, so a test always names the one it needs */
export const openProfileSettings = async (page: Page, tab: ProfileSettingsTab): Promise<void> => {
  await page.locator('[data-avatar-button]').click();
  await page.getByRole('menuitem', { name: 'Profile Settings' }).click();
  await page.getByTestId(`profile-tab-${tab}`).click();
};

/** Sets Appearance → "Joins and parts" by its English option label */
export const chooseMembershipEventsDisplay = async (page: Page, option: 'Show all' | 'Collapse' | 'Collapse and hide idle users'): Promise<void> => {
  await openProfileSettings(page, 'appearance');
  const select = page.getByTestId('membership-events-select');
  await select.click();
  await page.getByRole('option', { name: option }).click();
  // Escape before the Select hands focus back would close the Select, not the dialog
  await expect(select).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
};

/** Logs the connected app into a NickServ account */
export const identifyInApp = async (page: Page, account: string, password: string): Promise<void> => {
  const messageInput = page.locator('#message-input');
  await messageInput.fill(`/msg NickServ IDENTIFY ${account} ${password}`);
  await messageInput.press('Enter');
  await page.getByText(`You're now logged in as ${account}`).waitFor({ timeout: 10_000 });
};

/** idb-keyval's value under `key`, '' when there is none */
export const readIdbKey = (page: Page, key: string): Promise<string> =>
  page.evaluate(async (key) => {
    // idb-keyval's defaults: database "keyval-store", object store "keyval"
    return new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('keyval-store');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const request = db.transaction('keyval', 'readonly').objectStore('keyval').get(key);
        request.onsuccess = () => { db.close(); resolve(typeof request.result === 'string' ? request.result : ''); };
        request.onerror = () => { db.close(); reject(request.error); };
      };
    });
  }, key);

/** Puts `value` under `key` in idb-keyval's store, or deletes the key when it is undefined */
export const writeIdbKey = (page: Page, key: string, value: string | undefined): Promise<void> =>
  page.evaluate(async ({ key, value }) => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('keyval-store');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('keyval', 'readwrite');
        if (value === undefined) {
          tx.objectStore('keyval').delete(key);
        } else {
          tx.objectStore('keyval').put(value, key);
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { key, value });

interface PersistedSession {
  nick: string;
  server: { network: string; servers: string[]; default: number };
}

/** The active network's id and session as last saved to localStorage; none before a network is chosen */
export const readPersistedNetwork = (page: Page): Promise<{ networkId: string; session: PersistedSession } | undefined> =>
  page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('sic-networks') ?? '{}') as {
      state?: { activeNetworkId?: string; sessions?: Record<string, PersistedSession> };
    };
    const networkId = saved.state?.activeNetworkId;
    const session = networkId === undefined ? undefined : saved.state?.sessions?.[networkId];
    return networkId === undefined || session === undefined ? undefined : { networkId, session };
  });

/** The active network's session as last saved to localStorage; none before a network is chosen */
export const readPersistedSession = async (page: Page): Promise<PersistedSession | undefined> => (await readPersistedNetwork(page))?.session;

/** The active network's windows as last written to IndexedDB, '' before their first write */
export const readPersistedChannels = async (page: Page): Promise<string> => {
  const network = await readPersistedNetwork(page);
  return network === undefined ? '' : readIdbKey(page, `sic-channels:${network.networkId}`);
};

/** Waits until the channels store has written `text` to IndexedDB: it debounces writes, so a burst of traffic keeps postponing them */
export const waitForPersistedChannels = async (page: Page, text: string): Promise<void> => {
  await expect.poll(() => readPersistedChannels(page), { timeout: 15_000 }).toContain(text);
};
