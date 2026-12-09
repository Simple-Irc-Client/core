/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { Kernel } from '@/network/irc/kernel';
import * as channelsFile from '@features/channels/store/channels';
import { DEBUG_CHANNEL, STATUS_CHANNEL } from '@/config/config';
import { endIrcSession } from '@/network/irc/session';
import { setupKernelTest } from '@/network/irc/kernel/__tests__/fixtures';
import * as bouncerFile from '@/network/irc/bouncer';
import * as networkFile from '@/network/irc/network';

const WELCOME = ':saturn.pirc.pl 001 SIC-test :Welcome';
const END_OF_MOTD = ':saturn.pirc.pl 376 SIC-test :End of /MOTD command.';
const NO_MOTD = ':saturn.pirc.pl 422 SIC-test :MOTD File is missing';

const receive = (...lines: string[]): void => {
  for (const line of lines) {
    new Kernel({ type: 'raw', line }).handle();
  }
};

const spyOnChannelListRequests = () => {
  vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
  vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});
  return vi.spyOn(networkFile, 'ircSendList').mockImplementation(() => {});
};

describe('kernel core/info/motd', () => {
  setupKernelTest();

  it('test raw 372', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':saturn.pirc.pl 372 SIC-test :- 2/6/2022 11:27';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: '- 2/6/2022 11:27' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 375', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':saturn.pirc.pl 375 SIC-test :- saturn.pirc.pl Message of the Day -';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: '- saturn.pirc.pl Message of the Day -' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 376', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':saturn.pirc.pl 376 SIC-test :End of /MOTD command.';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: 'End of /MOTD command.' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  describe('the channel list asked for at the end of the registration burst', () => {
    it('is asked for at the end of MOTD', () => {
      const mockIrcSendList = spyOnChannelListRequests();

      receive(WELCOME, END_OF_MOTD);

      expect(mockIrcSendList).toHaveBeenCalledTimes(1);
    });

    it('is asked for when the server has no MOTD', () => {
      const mockIrcSendList = spyOnChannelListRequests();

      receive(WELCOME, NO_MOTD);

      expect(mockIrcSendList).toHaveBeenCalledTimes(1);
    });

    it('is not asked for again when the user reads the MOTD later', () => {
      const mockIrcSendList = spyOnChannelListRequests();

      receive(WELCOME, END_OF_MOTD, END_OF_MOTD);

      expect(mockIrcSendList).toHaveBeenCalledTimes(1);
    });

    it('is asked for again on the next connection', () => {
      const mockIrcSendList = spyOnChannelListRequests();

      receive(WELCOME, END_OF_MOTD);
      endIrcSession();
      receive(WELCOME, END_OF_MOTD);

      expect(mockIrcSendList).toHaveBeenCalledTimes(2);
    });

    it('is not asked for on the bouncer\'s own connection, which has no channels', () => {
      const mockIrcSendList = spyOnChannelListRequests();
      vi.spyOn(bouncerFile, 'isBouncerControlConnection').mockReturnValue(true);

      receive(WELCOME, END_OF_MOTD);

      expect(mockIrcSendList).not.toHaveBeenCalled();
    });
  });
});
