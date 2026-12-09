import { DEBUG_CHANNEL } from '@/config/config';
import { MessageColor } from '@/config/theme';
import { addToBatch, BATCH_TYPES, getBatch, getMessageBatchId } from '@/network/irc/batch';
import { parseIrcRawMessage } from '@/network/irc/helpers';
import { IrcContext } from '@/network/irc/kernel/context';
import { GATEWAY_SEQ_TAG, isAwaitingGatewayResume, noteGatewaySeq } from '@/network/irc/gatewaySession';
import { handleConnect, handleDisconnected, handleError, handleGatewayHello } from '@/network/irc/kernel/connection';
import { ircHandlers } from '@/network/irc/kernel/registry';
import { onUnhandledNumeric } from '@/network/irc/kernel/unhandled';
import { takeLabel } from '@/network/irc/labels';
import { resetInactivityTimeout } from '@/network/irc/network';
import { onIrcSessionEnded } from '@/network/irc/session';
import { clearBouncerNetworks } from '@features/bouncer/store/bouncerNetworks';
import { setAddMessage } from '@features/channels/store/channels';
import { clearIncomingState } from '@features/e2ee/incoming';
import { endAllSessions } from '@features/e2ee/session';
import { clearMonitorList } from '@features/monitor/store/monitor';
import { redactSensitiveIrc } from '@shared/lib/utils';
import { MessageCategory } from '@shared/types';
import { v4 as uuidv4 } from 'uuid';
import { runScriptHook } from '@features/scripts/hook';

export interface IrcEvent {
  type: string;
  line?: string;
}

// What features keep about the IRC session, forgotten with it
onIrcSessionEnded(() => {
  endAllSessions();
  clearIncomingState();
  clearMonitorList();
  clearBouncerNetworks();
});

export class Kernel {
  private readonly event: IrcEvent;
  private readonly eventLine: string;

  constructor(event: IrcEvent) {
    this.event = event;
    this.eventLine = event.line !== undefined ? event.line.trim() : '';
  }

  handle(): void {
    switch (this.event.type) {
      case 'connect':
        // A resumed session is already registered; the gateway's first line says whether it was resumed
        if (!isAwaitingGatewayResume()) {
          handleConnect();
        }
        break;
      case 'close':
        handleDisconnected();
        break;
      case 'error':
        handleError(this.eventLine);
        break;
      case 'raw':
        if (this.event.line !== undefined) {
          this.handleRaw(this.event.line);
        }
        break;
      default:
        if (import.meta.env.DEV) { console.log(`unhandled kernel event: ${this.event.type} ${this.event.line ?? ''}`); }
    }
  }

  private readonly handleRaw = (event: string): void => {
    resetInactivityTimeout();
    if (handleGatewayHello(this.eventLine)) {
      return;
    }
    const ctx = new IrcContext(parseIrcRawMessage(event), this.eventLine);
    noteGatewaySeq(ctx.tags[GATEWAY_SEQ_TAG]);

    if (import.meta.env.DEV) {
      setAddMessage({
        id: uuidv4(),
        message: `>> ${redactSensitiveIrc(this.eventLine)}`,
        target: DEBUG_CHANNEL,
        time: new Date().toISOString(),
        category: MessageCategory.info,
        color: MessageColor.serverFrom,
      });
    }

    // Before the batch check so scripts see exactly one 'raw' per wire line
    // (batched messages replay through the semantic handlers, not through here)
    if (runScriptHook({ type: 'raw', line: this.eventLine }).blocked) {
      return;
    }

    const { tags, sender, command, line } = ctx;
    if (command !== 'BATCH') {
      const batchId = getMessageBatchId({ tags, sender, command, line: [...line] });
      const batch = batchId !== undefined ? getBatch(batchId) : undefined;
      if (batch?.type === BATCH_TYPES.LABELED_RESPONSE) {
        // Replies to one command, grouped only to carry its label: handled as they arrive
        ctx.request = batch.request;
      } else if (batchId !== undefined) {
        addToBatch(batchId, { tags, sender, command, line: [...line] });
        return;
      } else if (tags.label !== undefined) {
        ctx.request = takeLabel(tags.label);
      }
    }

    const handler = ircHandlers.get(command);
    if (handler) {
      handler(ctx);
    } else if (/^\d{3}$/.test(command)) {
      onUnhandledNumeric(ctx);
    } else if (import.meta.env.DEV) {
      console.log(`unknown irc event: ${JSON.stringify(event)}`);
    }
  };
}
