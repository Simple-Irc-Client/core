import { describe, expect, it, vi } from 'vitest';
import { defineSessionState, endIrcSession, onIrcSessionEnded } from '../session';

describe('IRC session', () => {
  it('gives the same state for the whole session', () => {
    const requests = defineSessionState(() => new Set<string>());

    requests().add('WHO #chan');

    expect(requests().has('WHO #chan')).toBe(true);
  });

  it('starts every session with fresh state', () => {
    const requests = defineSessionState(() => new Set<string>());
    requests().add('WHO #chan');

    endIrcSession();

    expect(requests().size).toBe(0);
  });

  it('lets the state of the ended session let go of what it holds, once', () => {
    const dispose = vi.fn();
    const timers = defineSessionState(() => ({ timer: 'pending' }), dispose);
    const ended = timers();

    endIrcSession();
    endIrcSession();

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledWith(ended);
  });

  it('does not create state nobody asked for, just to dispose of it', () => {
    const create = vi.fn(() => ({}));
    defineSessionState(create, vi.fn());

    endIrcSession();

    expect(create).not.toHaveBeenCalled();
  });

  it('tells what lives outside the session that it ended', () => {
    const listener = vi.fn();
    onIrcSessionEnded(listener);

    endIrcSession();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands out the new session\'s state to whoever is told the old one ended', () => {
    const requests = defineSessionState(() => new Set<string>());
    requests().add('WHO #chan');
    let seenDuringNotice: number | undefined;
    onIrcSessionEnded(() => {
      seenDuringNotice = requests().size;
    });

    endIrcSession();

    expect(seenDuringNotice).toBe(0);
  });
});
