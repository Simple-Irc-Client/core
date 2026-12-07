import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@features/settings/store/settings';
import { type Server } from '../servers';
import { nickReclaimCommand, serviceMessage, serviceTarget } from '../services';

const serverEntry = (network: string): Server => ({ network, default: 0, encoding: 'utf8', servers: [] });

describe('services', () => {
  beforeEach(() => {
    useSettingsStore.setState({ networkName: undefined, server: undefined });
  });

  it('addresses a service by its nick', () => {
    useSettingsStore.setState({ networkName: 'Libera.Chat' });

    expect(serviceTarget('NickServ')).toBe('NickServ');
    expect(serviceMessage('NickServ', 'GHOST piotr')).toBe('PRIVMSG NickServ :GHOST piotr');
  });

  it('addresses a service by its nick before the network is known', () => {
    expect(serviceTarget('NickServ')).toBe('NickServ');
  });

  it('addresses a service at its server where the network refuses a bare nick', () => {
    useSettingsStore.setState({ networkName: 'DALnet' });

    expect(serviceTarget('ChanServ')).toBe('ChanServ@services.dal.net');
    expect(serviceMessage('NickServ', 'IDENTIFY secret')).toBe('PRIVMSG NickServ@services.dal.net :IDENTIFY secret');
  });

  it('knows the network by its server entry before the server names it', () => {
    useSettingsStore.setState({ server: serverEntry('dalnet') });

    expect(serviceTarget('NickServ')).toBe('NickServ@services.dal.net');
  });

  it('prefers the name the server gives its network over the server entry\'s', () => {
    useSettingsStore.setState({ networkName: 'MyNet', server: serverEntry('DALnet') });

    expect(serviceTarget('NickServ')).toBe('NickServ');
  });

  it('frees a nick with GHOST', () => {
    useSettingsStore.setState({ networkName: 'Libera.Chat' });

    expect(nickReclaimCommand()).toBe('GHOST');
  });

  it('frees a nick with RECOVER where the services replaced GHOST', () => {
    useSettingsStore.setState({ networkName: 'pirc.pl' });

    expect(nickReclaimCommand()).toBe('RECOVER');
  });

  it('frees a nick with RECOVER on the network known by its server entry', () => {
    useSettingsStore.setState({ server: serverEntry('PIRC.PL') });

    expect(nickReclaimCommand()).toBe('RECOVER');
  });
});
