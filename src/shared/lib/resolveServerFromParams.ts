import { servers, type Server, type ConnectionType } from '@/network/irc/servers';
import { getServerParam, getPortParam, getTlsParam } from './queryParams';
import { isPrivateHost } from './utils';
import { formatHostPort, splitHostPort, toUrlHost } from '@/network/irc/hostPort';

interface ParsedServer {
  host: string;
  port: number | undefined;
  tls: boolean | undefined;
  connectionType: ConnectionType | undefined;
}

const parseServerParam = (serverParam: string): ParsedServer => {
  let host = serverParam;
  let tls: boolean | undefined;
  let connectionType: ConnectionType | undefined;

  if (host.startsWith('ircs://')) {
    host = host.slice(7);
    tls = true;
    connectionType = 'backend';
  } else if (host.startsWith('irc://')) {
    host = host.slice(6);
    tls = false;
    connectionType = 'backend';
  } else if (host.startsWith('wss://')) {
    host = host.slice(6);
    tls = true;
    connectionType = 'websocket';
  } else if (host.startsWith('ws://')) {
    host = host.slice(5);
    tls = false;
    connectionType = 'websocket';
  }

  if (host.endsWith('/')) {
    host = host.slice(0, -1);
  }

  return { ...splitHostPort(host), tls, connectionType };
};

export const isKnownServerParam = (): boolean => {
  const serverParam = getServerParam();
  if (!serverParam) {
    return true;
  }
  const { host } = parseServerParam(serverParam);
  return servers.some((s) => s.network.toLowerCase() === host.toLowerCase());
};

export const resolveServerFromParams = (): Server | undefined => {
  const serverParam = getServerParam();
  if (!serverParam) {
    return undefined;
  }

  const { host, port: embeddedPort, tls: embeddedTls, connectionType: embeddedConnectionType } = parseServerParam(serverParam);
  const portParam = getPortParam() ?? embeddedPort;
  const tlsParam = getTlsParam() ?? embeddedTls;
  const connectionType = embeddedConnectionType ?? 'backend';

  const matched = servers.find((s) => s.network.toLowerCase() === host.toLowerCase());

  if (matched) {
    return tlsParam !== undefined ? { ...matched, tls: tlsParam } : matched;
  }

  // Prevents SSRF via the gateway
  if (host === '' || isPrivateHost(host)) {
    return undefined;
  }

  const serverAddress = portParam ? formatHostPort(host, portParam) : host;

  if (connectionType === 'websocket') {
    const protocol = tlsParam ? 'wss' : 'ws';
    const portSuffix = portParam ? `:${portParam}` : '';
    return {
      connectionType,
      default: 0,
      encoding: 'utf8',
      network: host,
      servers: [serverAddress],
      tls: tlsParam ?? true,
      websocketUrl: `${protocol}://${toUrlHost(host)}${portSuffix}/`,
    };
  }

  return {
    connectionType,
    default: 0,
    encoding: 'utf8',
    network: host,
    servers: [serverAddress],
    tls: tlsParam ?? false,
  };
};
