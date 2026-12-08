import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import * as net from 'node:net';
import * as tls from 'node:tls';
import { PASSWORD_FILE } from './global-setup';
import { testServer } from './test-server';

/**
 * Pattern to match RPL_WELCOME (001) from a server
 *
 * - Optional IRCv3 message tags (@key=value;... ) at the start
 * - Server prefix starting with :
 * - Source must not contain ! or @ (those indicate a user hostmask)
 * - Command must be exactly 001
 */
const RPL_WELCOME_PATTERN = /^(@\S+ )?:[^\s!@]+ 001 /;

/** Pattern to match ERR_NICKNAMEINUSE (433) from a server */
const ERR_NICKNAMEINUSE_PATTERN = /^(@\S+ )?:[^\s!@]+ 433 /;

/** IRC line terminator */
const IRC_LINE_ENDING = '\r\n';

/** Maximum receive buffer size before dropping the connection (2MB) */
const MAX_RECEIVE_BUFFER_SIZE = 2 * 1024 * 1024;

/** Interval for sending PING keepalive messages (30 seconds) */
const PING_INTERVAL_MS = 30000;

/** Timeout for TCP/TLS connection establishment (30 seconds) */
const CONNECTION_TIMEOUT_MS = 30000;

/** Default timeout for receiving server response after sending PING (120 seconds) */
const DEFAULT_PONG_TIMEOUT_MS = 120000;

/** Timeout for CAP LS response before retrying (10 seconds) */
const CAP_RESPONSE_TIMEOUT_MS = 10000;

/** Maximum number of CAP LS retries */
const CAP_MAX_RETRIES = 2;

/**
 * Matches a CAP LS line from the server (with or without server prefix).
 * Captures an optional continuation marker (* after LS) in group 1.
 * Formats:
 *   CAP * LS * :caps...          (no server prefix, continuation)
 *   CAP * LS :caps...            (no server prefix, final)
 *   :server CAP nick LS * :caps  (with server prefix, continuation)
 *   :server CAP nick LS :caps    (with server prefix, final)
 */
const CAP_LS_PATTERN = /(?:^|\s)CAP \S+ LS(\s\*)?\s*:?(.*)/;
const CAP_ACK_PATTERN = /(?:^|\s)CAP \S+ ACK\s/;
const AUTHENTICATE_CONTINUE_PATTERN = /^(@\S+ )?(:\S+ )?AUTHENTICATE \+$/;
/** RPL_SASLSUCCESS (903) */
const RPL_SASLSUCCESS_PATTERN = /^(@\S+ )?:[^\s!@]+ 903 /;
/** ERR_NICKLOCKED (902), ERR_SASLFAIL (904), ERR_SASLTOOLONG (905), ERR_SASLABORTED (906) */
const ERR_SASL_PATTERN = /^(@\S+ )?:[^\s!@]+ 90[2456] /;

/** Strip CR/LF to prevent IRC line injection */
const stripCRLF = (input: string): string => input.replace(/[\r\n]/g, '');

interface RawIrcClientOptions {
  host: string;
  port: number;
  nick: string;
  password?: string;
  username: string;
  gecos: string;
  encoding?: BufferEncoding;
  tls?: boolean;
  pongTimeout?: number;
  /** Capabilities to request from the server during CAP negotiation */
  requestCaps?: string[];
  /** Log in with SASL PLAIN during registration */
  sasl?: SaslCredentials;
}

export interface SaslCredentials {
  account: string;
  password: string;
}

/**
 * Raw IRC client (TCP connection with CAP negotiation and auto-registration).
 * Not exported — use IrcClient for the async test helper API.
 */
class RawIrcClient extends EventEmitter {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private receiveBuffer = Buffer.alloc(0);
  private characterEncoding: BufferEncoding = 'utf8';
  private pingIntervalTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private pongTimeoutMs = DEFAULT_PONG_TIMEOUT_MS;
  private capResponseTimer: ReturnType<typeof setTimeout> | null = null;
  private capRetryCount = 0;
  private capResponseReceived = false;
  private capEndSent = false;
  private requestedCaps: string[] = [];
  private availableCaps: string[] = [];
  private sasl?: SaslCredentials;

  get connected(): boolean {
    return this.socket?.writable ?? false;
  }

