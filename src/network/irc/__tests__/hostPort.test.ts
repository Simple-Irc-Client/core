/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import { formatHostPort, splitHostPort, toUrlHost } from '../hostPort';

describe('splitHostPort', () => {
  it.each([
    ['irc.example.com', { host: 'irc.example.com', port: undefined }],
    ['irc.example.com:7000', { host: 'irc.example.com', port: 7000 }],
    ['irc.example.com:', { host: 'irc.example.com', port: undefined }],
    ['[2a05:b0c6::17]:48000', { host: '2a05:b0c6::17', port: 48000 }],
    ['[2a05:b0c6::17]', { host: '2a05:b0c6::17', port: undefined }],
    ['2a05:b0c6::17', { host: '2a05:b0c6::17', port: undefined }],
    ['::1', { host: '::1', port: undefined }],
  ])('splits %s', (address, expected) => {
    expect(splitHostPort(address)).toStrictEqual(expected);
  });

  it.each(['irc.example.com:invalid', 'irc.example.com:99999', 'irc.example.com:0', '[2a05::17]:x', '[2a05::17]x', '[2a05::17'])(
    'keeps %s whole as the host when its port is invalid',
    (address) => {
      expect(splitHostPort(address)).toStrictEqual({ host: address, port: undefined });
    },
  );
});

describe('formatHostPort', () => {
  it('leaves a hostname or IPv4 address unbracketed', () => {
    expect(formatHostPort('irc.example.com', 6667)).toBe('irc.example.com:6667');
    expect(formatHostPort('192.0.2.1', '6667')).toBe('192.0.2.1:6667');
  });

  it('brackets an IPv6 host', () => {
    expect(formatHostPort('2a05:b0c6:5006:b75c::17', 48000)).toBe('[2a05:b0c6:5006:b75c::17]:48000');
  });
});

describe('toUrlHost', () => {
  it('does not bracket an already bracketed IPv6 host again', () => {
    expect(toUrlHost('[::1]')).toBe('[::1]');
  });
});
