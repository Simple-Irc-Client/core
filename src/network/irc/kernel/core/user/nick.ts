import i18next from '@/app/i18n';
import { STATUS_CHANNEL } from '@/config/config';
import { MessageColor } from '@/config/theme';
import { parseNick } from '@/network/irc/helpers';
import { type IrcContext, type IrcHandlers } from '@/network/irc/kernel/context';
import { replyWindow, showReply } from '@/network/irc/kernel/replies';
import { isChannel, setAddMessageToAllChannels } from '@features/channels/store/channels';
import { handlePresenceNickChange } from '@features/dmPresence/dmPresence';
import { handlePeerRename } from '@features/e2ee/session';
import { getCurrentNick, getIsConnected, getIsWizardCompleted, getNickLenLimit, getUserModes, getWantedNick, isSameName, setNick, setWizardProgress } from '@features/settings/store/settings';
import { alternativeNick, onOwnNickChanged, rememberWantedNick } from '@features/nickRegain/nickRegain';
import { ircSendRawMessage } from '@/network/irc/network';
import { getUserChannels, setRenameUser } from '@features/users/store/users';
import { isValidNick } from '@shared/lib/utils';
import { MessageCategory } from '@shared/types';
import { v4 as uuidv4 } from 'uuid';
import { runScriptHook } from '@features/scripts/hook';

const ERR_NONICKNAMEGIVEN = '431';
const ERR_ERRONEUSNICKNAME = '432';
const ERR_NICKNAMEINUSE = '433';
const ERR_NICKCOLLISION = '436';
const ERR_UNAVAILRESOURCE = '437';
const ERR_NONICKCHANGE = '447';

// @msgid=ls4nEYgZI42LXbsrfkcwcc;time=2023-02-12T14:20:53.072Z :Merovingian NICK :Niezident36707
export const onNick = (ctx: IrcContext): void => {
  const { nick: oldNick } = parseNick(ctx.sender, getUserModes());
  const rawNick = ctx.line.shift();

  if (rawNick === undefined) {
    ctx.logParseError(onNick, 'newNick');
    return;
  }

  const newNick = ctx.stripColon(rawNick);

  if (!isValidNick(newNick, getNickLenLimit())) {
    return;
  }

  runScriptHook({ type: 'nick', oldNick, newNick });

  if (ctx.history !== undefined) {
    showReply(ctx, {
      message: i18next.t('kernel.nick', { from: oldNick, to: newNick }),
      target: ctx.history.target,
      category: MessageCategory.info,
      renamed: { from: oldNick, to: newNick },
    });
    return;
  }

  const channels = getUserChannels(oldNick);
  setRenameUser(oldNick, newNick);

  // E2EE doesn't follow a nick change: a NICK is no proof it's the same person
  handlePeerRename(oldNick, newNick);

  // Presence has no trust question: MONITOR/WATCH is keyed by nick string anyway
  handlePresenceNickChange(oldNick, newNick);

  for (const channel of channels) {
    showReply(ctx, {
      message: i18next.t('kernel.nick', { from: oldNick, to: newNick }),
      target: channel,
      category: MessageCategory.info,
      renamed: { from: oldNick, to: newNick },
    });
  }

  if (isSameName(oldNick, getCurrentNick())) {
    setNick(newNick);
    onOwnNickChanged(newNick);
  }
};

// :insomnia.pirc.pl 432 * Merovingian :Nickname is unavailable: Being held for registered user
// :irc01-black.librairc.net 432 * ioiijhjkkljkljlkj :Erroneous Nickname
export const onRaw432 = (ctx: IrcContext): void => {
  ctx.line.shift(); // asterisk
  const nick = ctx.line.shift();

  if (nick === undefined) {
    ctx.logParseError(onRaw432, 'nick');
    return;
  }

  const message = ctx.trailing();

  showReply(ctx, {
    message: `${nick} :${message}`,
    target: replyWindow(ctx),
    category: MessageCategory.error,
  });

  if (!getIsWizardCompleted()) {
    setWizardProgress(0, i18next.t('wizard.loading.error', { message }));
  }
};