  connect(options: RawIrcClientOptions): void {
    this.destroy();

    this.characterEncoding = options.encoding ?? 'utf8';
    this.receiveBuffer = Buffer.alloc(0);
    this.pongTimeoutMs = (options.pongTimeout ?? 120) * 1000;

    const socket = options.tls
      ? tls.connect({ host: options.host, port: options.port, rejectUnauthorized: true })
      : net.connect({ host: options.host, port: options.port });

    this.socket = socket;

    socket.setTimeout(CONNECTION_TIMEOUT_MS);
    socket.once('timeout', () => socket.destroy(new Error('Connection timed out')));
    socket.once('connect', () => this.handleSocketConnected(options));
    socket.on('data', (data: Buffer) => this.handleIncomingData(data));
    socket.on('close', () => this.handleSocketClosed());
    socket.on('error', (error: Error) => this.emit('error', error));
  }

  private handleSocketConnected(options: RawIrcClientOptions): void {
    this.socket?.setTimeout(0);
    this.emit('socket connected');
    this.capRetryCount = 0;
    this.capResponseReceived = false;
    this.capEndSent = false;
    this.sasl = options.sasl;
    this.requestedCaps = [...(options.requestCaps ?? []), ...(options.sasl ? ['sasl'] : [])];
    this.availableCaps = [];
    this.send('CAP LS 302');
    this.startCapResponseTimer();
    if (options.password) {
      this.send(`PASS ${stripCRLF(options.password)}`);
    }
    this.send(`NICK ${stripCRLF(options.nick)}`);
    this.send(`USER ${stripCRLF(options.username)} 0 * :${stripCRLF(options.gecos)}`);
    this.startPingTimer();
  }

  private startCapResponseTimer(): void {
    this.clearCapResponseTimer();
    this.capResponseTimer = setTimeout(() => {
      if (this.capResponseReceived) return;
      if (this.capRetryCount < CAP_MAX_RETRIES) {
        this.capRetryCount++;
        this.send('CAP LS 302');
        this.startCapResponseTimer();
      }
    }, CAP_RESPONSE_TIMEOUT_MS);
  }

  private clearCapResponseTimer(): void {
    if (this.capResponseTimer) {
      clearTimeout(this.capResponseTimer);
      this.capResponseTimer = null;
    }
  }

  private handleIncomingData(data: Buffer): void {
    this.receiveBuffer = Buffer.concat([this.receiveBuffer, data]);

    let lineEndIndex: number;
    while ((lineEndIndex = this.receiveBuffer.indexOf(IRC_LINE_ENDING)) !== -1) {
      const line = this.receiveBuffer.subarray(0, lineEndIndex).toString(this.characterEncoding);
      this.receiveBuffer = this.receiveBuffer.subarray(lineEndIndex + 2);
      if (line.length > 0) this.handleIrcLine(line);
    }

    if (this.receiveBuffer.length > MAX_RECEIVE_BUFFER_SIZE) {
      this.socket?.destroy(new Error('Receive buffer overflow'));
    }
  }

  private handleIrcLine(line: string): void {
    this.clearPongTimeout();
    this.emit('raw', line, true);

    if (line.startsWith('PING ')) {
      this.send(`PONG ${line.slice(5)}`);
      return;
    }

    const capLsMatch = CAP_LS_PATTERN.exec(line);
    if (capLsMatch) {
      if (!this.capResponseReceived) {
        this.capResponseReceived = true;
        this.clearCapResponseTimer();
      }
      // Collect available caps from this LS line
      const capsString = capLsMatch[2] ?? '';
      for (const cap of capsString.split(' ')) {
        const name = cap.split('=')[0];
        if (name) this.availableCaps.push(name);
      }
      const isContinuation = capLsMatch[1] !== undefined;
      if (!isContinuation && !this.capEndSent) {
        // Request any desired caps that the server advertises
        const toRequest = this.requestedCaps.filter((c) => this.availableCaps.includes(c));
        if (toRequest.length > 0) {
          this.send(`CAP REQ :${toRequest.join(' ')}`);
          // CAP END will be sent after ACK
        } else {
          this.capEndSent = true;
          this.send('CAP END');
        }
      }
      return;
    }

    if (CAP_ACK_PATTERN.test(line)) {
      if (this.sasl && /[ :]sasl(\s|$)/.test(line)) {
        this.send('AUTHENTICATE PLAIN');
      } else {
        this.endCapNegotiation();
      }
      return;
    }

    if (this.sasl && AUTHENTICATE_CONTINUE_PATTERN.test(line)) {
      const { account, password } = this.sasl;
      this.send(`AUTHENTICATE ${Buffer.from(`${account}\0${account}\0${password}`).toString('base64')}`);
      return;
    }

    if (RPL_SASLSUCCESS_PATTERN.test(line)) {
      this.endCapNegotiation();
      return;
    }

    if (ERR_SASL_PATTERN.test(line)) {
      this.emit('error', new Error(`SASL login failed: ${line}`));
      this.endCapNegotiation();
      return;
    }

    if (RPL_WELCOME_PATTERN.test(line)) {
      this.emit('connected');
    }

    if (ERR_NICKNAMEINUSE_PATTERN.test(line)) {
      this.emit('nick_in_use');
    }
  }

