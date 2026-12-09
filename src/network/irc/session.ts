/**
 * What belongs to one IRC registration (CAP, SASL exchange, batches, labels, WHO, history requests…) lives in one
 * IrcSession object, created with the registration and dropped with it: a teardown can't forget any part of it.
 * A gateway resume keeps the session, since the IRC connection behind it survived.
 */

interface SessionSlot<State> {
  create: () => State;
  /** Lets go of what the state holds outside it, like timers */
  dispose?: (state: State) => void;
}

class IrcSession {
  /** By slot: its state, and how to let go of it */
  private readonly states = new Map<object, { state: unknown; dispose: () => void }>();

  get<State>(slot: SessionSlot<State>): State {
    const existing = this.states.get(slot);
    if (existing !== undefined) {
      return existing.state as State;
    }
    const state = slot.create();
    this.states.set(slot, { state, dispose: () => slot.dispose?.(state) });
    return state;
  }

  dispose(): void {
    for (const { dispose } of this.states.values()) {
      dispose();
    }
  }
}

let currentSession = new IrcSession();

/** State kept outside the session that must be forgotten with it, like E2EE sessions with peers */
const sessionEndedListeners: (() => void)[] = [];

/** An accessor for one module's part of the current session, created on first use. */
export const defineSessionState = <State>(create: () => State, dispose?: (state: State) => void): (() => State) => {
  const slot: SessionSlot<State> = { create, dispose };
  return () => currentSession.get(slot);
};

export const onIrcSessionEnded = (listener: () => void): void => {
  sessionEndedListeners.push(listener);
};

/** The one teardown of everything that belonged to the IRC registration; the user's credentials are not part of it. */
export const endIrcSession = (): void => {
  const endedSession = currentSession;
  currentSession = new IrcSession();
  endedSession.dispose();
  for (const listener of sessionEndedListeners) {
    listener();
  }
};