// :server 431 mynick :No nickname given
export const onRaw431 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick
  const message = ctx.trailing();

  showReply(ctx, {
    message,
    target: STATUS_CHANNEL,
    category: MessageCategory.error,
  });

  if (!getIsWizardCompleted()) {
    setWizardProgress(0, i18next.t('wizard.loading.error', { message }));
  }
};

/** The nick can't be used; during registration the wizard shows it, as the connection can't proceed. */
const showNickUnavailable = (ctx: IrcContext, message: string): void => {
  showReply(ctx, {
    message,
    target: STATUS_CHANNEL,
    category: MessageCategory.error,
  });

  if (!getIsWizardCompleted()) {
    setWizardProgress(0, i18next.t('wizard.loading.error', { message }));
  }
};

/** While registering, the nick to try instead of `taken`; once registered a taken nick is only reported */
const registrationAlternative = (taken: string | undefined): string | undefined =>
  taken === undefined || getIsConnected() ? undefined : alternativeNick(taken);

const registerAs = (ctx: IrcContext, taken: string, alternative: string): void => {
  rememberWantedNick(taken);
  showReply(ctx, {
    message: i18next.t('nickRegain.usingAlternative', { nick: getWantedNick() ?? taken, alternative }),
    target: STATUS_CHANNEL,
    category: MessageCategory.info,
  });
  ircSendRawMessage(`NICK ${alternative}`);
};

// :server 433 * nick :Nickname is already in use
export const onRaw433 = (ctx: IrcContext): void => {
  ctx.line.shift(); // asterisk
  const nick = ctx.line.shift();
  const alternative = registrationAlternative(nick);
  if (nick !== undefined && alternative !== undefined) {
    registerAs(ctx, nick, alternative);
    return;
  }
  let message = ctx.trailing();

  if (message === 'Nickname is already in use') {
    message = i18next.t('kernel.433.nickname-in-use', { defaultValue: message });
  }

  showNickUnavailable(ctx, `${nick}: ${message}`);
};

// :server 437 * nick :Nick/channel is temporarily unavailable
// :server 437 mynick #channel :Nick/channel is temporarily unavailable
export const onRaw437 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick or asterisk
  const target = ctx.line.shift();
  const message = `${target}: ${ctx.trailing()}`;

  if (target !== undefined && isChannel(target)) {
    showReply(ctx, {
      message,
      target: replyWindow(ctx),
      category: MessageCategory.error,
    });
    return;
  }

  const alternative = registrationAlternative(target);
  if (target !== undefined && alternative !== undefined) {
    registerAs(ctx, target, alternative);
    return;
  }

  showNickUnavailable(ctx, message);
};

// :server 436 mynick nick :Nickname collision KILL
export const onRaw436 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick
  const nick = ctx.line.shift();
  const message = ctx.trailing();

  setAddMessageToAllChannels({
    id: ctx.tags.msgid ?? uuidv4(),
    message: `${nick}: ${message}`,
    time: ctx.tags.time ?? new Date().toISOString(),
    category: MessageCategory.error,
    color: MessageColor.error,
  });
};

// :server 447 mynick :Cannot change nickname while on #channel (+N)
export const onRaw447 = (ctx: IrcContext): void => {
  ctx.line.shift(); // my nick
  const message = ctx.trailing();

  showReply(ctx, {
    message,
    target: replyWindow(ctx),
    category: MessageCategory.error,
  });
};

export const handlers: IrcHandlers = {
  NICK: onNick,
  [ERR_ERRONEUSNICKNAME]: onRaw432,
  [ERR_NONICKNAMEGIVEN]: onRaw431,
  [ERR_NICKNAMEINUSE]: onRaw433,
  [ERR_NICKCOLLISION]: onRaw436,
  [ERR_UNAVAILRESOURCE]: onRaw437,
  [ERR_NONICKCHANGE]: onRaw447,
};
