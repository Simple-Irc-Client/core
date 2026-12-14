import { STATUS_CHANNEL } from '@/config/config';
import { type IrcContext, type IrcHandlers } from '@/network/irc/kernel/context';
import { requestChannelListOnRegistration } from '@/network/irc/kernel/core/list';
import { showReply } from '@/network/irc/kernel/replies';
import { subscribeDmPresenceOnRegistration } from '@features/dmPresence/dmPresence';
import { subscribeFriendsOnRegistration } from '@features/friends/friends';
import { watchWantedNick } from '@features/nickRegain/nickRegain';
import { startNickServCheck } from '@features/wizard/nickServCheck';
import { MessageCategory } from '@shared/types';

const RPL_MOTD = '372';
const RPL_MOTDSTART = '375';
const RPL_ENDOFMOTD = '376';
const ERR_NOMOTD = '422';

// :saturn.pirc.pl 372 SIC-test :- 2/6/2022 11:27
export const onRaw372 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick

  const message = ctx.trailing();

  showReply(ctx, {
    message,
    target: STATUS_CHANNEL,
    category: MessageCategory.motd,
  });
};

// :saturn.pirc.pl 375 SIC-test :- saturn.pirc.pl Message of the Day -
export const onRaw375 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick

  const message = ctx.trailing();

  showReply(ctx, {
    message,
    target: STATUS_CHANNEL,
    category: MessageCategory.motd,
  });
};

// :saturn.pirc.pl 376 SIC-test :End of /MOTD command.
export const onRaw376 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick

  const message = ctx.trailing();

  showReply(ctx, {
    message,
    target: STATUS_CHANNEL,
    category: MessageCategory.motd,
  });

  onRegistrationBurstEnd();
};

// :server 422 mynick :MOTD File is missing
export const onRaw422 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick
  const message = ctx.trailing();

  showReply(ctx, {
    message,
    target: STATUS_CHANNEL,
    category: MessageCategory.info,
  });

  // No MOTD still ends the registration burst
  onRegistrationBurstEnd();
};

// 005 limits are known by now
const onRegistrationBurstEnd = (): void => {
  subscribeFriendsOnRegistration();
  subscribeDmPresenceOnRegistration();
  watchWantedNick();
  requestChannelListOnRegistration();
  startNickServCheck();
};

export const handlers: IrcHandlers = {
  [RPL_MOTD]: onRaw372,
  [RPL_MOTDSTART]: onRaw375,
  [RPL_ENDOFMOTD]: onRaw376,
  [ERR_NOMOTD]: onRaw422,
};
