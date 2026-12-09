/**
 * Two-client integration test for the handshake.
 *
 * `session.ts` keeps key material in module-level state, so a second peer means
 * a genuinely separate module instance: `vi.resetModules()` plus `vi.doMock()`
 * gives each client its own copy with its own mocked wire. The two halves then
 * talk to each other through a fake IRC server, which is the only way to check
 * that the roles, the pinning and the directional keys actually line up rather
 * than merely agreeing with themselves.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { BodyKind, PROTOCOL_VERSION } from '../protocol';
import { E2eeState } from '../store/e2ee';

type SessionModule = typeof import('../session');
type StoreModule = typeof import('../store/e2ee');
type PinsModule = typeof import('../store/pins');

interface Client {
  nick: string;
  session: SessionModule;
  store: StoreModule;
  pins: PinsModule;
}

/** Lines a client handed to `ircSendRawMessage`, in order. */
const sent = new Map<string, string[]>();

/** Shared IndexedDB stand-in; identities are namespaced by network so clients don't collide. */
const idb = new Map<string, unknown>();

/** Toggles the auto-accept setting for the clients created after it is set. */
const autoOffer = { enabled: false };

/** Toggles the global E2EE switch; read lazily, so it also affects existing clients. */
const e2eeEnabled = { value: true };

/** Accounts the users store reports, so account-anchored pinning can be exercised. */
const accounts = new Map<string, string>();

const createClient = async (nick: string, network = `${nick}-net`): Promise<Client> => {
  sent.set(nick, []);

  vi.resetModules();

  vi.doMock('@/network/irc/network', () => ({
    ircSendRawMessage: (line: string): void => {
      sent.get(nick)?.push(line);
    },
  }));

  vi.doMock('@/features/settings/store/settings', () => ({
    getAutoOfferEncryption: (): boolean => autoOffer.enabled,
    getE2eeEnabled: (): boolean => e2eeEnabled.value,
  }));

  vi.doMock('@features/networks/store/networks', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@features/networks/store/networks')>()),
    getActiveNetworkId: (): string => network,
    getCaseMapping: (): string => 'ascii',
    getCurrentNick: (): string => nick,
    // 0 = server never sent ISUPPORT LINELEN; chunking falls back to the default.
    getLineLenLimit: (): number => 0,
  }));

  vi.doMock('@/features/users/store/users', () => ({
    getUser: (name: string): { account: string } | undefined => {
      const account = accounts.get(name.toLowerCase());
      return account === undefined ? undefined : { account };
    },
  }));

  vi.doMock('idb-keyval', () => ({
    get: async (key: string): Promise<unknown> => idb.get(key),
    set: async (key: string, value: unknown): Promise<void> => {
      idb.set(key, value);
    },
    del: async (key: string): Promise<void> => {
      idb.delete(key);
    },
  }));

  return {
    nick,
    session: await import('../session'),
    store: await import('../store/e2ee'),
    pins: await import('../store/pins'),
  };
};

const CTCP = '\x01';

interface WireLine {
  verb: 'PRIVMSG' | 'NOTICE';
  target: string;
  body: string;
}

/** Parse the CTCP lines a client emitted, ignoring anything that isn't one. */
const drain = (client: Client): WireLine[] => {
  const lines = sent.get(client.nick) ?? [];
  sent.set(client.nick, []);

  return lines.flatMap((line) => {
    const header = /^(PRIVMSG|NOTICE) (\S+) :/.exec(line);
    const start = line.indexOf(CTCP);
    const end = line.lastIndexOf(CTCP);
    if (!header || start === -1 || end <= start) {
      return [];
    }
    return [{ verb: header[1] as 'PRIVMSG' | 'NOTICE', target: header[2] ?? '', body: line.slice(start + 1, end) }];
  });
};

/** Deliver everything `from` has queued into `to`, as the IRC server would. */
const deliver = async (from: Client, to: Client): Promise<WireLine[]> => {
  const lines = drain(from);

  for (const line of lines) {
    const frame = (await import('../protocol')).parseCtcpFrame(line.body);
    if (frame === null || frame.type === 'cipher') {
      continue;
    }
    await to.session.handleHandshakeFrame(from.nick, frame, line.verb === 'PRIVMSG' ? 'privmsg' : 'notice');
  }

  return lines;
};