  private endCapNegotiation(): void {
    if (!this.capEndSent) {
      this.capEndSent = true;
      this.send('CAP END');
    }
  }

  send(line: string): void {
    if (this.socket?.writable) {
      this.socket.write(`${stripCRLF(line)}${IRC_LINE_ENDING}`);
      this.emit('raw', line, false);
    }
  }

  private handleSocketClosed(): void {
    this.stopPingTimer();
    this.clearCapResponseTimer();
    this.emit('close');
  }

  private startPingTimer(): void {
    this.pingIntervalTimer = setInterval(() => {
      this.send(`PING :${Date.now()}`);
      this.clearPongTimeout();
      this.pongTimeoutTimer = setTimeout(() => {
        this.socket?.destroy(new Error('PONG timeout: server unresponsive'));
      }, this.pongTimeoutMs);
    }, PING_INTERVAL_MS);
  }

  private clearPongTimeout(): void {
    if (this.pongTimeoutTimer) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private stopPingTimer(): void {
    if (this.pingIntervalTimer) {
      clearInterval(this.pingIntervalTimer);
      this.pingIntervalTimer = null;
    }
    this.clearPongTimeout();
  }

  quit(message?: string): void {
    if (this.socket?.writable) {
      this.send(message ? `QUIT :${message}` : 'QUIT');
      this.socket.end();
    }
    this.stopPingTimer();
    this.clearCapResponseTimer();
  }

  destroy(): void {
    this.stopPingTimer();
    this.clearCapResponseTimer();
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }
}

/**
 * Async test helper wrapping RawIrcClient with promise-based connect/join/setTopic.
 */
export class IrcClient {
  private readonly client: RawIrcClient;
  readonly nick: string;
  private readonly password?: string;
  private readonly requestCaps?: string[];
  private readonly sasl?: SaslCredentials;
  private roundTrips = 0;

  constructor(nick: string, password?: string, requestCaps?: string[], sasl?: SaslCredentials) {
    this.nick = nick;
    this.password = password;
    this.requestCaps = requestCaps;
    this.sasl = sasl;
    this.client = new RawIrcClient();
  }

  async connect(host = '127.0.0.1', port = testServer().ircPort): Promise<void> {
    return new Promise((resolve, reject) => {
      let nickAttempt = 0;
      const tryNick = () => this.nick + (nickAttempt > 0 ? String(nickAttempt) : '');

      const onNickInUse = () => {
        nickAttempt++;
        if (nickAttempt > 5) {
          this.client.off('nick_in_use', onNickInUse);
          reject(new Error(`Nick ${this.nick} and variants are all in use`));
          return;
        }
        this.client.send(`NICK ${tryNick()}`);
      };

      this.client.on('nick_in_use', onNickInUse);
      this.client.once('connected', () => {
        this.client.off('nick_in_use', onNickInUse);
        resolve();
      });
      this.client.once('error', (err) => {
        this.client.off('nick_in_use', onNickInUse);
        reject(err);
      });
      this.client.connect({ host, port, nick: this.nick, password: this.password, username: this.nick, gecos: this.nick, requestCaps: this.requestCaps, sasl: this.sasl });
    });
  }

  send(line: string): void {
    this.client.send(line);
  }

