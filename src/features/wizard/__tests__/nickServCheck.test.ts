import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { Kernel } from '@/network/irc/kernel';
import * as networkFile from '@/network/irc/network';
import * as channelsFile from '@features/channels/store/channels';
import { markCapabilitiesAcknowledged } from '@/network/irc/capabilities';
import { clearBouncerNetworks } from '@features/bouncer/store/bouncerNetworks';
import { setupKernelTest } from '@/network/irc/kernel/__tests__/fixtures';
import { endIrcSession } from '@/network/irc/session';
import { getIsPasswordRequired, useSettingsStore } from '@features/settings/store/settings';
import { MessageCategory } from '@shared/types';

const NICK = 'alice';
const SILENT_SERVICES_TIMEOUT_MS = 15_000;

const receive = (line: string): void => new Kernel({ type: 'raw', line }).handle();

/** Welcome, then the end of the registration burst, by which ISUPPORT is known */
const registerAs = (nick: string): void => {
  receive(`:irc.example.net 001 ${nick} :Welcome to the network`);
  receive(`:irc.example.net 376 ${nick} :End of /MOTD command.`);
};

const register = (): void => registerAs(NICK);

const nickServNotice = (text: string): string => `:NickServ!NickServ@services.example.net NOTICE ${NICK} :${text}`;

describe('NickServ check in the wizard', () => {
  setupKernelTest();

  let send: MockInstance<typeof networkFile.ircSendRawMessage>;
  let addMessage: MockInstance<typeof channelsFile.setAddMessage>;

  beforeEach(() => {
    vi.useFakeTimers();
    useSettingsStore.setState({
      nick: NICK,
      isWizardCompleted: false,
      isPasswordRequired: undefined,
      networkName: undefined,
      server: { default: 0, encoding: 'utf8', network: 'ExampleNet', servers: ['irc.example.net'] },
    });
    send = vi.spyOn(networkFile, 'ircSendRawMessage').mockImplementation(() => {});
    addMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
    clearBouncerNetworks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks NickServ about the nick once registered', () => {
    register();

    expect(send).toHaveBeenCalledWith(`PRIVMSG NickServ :INFO ${NICK}`);
  });

  it('asks about the nick the server registered, not the one requested', () => {
    registerAs('alice_');

    expect(send).toHaveBeenCalledWith('PRIVMSG NickServ :INFO alice_');
  });

  it('asks the NickServ address the network requires', () => {
    useSettingsStore.setState({ server: { default: 0, encoding: 'utf8', network: 'DALnet', servers: ['irc.dal.net'] } });

    register();

    expect(send).toHaveBeenCalledWith(`PRIVMSG NickServ@services.dal.net :INFO ${NICK}`);
  });

  it('knows nothing until NickServ answers', () => {
    register();

    expect(getIsPasswordRequired()).toBeUndefined();
  });

  it('needs no password once NickServ answers without saying the nick is registered', () => {
    register();

    receive(nickServNotice(`Nick ${NICK} isn't registered.`));

    expect(getIsPasswordRequired()).toBe(false);
  });

  it('keeps the password required when NickServ says the nick is registered before answering', () => {
    register();

    receive(nickServNotice('This nickname is registered and protected. If it is your nick, type /msg NickServ IDENTIFY password.'));
    receive(nickServNotice(`Information on ${NICK}:`));

    expect(getIsPasswordRequired()).toBe(true);
  });

  it('needs no password on a network without NickServ', () => {
    register();

    receive(`:irc.example.net 401 ${NICK} NickServ :No such nick/channel`);

    expect(getIsPasswordRequired()).toBe(false);
  });

  it('keeps its own "no such nick" out of the windows', () => {
    register();

    receive(`:irc.example.net 401 ${NICK} NickServ :No such nick/channel`);

    expect(addMessage).not.toHaveBeenCalledWith(expect.objectContaining({ category: MessageCategory.error }));
  });

  it('still shows a "no such nick" about someone else while it waits', () => {
    register();

    receive(`:irc.example.net 401 ${NICK} bob :No such nick/channel`);

    expect(addMessage).toHaveBeenCalledWith(expect.objectContaining({ category: MessageCategory.error }));
    expect(getIsPasswordRequired()).toBeUndefined();
  });

  it('goes on without a password when services never answer', () => {
    register();

    vi.advanceTimersByTime(SILENT_SERVICES_TIMEOUT_MS);

    expect(getIsPasswordRequired()).toBe(false);
  });

  it('gives the next connection its whole wait when the connection ends mid-check', () => {
    const lostConnectionWait = SILENT_SERVICES_TIMEOUT_MS / 3;
    register();
    vi.advanceTimersByTime(lostConnectionWait);
    endIrcSession();

    register();
    vi.advanceTimersByTime(SILENT_SERVICES_TIMEOUT_MS - lostConnectionWait);

    expect(getIsPasswordRequired()).toBeUndefined();
  });

  it('needs no password without asking when SASL logged the user in', () => {
    receive(`:irc.example.net 900 ${NICK} ${NICK}!user@host ${NICK} :You are now logged in as ${NICK}`);

    register();

    expect(send).not.toHaveBeenCalledWith(expect.stringContaining('NickServ'));
    expect(getIsPasswordRequired()).toBe(false);
  });

  it('needs no password without asking on the bouncer\'s own connection', () => {
    markCapabilitiesAcknowledged(['soju.im/bouncer-networks']);

    register();

    expect(send).not.toHaveBeenCalledWith(expect.stringContaining('NickServ'));
    expect(getIsPasswordRequired()).toBe(false);
  });

  it('asks on a connection the bouncer bound to a network, which only ISUPPORT tells apart', () => {
    markCapabilitiesAcknowledged(['soju.im/bouncer-networks']);

    receive(`:soju.example.net 001 ${NICK} :Welcome to the network`);
    receive(`:soju.example.net 005 ${NICK} BOUNCER_NETID=1 :are supported by this server`);
    receive(`:soju.example.net 376 ${NICK} :End of /MOTD command.`);

    expect(send).toHaveBeenCalledWith(`PRIVMSG NickServ :INFO ${NICK}`);
  });

  it('asks once when the server ends its MOTD again while waiting', () => {
    register();

    receive(`:irc.example.net 376 ${NICK} :End of /MOTD command.`);

    expect(send.mock.calls.filter(([line]) => line.startsWith('PRIVMSG NickServ'))).toHaveLength(1);
  });

  it('does not ask again when the wizard reconnects knowing the answer', () => {
    useSettingsStore.setState({ isPasswordRequired: false });

    register();

    expect(send).not.toHaveBeenCalledWith(expect.stringContaining('NickServ'));
  });

  it('does not ask once the wizard is done', () => {
    useSettingsStore.setState({ isWizardCompleted: true });

    register();

    expect(send).not.toHaveBeenCalledWith(expect.stringContaining('NickServ'));
  });

  it('leaves the answer alone when NickServ writes after the check', () => {
    receive(nickServNotice(`Nick ${NICK} isn't registered.`));

    expect(getIsPasswordRequired()).toBeUndefined();
  });
});