/** Run a full offer/accept exchange and leave both sides active. */
const completeHandshake = async (initiator: Client, responder: Client): Promise<void> => {
  await initiator.session.offerEncryption(responder.nick);
  await deliver(initiator, responder);
  await responder.session.acceptIncomingOffer(initiator.nick);
  await deliver(responder, initiator);
};

/** Send one encrypted message and return what the receiver decrypts. */
const sendAndReceive = async (
  from: Client,
  to: Client,
  text: string,
  kind: BodyKind = BodyKind.message,
): Promise<{ kind: BodyKind; text: string }> => {
  const { parseCtcpFrame } = await import('../protocol');

  await from.session.sendEncrypted(to.nick, text, kind);

  let received: { kind: BodyKind; text: string } | undefined;
  for (const line of drain(from)) {
    const frame = parseCtcpFrame(line.body);
    if (frame?.type !== 'cipher') {
      continue;
    }
    const result = to.session.acceptCipherChunk(from.nick, frame);
    if (result.status === 'complete') {
      received = await to.session.decryptSealed(from.nick, result.sealed);
    }
  }

  if (!received) {
    throw new Error('Message never completed reassembly');
  }

  return received;
};

describe('e2ee session', () => {
  beforeEach(() => {
    sent.clear();
    idb.clear();
    accounts.clear();
    autoOffer.enabled = false;
    e2eeEnabled.value = true;
    localStorage.clear();
  });

  afterEach(() => {
    vi.doUnmock('@/network/irc/network');
    vi.doUnmock('@/features/settings/store/settings');
    vi.doUnmock('@/features/users/store/users');
    vi.doUnmock('idb-keyval');
    vi.useRealTimers();
  });

  describe('handshake', () => {
    it('takes both sides to active and lets them exchange messages', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(bob.store.getSessionState('alice')).toBe(E2eeState.active);

      expect(await sendAndReceive(alice, bob, 'meet me at six')).toEqual({
        kind: BodyKind.message,
        text: 'meet me at six',
      });
      expect(await sendAndReceive(bob, alice, 'understood')).toEqual({
        kind: BodyKind.message,
        text: 'understood',
      });
    });

    it('shows each side the other real fingerprint', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      const aliceView = alice.store.getSession('bob');
      const bobView = bob.store.getSession('alice');

      expect(aliceView?.theirFingerprint).toBe(bobView?.myFingerprint);
      expect(bobView?.theirFingerprint).toBe(aliceView?.myFingerprint);
      expect(aliceView?.myFingerprint).not.toBe(aliceView?.theirFingerprint);
    });

    it('sends the offer as a PRIVMSG CTCP and the accept as a NOTICE CTCP', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      const offer = drain(alice);

      expect(offer).toHaveLength(1);
      expect(offer[0]).toMatchObject({ verb: 'PRIVMSG', target: 'bob' });
      expect(offer[0]?.body.startsWith(`SIC-E2EE OFFER ${PROTOCOL_VERSION} `)).toBe(true);

      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(offer[0]?.body ?? '');
      if (frame?.type !== 'offer') {
        throw new Error('expected an offer frame');
      }
      await bob.session.handleHandshakeFrame('alice', frame, 'privmsg');
      await bob.session.acceptIncomingOffer('alice');

      const accept = drain(bob);
      expect(accept[0]).toMatchObject({ verb: 'NOTICE', target: 'alice' });
      expect(accept[0]?.body.startsWith(`SIC-E2EE ACCEPT ${PROTOCOL_VERSION} `)).toBe(true);
    });

    it('parks an inbound offer in `incoming` until the user acts on it', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      await deliver(alice, bob);

      expect(bob.store.getSessionState('alice')).toBe(E2eeState.incoming);
      // Nothing sent back yet — accepting is the user's decision, not automatic.
      expect(drain(bob)).toHaveLength(0);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.offered);
    });

    it('carries a decline back to the initiator', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      await deliver(alice, bob);
      bob.session.declineIncomingOffer('alice');
      await deliver(bob, alice);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.declined);
      expect(bob.store.getSession('alice')).toBeUndefined();
    });

    it('ignores an ACCEPT that answers no offer of ours', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');
      const mallory = await createClient('mallory');

      // Mallory replays a well-formed ACCEPT at Alice, who never offered.
      await bob.session.offerEncryption('mallory');
      await deliver(bob, mallory);
      await mallory.session.acceptIncomingOffer('bob');
      const [accept] = drain(mallory);

      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(accept?.body ?? '');
      if (frame?.type !== 'accept') {
        throw new Error('expected an accept frame');
      }
      await alice.session.handleHandshakeFrame('mallory', frame, 'notice');

      expect(alice.store.getSessionState('mallory')).toBe(E2eeState.none);
    });

    it('rejects an offer arriving over the wrong verb', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      const [offer] = drain(alice);
      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(offer?.body ?? '');
      if (frame?.type !== 'offer') {
        throw new Error('expected an offer frame');
      }

      // An OFFER is a PRIVMSG by protocol; the same frame as a NOTICE must not drive state.
      await bob.session.handleHandshakeFrame('alice', frame, 'notice');

      expect(bob.store.getSessionState('alice')).toBe(E2eeState.none);
    });

    it('errors out when the peer speaks a version we do not', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      const [offer] = drain(alice);
      const body = (offer?.body ?? '').replace(`OFFER ${PROTOCOL_VERSION} `, 'OFFER 99 ');
      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(body);
      if (frame?.type !== 'offer') {
        throw new Error('expected an offer frame');
      }

      await bob.session.handleHandshakeFrame('alice', frame, 'privmsg');

      expect(bob.store.getSessionState('alice')).toBe(E2eeState.error);
    });

    it('gives up when the peer is not a SIC client and never answers', async () => {
      vi.useFakeTimers();
      const alice = await createClient('alice');

      await alice.session.offerEncryption('hexchatuser');
      expect(alice.store.getSessionState('hexchatuser')).toBe(E2eeState.offered);

      await vi.advanceTimersByTimeAsync(61_000);

      expect(alice.store.getSessionState('hexchatuser')).toBe(E2eeState.error);
    });

    it('lets a late accept win when it arrives just before the timeout fires', async () => {
      vi.useFakeTimers();
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      await vi.advanceTimersByTimeAsync(61_000);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
    });

    it('still completes the handshake from an accept that arrives after the wait already timed out', async () => {
      // A slow link or a peer who took a moment to click Accept: our own wait
      // gives up and shows an error before their reply is actually delivered.
      // The keys must not have been thrown away for this to still work.
      vi.useFakeTimers();
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      await deliver(alice, bob);

      await vi.advanceTimersByTimeAsync(61_000);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.error);

      await bob.session.acceptIncomingOffer('alice');
      await deliver(bob, alice);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(await sendAndReceive(alice, bob, 'hello after the timeout')).toEqual({
        kind: BodyKind.message,
        text: 'hello after the timeout',
      });
    });

    it('does not resurrect a timed-out offer once the user has cancelled it', async () => {
      vi.useFakeTimers();
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      await deliver(alice, bob);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.error);

      alice.session.endSession('bob', false);

      await bob.session.acceptIncomingOffer('alice');
      await deliver(bob, alice);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.none);
    });
  });

  describe('re-handshaking', () => {
    it('resolves simultaneous offers into one session both sides can use', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      // Neither has seen the other's offer yet — this is the glare case.
      await alice.session.offerEncryption('bob');
      await bob.session.offerEncryption('alice');

      await deliver(alice, bob);
      await deliver(bob, alice);
      await deliver(bob, alice);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(bob.store.getSessionState('alice')).toBe(E2eeState.active);

      // The real failure this guards against was two "active" sessions built
      // from different ephemeral pairs: both padlocks on, nothing decryptable.
      expect(await sendAndReceive(alice, bob, 'glare survived')).toEqual({
        kind: BodyKind.message,
        text: 'glare survived',
      });
      expect(await sendAndReceive(bob, alice, 'both directions')).toEqual({
        kind: BodyKind.message,
        text: 'both directions',
      });
    });

    it('settles glare the same way regardless of which side is asked first', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await alice.session.offerEncryption('bob');
      await bob.session.offerEncryption('alice');

      // Deliver in the opposite order to the previous test.
      await deliver(bob, alice);
      await deliver(alice, bob);
      await deliver(bob, alice);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(bob.store.getSessionState('alice')).toBe(E2eeState.active);
      expect(await sendAndReceive(alice, bob, 'still fine')).toEqual({
        kind: BodyKind.message,
        text: 'still fine',
      });
    });

    it('shows an offer under way before its keys are made, and sends it once they are', async () => {
      const alice = await createClient('alice');
      await createClient('bob');

      const offering = alice.session.offerEncryption('bob');
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.offered);
      expect(drain(alice)).toHaveLength(0);

      await offering;
      expect(drain(alice).map((line) => line.verb)).toEqual(['PRIVMSG']);
    });

    it('sends nothing for an offer ended while its keys were made', async () => {
      const alice = await createClient('alice');
      await createClient('bob');

      const offering = alice.session.offerEncryption('bob');
      alice.session.endSession('bob', false);
      await offering;

      expect(drain(alice)).toHaveLength(0);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.none);
    });

    it('drops its own offer when it gave way to the peer\'s while its keys were made', async () => {
      let releaseKeys = (): void => {};
      const keysHeld = new Promise<void>((resolve) => { releaseKeys = resolve; });
      vi.doMock('../crypto', async (importOriginal) => {
        const actual = await importOriginal<typeof import('../crypto')>();
        let calls = 0;
        // Bob's own offer is the first to ask for keys
        return { ...actual, generateEphemeral: async () => (++calls === 1 ? keysHeld.then(actual.generateEphemeral) : actual.generateEphemeral()) };
      });
      const bob = await createClient('bob');
      vi.doUnmock('../crypto');
      const alice = await createClient('alice');

      const bobOffering = bob.session.offerEncryption('alice');
      await alice.session.offerEncryption('bob');
      // Glare: the higher nick gives way, answering Alice's offer at once
      await deliver(alice, bob);
      releaseKeys();
      await bobOffering;

      expect((await deliver(bob, alice)).map((line) => line.verb)).toEqual(['NOTICE']);
      expect(bob.store.getSessionState('alice')).toBe(E2eeState.active);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(await sendAndReceive(bob, alice, 'one session')).toEqual({ kind: BodyKind.message, text: 'one session' });
    });

    // Characterisation, not a regression guard: the store and the key material
    // already moved together here. Pinned so a future change to the re-offer
    // path cannot let the window keep a padlock it can no longer back.
    it('does not keep claiming an active session when the peer offers again', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);

      // Bob restarts and asks to start over; Alice still holds the old session.
      bob.session.endAllSessions();
      await bob.session.offerEncryption('alice');
      await deliver(bob, alice);

      // The store and the key material must agree. Previously the offer
      // overwrote the keys while the store still read `active`, so the window
      // kept its padlock and every send threw.
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.incoming);
      await expect(alice.session.sendEncrypted('bob', 'no session', BodyKind.message)).rejects.toThrow();
    });

    it('recovers to a working session after the peer re-offers', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      bob.session.endAllSessions();
      await bob.session.offerEncryption('alice');
      await deliver(bob, alice);

      await alice.session.acceptIncomingOffer('bob');
      await deliver(alice, bob);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(await sendAndReceive(alice, bob, 'recovered')).toEqual({
        kind: BodyKind.message,
        text: 'recovered',
      });
    });

    it('still refuses a re-offer carrying a different identity key', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      // Someone else answers to `bob` and offers to start over.
      const impostor = await createClient('bob', 'impostor-net');
      await impostor.session.offerEncryption('alice');
      const [offer] = drain(impostor);
      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(offer?.body ?? '');
      if (frame?.type !== 'offer') {
        throw new Error('expected an offer frame');
      }
      await alice.session.handleHandshakeFrame('bob', frame, 'privmsg');

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.fingerprintChanged);
    });
  });

  describe('resume after reconnect', () => {
    it('re-offers to a peer we were encrypted with once they are seen online again', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);

      // Connection drops: every session is torn down, nothing is sent.
      alice.session.endAllSessions();
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.none);
      expect(drain(alice)).toHaveLength(0);

      // Reconnected, and MONITOR reports bob online again.
      await alice.session.resumePendingEncryption('bob');

      const lines = drain(alice);
      expect(lines).toHaveLength(1);
      expect(lines[0]?.verb).toBe('PRIVMSG');
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.offered);
    });

    it('drives the re-offer through to a working session with no user action', async () => {
      autoOffer.enabled = true; // a pinned peer auto-accepts
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions();
      bob.session.endAllSessions();

      await alice.session.resumePendingEncryption('bob');
      await deliver(alice, bob); // OFFER -> bob auto-accepts (pinned + autoOffer)
      await deliver(bob, alice); // ACCEPT -> alice completes

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(bob.store.getSessionState('alice')).toBe(E2eeState.active);
      expect(await sendAndReceive(alice, bob, 'back on')).toEqual({
        kind: BodyKind.message,
        text: 'back on',
      });
    });

    it('re-offers only once per drop', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions();

      await alice.session.resumePendingEncryption('bob');
      expect(drain(alice)).toHaveLength(1);

      await alice.session.resumePendingEncryption('bob');
      expect(drain(alice)).toHaveLength(0);
    });

    it('does not re-offer to a peer there was never an active session with', async () => {
      const alice = await createClient('alice');
      await createClient('bob');

      await alice.session.offerEncryption('bob'); // offered, never accepted
      drain(alice);
      alice.session.endAllSessions();

      await alice.session.resumePendingEncryption('bob');
      expect(drain(alice)).toHaveLength(0);
    });

    it('does not re-offer when E2EE has been switched off globally', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions();

      e2eeEnabled.value = false;
      await alice.session.resumePendingEncryption('bob');
      expect(drain(alice)).toHaveLength(0);
    });

    it('does not re-offer after the user deliberately turned encryption off', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions(); // drop: bob captured as a resume candidate
      alice.session.endSession('bob'); // user picks "Turn off" in the plaintext window
      drain(alice);

      await alice.session.resumePendingEncryption('bob');
      expect(drain(alice)).toHaveLength(0);
    });

    it('stands down if the peer re-offered first', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions();
      bob.session.endAllSessions();

      await bob.session.offerEncryption('alice');
      await deliver(bob, alice);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.incoming);

      await alice.session.resumePendingEncryption('bob');
      expect(drain(alice)).toHaveLength(0);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.incoming);
    });

    it('keeps the candidates when endAllSessions runs again after the store is cleared', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      // One disconnect tears sessions down more than once: the close handler,
      // then again from ircReconnect. The second pass has nothing active left
      // to snapshot and must not wipe what the first pass captured.
      alice.session.endAllSessions();
      alice.session.endAllSessions();

      await alice.session.resumePendingEncryption('bob');

      expect(drain(alice)).toHaveLength(1);
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.offered);
    });
  });

  describe('pinning', () => {
    it('pins the peer identity on first contact', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      const pin = alice.pins.getPin('alice-net', 'nick:bob');
      expect(pin?.fingerprint).toBe(bob.store.getSession('alice')?.myFingerprint);
      expect(pin?.verified).toBe(false);
    });

    it('pins under the same casemapping the session key uses, not a hardcoded default', async () => {
      // Test clients use ascii casemapping (see createClient's settings mock),
      // which leaves `[`/`]` alone. rfc1459 — foldName's own default when no
      // mapping is passed — folds `[` to `{`, so a peer key built without
      // consulting the real casemapping would land on `nick:bob{1}` instead
      // of the `nick:bob[1]` the session itself is keyed under, and every
      // later pin lookup for this peer would silently miss.
      const alice = await createClient('alice');
      const bob = await createClient('bob[1]');

      await completeHandshake(alice, bob);

      expect(alice.pins.getPin('alice-net', 'nick:bob[1]')).toBeDefined();
    });

    it('pins a peer with a services account under the account and the nick', async () => {
      accounts.set('bob', 'BobAccount');
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      expect(alice.pins.getPin('alice-net', 'account:bobaccount')?.identityKeyB64).toBeDefined();
      expect(alice.pins.getPin('alice-net', 'nick:bob')).toEqual(alice.pins.getPin('alice-net', 'account:bobaccount'));
    });

    /** Bob, logged in to his account, has a session with Alice; then it ends */
    const pinBobByAccount = async (): Promise<{ alice: Client; realFingerprint: string | undefined }> => {
      accounts.set('bob', 'BobAccount');
      const alice = await createClient('alice');
      const bob = await createClient('bob');
      await completeHandshake(alice, bob);
      const realFingerprint = alice.store.getSession('bob')?.theirFingerprint;
      alice.session.endSession('bob', false);
      drain(alice);
      return { alice, realFingerprint };
    };

    /** Someone with another identity key offers to Alice as `bob` */
    const offerAsImpostor = async (alice: Client): Promise<void> => {
      const impostor = await createClient('bob', 'impostor-net');
      await impostor.session.offerEncryption('alice');
      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(drain(impostor)[0]?.body ?? '');
      if (frame?.type !== 'offer') {
        throw new Error('expected an offer frame');
      }
      await alice.session.handleHandshakeFrame('bob', frame, 'privmsg');
    };

    it('warns when someone not logged in takes the nick of a peer pinned by account', async () => {
      const { alice, realFingerprint } = await pinBobByAccount();
      accounts.delete('bob');

      await offerAsImpostor(alice);

      expect(alice.store.getSession('bob')).toMatchObject({ state: E2eeState.fingerprintChanged, expectedFingerprint: realFingerprint });
    });

    it('warns when someone logged in to another account takes the nick', async () => {
      const { alice, realFingerprint } = await pinBobByAccount();
      accounts.set('bob', 'MalloryAccount');

      await offerAsImpostor(alice);

      expect(alice.store.getSession('bob')).toMatchObject({ state: E2eeState.fingerprintChanged, expectedFingerprint: realFingerprint });
    });

    it('trusts the account\'s pin over a nick someone else held before', async () => {
      const alice = await createClient('alice');
      const carol = await createClient('bob', 'carol-net');
      await completeHandshake(alice, carol);
      alice.session.endSession('bob', false);
      drain(alice);
      // Bob, logged in, first talks to Alice as `bobby`; one identity per network
      accounts.set('bobby', 'BobAccount');
      await completeHandshake(alice, await createClient('bobby', 'bob-net'));
      alice.session.endSession('bobby', false);
      drain(alice);

      accounts.set('bob', 'BobAccount');
      await completeHandshake(alice, await createClient('bob', 'bob-net'));

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
      expect(alice.pins.getPin('alice-net', 'nick:bob')?.identityKeyB64).toBe(alice.pins.getPin('alice-net', 'account:bobaccount')?.identityKeyB64);
    });

    it('blocks instead of re-keying when the identity behind a nick changes', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      const realFingerprint = alice.store.getSession('bob')?.theirFingerprint;
      alice.session.endSession('bob', false);
      drain(alice);

      // Someone else now holds the nick `bob` — a different identity key.
      const impostor = await createClient('bob', 'impostor-net');
      await impostor.session.offerEncryption('alice');
      const [offer] = drain(impostor);
      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(offer?.body ?? '');
      if (frame?.type !== 'offer') {
        throw new Error('expected an offer frame');
      }
      await alice.session.handleHandshakeFrame('bob', frame, 'privmsg');

      const session = alice.store.getSession('bob');
      expect(session?.state).toBe(E2eeState.fingerprintChanged);
      expect(session?.expectedFingerprint).toBe(realFingerprint);
      expect(session?.theirFingerprint).not.toBe(realFingerprint);
    });

    it('accepts the same peer again without re-prompting about the fingerprint', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);
      bob.session.endSession('alice', false);
      drain(alice);
      drain(bob);

      await completeHandshake(alice, bob);

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
    });

    it('remembers that the user verified a fingerprint out of band', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.markVerified('bob', true);

      expect(alice.store.getSession('bob')?.verified).toBe(true);
      expect(alice.pins.getPin('alice-net', 'nick:bob')?.verified).toBe(true);

      alice.session.endSession('bob', false);
      bob.session.endSession('alice', false);
      drain(alice);
      drain(bob);
      await completeHandshake(alice, bob);

      expect(alice.store.getSession('bob')?.verified).toBe(true);
    });
  });

  describe('plaintext downgrade warning', () => {
    it('stays quiet for a peer we have never encrypted with', async () => {
      const alice = await createClient('alice');

      expect(alice.session.hasPinnedPeer('stranger')).toBe(false);
      expect(alice.session.shouldWarnPlaintext('stranger')).toBe(false);
    });

    it('warns once a peer has been pinned and the conversation is in the clear', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(false);

      // An injected RESET is exactly how an attacker forces plaintext.
      const { parseCtcpFrame } = await import('../protocol');
      const reset = parseCtcpFrame('SIC-E2EE RESET');
      if (reset?.type !== 'reset') {
        throw new Error('expected a reset frame');
      }
      await alice.session.handleHandshakeFrame('bob', reset, 'notice');

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.none);
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(true);
    });

    it('warns when a handshake never happens at all, which is the silent case', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions();

      // Fresh connection, pin survives, no session was ever established because
      // the offers were dropped in transit.
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(true);
    });

    it('stops warning once the user accepts the plaintext conversation', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(true);

      alice.session.acknowledgePlaintext('bob');

      expect(alice.session.shouldWarnPlaintext('bob')).toBe(false);
    });

    it('warns again after encryption comes back and is lost a second time', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);
      alice.session.acknowledgePlaintext('bob');
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(false);

      // Re-encrypting spends the acknowledgement: a later loss is news again.
      bob.session.endAllSessions();
      drain(alice);
      drain(bob);
      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);

      expect(alice.session.shouldWarnPlaintext('bob')).toBe(true);
    });

    it('does not warn while a handshake is in progress or already flagged', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);
      drain(alice);

      // Offering again puts a more specific banner on screen; this one defers.
      await alice.session.offerEncryption('bob');
      expect(alice.store.getSessionState('bob')).toBe(E2eeState.offered);
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(false);
    });

    it('forgets acknowledgements on disconnect', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);
      alice.session.acknowledgePlaintext('bob');

      alice.session.endAllSessions();

      // A new connection is a new conversation; the pin outlives it, the
      // "plaintext is fine here" decision does not.
      expect(alice.session.shouldWarnPlaintext('bob')).toBe(true);
    });

    it('keys the warning per peer', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endSession('bob', false);
      alice.session.acknowledgePlaintext('bob');

      expect(alice.session.shouldWarnPlaintext('bob')).toBe(false);
      expect(alice.session.shouldWarnPlaintext('carol')).toBe(false);
      expect(alice.session.hasPinnedPeer('bob')).toBe(true);
    });
  });

  describe('messaging', () => {
    it('round-trips an action so /me stays encrypted', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      expect(await sendAndReceive(alice, bob, 'waves', BodyKind.action)).toEqual({
        kind: BodyKind.action,
        text: 'waves',
      });
    });

    it('splits a long message across frames and reassembles it', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');
      const long = 'żółć '.repeat(150);

      await completeHandshake(alice, bob);

      // Confirm it really is multi-frame before asserting the round trip, so this
      // keeps testing reassembly rather than quietly becoming a single-frame case.
      await alice.session.sendEncrypted('bob', long, BodyKind.message);
      expect(drain(alice).length).toBeGreaterThan(1);

      expect(await sendAndReceive(alice, bob, long)).toEqual({ kind: BodyKind.message, text: long });
    });

    it('never puts the plaintext on the wire', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      await alice.session.sendEncrypted('bob', 'the password is hunter2', BodyKind.message);

      for (const line of sent.get('alice') ?? []) {
        expect(line).not.toContain('hunter2');
      }
    });

    it('refuses to send when there is no session, rather than falling back to plaintext', async () => {
      const alice = await createClient('alice');

      await expect(alice.session.sendEncrypted('bob', 'secret', BodyKind.message)).rejects.toThrow(/No active/);
    });

    it('reports a cipher frame from a peer we have no session with', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      await alice.session.sendEncrypted('bob', 'hello', BodyKind.message);
      const [line] = drain(alice);

      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(line?.body ?? '');
      if (frame?.type !== 'cipher') {
        throw new Error('expected a cipher frame');
      }

      bob.session.endSession('alice', false);
      expect(bob.session.acceptCipherChunk('alice', frame).status).toBe('noSession');
    });

    it('drops our own frames echoed back by the server', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      await alice.session.sendEncrypted('bob', 'hello', BodyKind.message);
      const [line] = drain(alice);

      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(line?.body ?? '');
      if (frame?.type !== 'cipher') {
        throw new Error('expected a cipher frame');
      }

      // With echo-message the server hands the frame straight back to us.
      expect(alice.session.acceptCipherChunk('bob', frame).status).toBe('echo');
    });

    it('fails to decrypt a tampered frame instead of showing altered text', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      await alice.session.sendEncrypted('bob', 'transfer 100', BodyKind.message);
      const [line] = drain(alice);

      const { parseCtcpFrame } = await import('../protocol');
      const frame = parseCtcpFrame(line?.body ?? '');
      if (frame?.type !== 'cipher') {
        throw new Error('expected a cipher frame');
      }

      const tampered = { ...frame, chunk: `${frame.chunk.slice(0, -4)}AAAA` };
      const result = bob.session.acceptCipherChunk('alice', tampered);
      if (result.status !== 'complete') {
        throw new Error('expected reassembly to complete');
      }

      await expect(bob.session.decryptSealed('alice', result.sealed)).rejects.toThrow();
    });
  });

  describe('replays', () => {
    /** Alice's next message to Bob, sealed and reassembled on Bob's side, not yet decrypted */
    const sealedFromAliceToBob = async (alice: Client, bob: Client, text: string): Promise<string> => {
      const { parseCtcpFrame } = await import('../protocol');
      await alice.session.sendEncrypted('bob', text, BodyKind.message);
      for (const line of drain(alice)) {
        const frame = parseCtcpFrame(line.body);
        const result = frame?.type === 'cipher' ? bob.session.acceptCipherChunk('alice', frame) : undefined;
        if (result?.status === 'complete') {
          return result.sealed;
        }
      }
      throw new Error('Message never completed reassembly');
    };

    it('refuses a message replayed into the session', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');
      await completeHandshake(alice, bob);
      const sealed = await sealedFromAliceToBob(alice, bob, 'transfer 100');
      await bob.session.decryptSealed('alice', sealed);

      await expect(bob.session.decryptSealed('alice', sealed)).rejects.toThrow(/replayed/i);
    });

    it('accepts messages whose decryption finishes out of order', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');
      await completeHandshake(alice, bob);
      const first = await sealedFromAliceToBob(alice, bob, 'first');
      const second = await sealedFromAliceToBob(alice, bob, 'second');

      await expect(bob.session.decryptSealed('alice', second)).resolves.toEqual({ kind: BodyKind.message, text: 'second' });
      await expect(bob.session.decryptSealed('alice', first)).resolves.toEqual({ kind: BodyKind.message, text: 'first' });
    });

    it('counts afresh in a new session', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');
      await completeHandshake(alice, bob);
      await bob.session.decryptSealed('alice', await sealedFromAliceToBob(alice, bob, 'old session'));

      alice.session.endSession('bob', false);
      bob.session.endSession('alice', false);
      drain(alice);
      await completeHandshake(alice, bob);

      await expect(bob.session.decryptSealed('alice', await sealedFromAliceToBob(alice, bob, 'new session')))
        .resolves.toEqual({ kind: BodyKind.message, text: 'new session' });
    });
  });

  describe('teardown', () => {
    it('tells the peer when a session ends', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      drain(alice);
      alice.session.endSession('bob');

      const lines = drain(alice);
      expect(lines[0]).toMatchObject({ verb: 'NOTICE', target: 'bob', body: 'SIC-E2EE RESET' });
      expect(alice.store.getSession('bob')).toBeUndefined();
    });

    it('closes the session on the far side when a RESET arrives', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      drain(bob);
      alice.session.endSession('bob');
      await deliver(alice, bob);

      expect(bob.store.getSession('alice')).toBeUndefined();
    });

    it('drops the session when the peer renames rather than following the new nick', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.handlePeerRename('bob', 'bob_away');

      expect(alice.store.getSession('bob')).toBeUndefined();
      expect(alice.store.getSessionState('bob_away')).toBe(E2eeState.error);
      await expect(alice.session.sendEncrypted('bob_away', 'still safe?', BodyKind.message)).rejects.toThrow();
    });

    it('fails a pending offer immediately when the peer turns out not to exist', async () => {
      const alice = await createClient('alice');

      await alice.session.offerEncryption('ghost');
      expect(alice.store.getSessionState('ghost')).toBe(E2eeState.offered);

      alice.session.handlePeerOffline('ghost');

      expect(alice.store.getSessionState('ghost')).toBe(E2eeState.error);
    });

    it('ignores a stray no-such-nick reply that does not match a pending offer', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.handlePeerOffline('bob');

      expect(alice.store.getSessionState('bob')).toBe(E2eeState.active);
    });

    it('clears everything on disconnect', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);
      alice.session.endAllSessions();

      expect(alice.store.getSession('bob')).toBeUndefined();
      await expect(alice.session.sendEncrypted('bob', 'hello', BodyKind.message)).rejects.toThrow();
    });

    it('treats nicks case-insensitively, as IRC does', async () => {
      const alice = await createClient('alice');
      const bob = await createClient('bob');

      await completeHandshake(alice, bob);

      expect(alice.store.isSessionActive('BOB')).toBe(true);
      expect(await sendAndReceive(alice, bob, 'case folds')).toEqual({
        kind: BodyKind.message,
        text: 'case folds',
      });
    });
  });
});