  async join(channel: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out joining ${channel}`)), 10_000);
      this.client.on('raw', function handler(this: IrcClient, line: string) {
        if (line.includes('JOIN') && line.toLowerCase().includes(channel.toLowerCase())) {
          clearTimeout(timer);
          this.client.off('raw', handler);
          resolve();
        }
      }.bind(this));
      this.client.send(`JOIN ${channel}`);
    });
  }

  async setTopic(channel: string, topic: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out setting topic on ${channel}`)), 10_000);
      this.client.on('raw', function handler(this: IrcClient, line: string) {
        if ((line.includes('TOPIC') || line.includes('332')) && line.toLowerCase().includes(channel.toLowerCase())) {
          clearTimeout(timer);
          this.client.off('raw', handler);
          resolve();
        }
      }.bind(this));
      this.client.send(`TOPIC ${channel} :${topic}`);
    });
  }

  sendMessage(target: string, message: string): void {
    this.client.send(`PRIVMSG ${target} :${message}`);
  }

  /**
   * Record every line the server sends us from now on.
   *
   * Needed to assert what actually crossed the wire — an E2EE test that only
   * checks the UI proves nothing about whether the plaintext leaked.
   */
  captureLines(): { lines: string[]; stop: () => void } {
    const lines: string[] = [];
    const handler = (line: string, incoming: boolean): void => {
      if (incoming) {
        lines.push(line);
      }
    };
    this.client.on('raw', handler);

    return { lines, stop: (): void => { this.client.off('raw', handler); } };
  }

  /** Wait for an incoming line matching `predicate`, or reject on timeout. */
  async waitForLine(predicate: (line: string) => boolean, timeoutMs = 15_000): Promise<string> {
    return new Promise((resolve, reject) => {
      const handler = (line: string, incoming: boolean): void => {
        if (incoming && predicate(line)) {
          clearTimeout(timer);
          this.client.off('raw', handler);
          resolve(line);
        }
      };
      const timer = setTimeout(() => {
        this.client.off('raw', handler);
        reject(new Error('Timed out waiting for a matching IRC line'));
      }, timeoutMs);
      this.client.on('raw', handler);
    });
  }

  /** Resolves once the server has handled every line sent before this: it answers a PING in turn */
  async roundTrip(): Promise<void> {
    const token = `sync-${++this.roundTrips}`;
    const pong = this.waitForLine((line) => / PONG /.test(line) && line.endsWith(token));
    this.client.send(`PING ${token}`);
    await pong;
  }

  sendAction(target: string, text: string): void {
    this.client.send(`PRIVMSG ${target} :\x01ACTION ${text}\x01`);
  }

  sendNotice(target: string, text: string): void {
    this.client.send(`NOTICE ${target} :${text}`);
  }

  async changeNick(newNick: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out changing nick to ${newNick}`)), 10_000);
      this.client.on('raw', function handler(this: IrcClient, line: string) {
        if (line.includes('NICK') && line.toLowerCase().includes(newNick.toLowerCase())) {
          clearTimeout(timer);
          this.client.off('raw', handler);
          resolve();
        }
      }.bind(this));
      this.client.send(`NICK ${newNick}`);
    });
  }

  async part(channel: string, reason?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out parting ${channel}`)), 10_000);
      this.client.on('raw', function handler(this: IrcClient, line: string) {
        if (line.includes('PART') && line.toLowerCase().includes(channel.toLowerCase())) {
          clearTimeout(timer);
          this.client.off('raw', handler);
          resolve();
        }
      }.bind(this));
      this.client.send(reason ? `PART ${channel} :${reason}` : `PART ${channel}`);
    });
  }

  kick(channel: string, nick: string, reason: string): void {
    this.client.send(`KICK ${channel} ${nick} :${reason}`);
  }

  setMode(channel: string, mode: string): void {
    this.client.send(`MODE ${channel} ${mode}`);
  }

  disconnect(): void {
    this.client.quit('bye');
  }
}

export const createIrcClient = async (nick: string, host = '127.0.0.1', port = testServer().ircPort, requestCaps?: string[]): Promise<IrcClient> => {
  const password = readFileSync(PASSWORD_FILE, 'utf8');
  const client = new IrcClient(nick, password, requestCaps);
  await client.connect(host, port);
  return client;
};

/** Registers an account whose SASL logins all attach to one session: ergo's stand-in for a bouncer */
/** A NickServ account on the test server, left logged out so the app can log in to it */
export const registerAccount = async (credentials: SaslCredentials): Promise<void> => {
  await withRegistrar(credentials, async () => {});
};

export const registerMulticlientAccount = async (credentials: SaslCredentials): Promise<void> => {
  await withRegistrar(credentials, async (registrar) => {
    const multiclient = registrar.waitForLine((line) => line.includes('Multiclient functionality is currently enabled'));
    registrar.sendMessage('NickServ', 'SET MULTICLIENT ON');
    await multiclient;
  });
};

/** Registers the account, lets `configure` set it up, then disconnects to free the nick for the next login */
const withRegistrar = async ({ account, password }: SaslCredentials, configure: (registrar: IrcClient) => Promise<void>): Promise<void> => {
  const registrar = await createIrcClient(account);
  const created = registrar.waitForLine((line) => line.includes('Account created'));
  registrar.sendMessage('NickServ', `REGISTER ${password}`);
  await created;
  await configure(registrar);
  const closed = registrar.waitForLine((line) => line.startsWith('ERROR'));
  registrar.disconnect();
  await closed;
};
