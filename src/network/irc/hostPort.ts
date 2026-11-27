export interface HostPort {
  host: string;
  port: number | undefined;
}

const MAX_PORT = 65535;

/**
 * Splits "host", "host:port", "[ipv6]", "[ipv6]:port" or a bare IPv6 literal; the host comes back unbracketed.
 * An empty port (a trailing colon) means the default one; an invalid port leaves the address whole as the host.
 */
export const splitHostPort = (address: string): HostPort => {
  if (address.startsWith('[')) {
    return splitBracketedHostPort(address);
  }

  const colonIndex = address.indexOf(':');
  const isBareIpv6 = colonIndex !== address.lastIndexOf(':');
  if (colonIndex === -1 || isBareIpv6) {
    return { host: address, port: undefined };
  }

  return splitAt(address, colonIndex, address.slice(0, colonIndex));
};

/** An IPv6 host is bracketed, as URLs and "host:port" strings require. */
export const formatHostPort = (host: string, port: number | string): string => `${toUrlHost(host)}:${port}`;

export const toUrlHost = (host: string): string => (host.includes(':') && !host.startsWith('[') ? `[${host}]` : host);

const splitBracketedHostPort = (address: string): HostPort => {
  const bracketEnd = address.indexOf(']');
  if (bracketEnd === -1) {
    return { host: address, port: undefined };
  }

  const host = address.slice(1, bracketEnd);
  const portSeparatorIndex = bracketEnd + 1;
  if (portSeparatorIndex === address.length) {
    return { host, port: undefined };
  }
  if (address[portSeparatorIndex] !== ':') {
    return { host: address, port: undefined };
  }

  return splitAt(address, portSeparatorIndex, host);
};

const splitAt = (address: string, portSeparatorIndex: number, host: string): HostPort => {
  const portText = address.slice(portSeparatorIndex + 1);
  if (portText === '') {
    return { host, port: undefined };
  }

  const port = parsePort(portText);
  return port === undefined ? { host: address, port: undefined } : { host, port };
};

const parsePort = (portText: string): number | undefined => {
  if (!/^\d+$/.test(portText)) {
    return undefined;
  }
  const port = Number.parseInt(portText, 10);
  return port > 0 && port <= MAX_PORT ? port : undefined;
};
