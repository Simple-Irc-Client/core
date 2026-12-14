// The wizard asks NickServ about the nick and goes on as soon as services answer. Services see the connection
// before the question, so a "nick is registered" notice always comes before their answer: the first notice settles it.

import { isBouncerControlConnection } from '@/network/irc/bouncer';
import { ircSendRawMessage } from '@/network/irc/network';
import { getAuthenticatedAccount } from '@/network/irc/sasl';
import { serviceMessage, serviceTarget } from '@/network/irc/services';
import { defineSessionState } from '@/network/irc/session';
import { getCurrentNick, getIsPasswordRequired, getIsWizardCompleted, isSameName, setIsPasswordRequired } from '@features/settings/store/settings';

const NICKSERV = 'NickServ';

/** How long silent services are waited for before the wizard goes on without a password */
const NICKSERV_ANSWER_TIMEOUT_MS = 15_000;

/** Set while NickServ's answer is awaited */
const answerTimeout = defineSessionState<{ timer: ReturnType<typeof setTimeout> | undefined }>(
  () => ({ timer: undefined }),
  (state) => {
    clearTimeout(state.timer);
  },
);

/** At the end of registration in the wizard: asks NickServ about the nick, unless no password can be asked for */
export const startNickServCheck = (): void => {
  if (getIsWizardCompleted() || getIsPasswordRequired() !== undefined || isChecking()) {
    return;
  }
  // The bouncer's own connection has no NickServ, and SASL has logged the user in already
  if (isBouncerControlConnection() || getAuthenticatedAccount() !== null) {
    setIsPasswordRequired(false);
    return;
  }
  ircSendRawMessage(serviceMessage(NICKSERV, `INFO ${getCurrentNick()}`));
  answerTimeout().timer = setTimeout(settleNickServCheck, NICKSERV_ANSWER_TIMEOUT_MS);
};

/** Whether a "no such nick" is about the NickServ the check is waiting for */
export const isAwaitingNickServ = (target: string): boolean => isChecking() && isSameName(target, serviceTarget(NICKSERV));

/** NickServ wrote to us, or the network has none: unless it said the nick is registered, no password is needed */
export const settleNickServCheck = (): void => {
  if (!isChecking()) {
    return;
  }
  clearTimeout(answerTimeout().timer);
  answerTimeout().timer = undefined;
  if (getIsPasswordRequired() !== true) {
    setIsPasswordRequired(false);
  }
};

const isChecking = (): boolean => answerTimeout().timer !== undefined;
