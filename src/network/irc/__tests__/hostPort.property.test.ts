import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { formatHostPort, splitHostPort } from '../hostPort';

const port = fc.integer({ min: 1, max: 65535 });
const hostname = fc.domain();
const ipv6 = fc.ipV6();

describe('host and port, for any address', () => {
  it('a formatted hostname and port split back to them', () => {
    fc.assert(fc.property(hostname, port, (host, portNumber) => {
      expect(splitHostPort(formatHostPort(host, portNumber))).toStrictEqual({ host, port: portNumber });
    }));
  });

  it('a formatted IPv6 host and port split back to them', () => {
    fc.assert(fc.property(ipv6, port, (host, portNumber) => {
      expect(splitHostPort(formatHostPort(host, portNumber))).toStrictEqual({ host, port: portNumber });
    }));
  });

  it('a formatted IPv6 host and port make a valid WebSocket URL with that host and port', () => {
    fc.assert(fc.property(ipv6, port, (host, portNumber) => {
      const url = new URL(`wss://${formatHostPort(host, portNumber)}/`);
      expect(url.hostname).toBe(new URL(`wss://[${host}]/`).hostname);
      expect(url.port).toBe(portNumber === 443 ? '' : String(portNumber));
    }));
  });

  it('a bare IPv6 host is never split into a host and port', () => {
    fc.assert(fc.property(ipv6, (host) => {
      expect(splitHostPort(host)).toStrictEqual({ host, port: undefined });
    }));
  });

  it('splitting never throws', () => {
    fc.assert(fc.property(fc.string(), (address) => {
      expect(() => splitHostPort(address)).not.toThrow();
    }));
  });
});
