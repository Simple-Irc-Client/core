import { getNetworkName } from '@features/settings/store/settings';

// Networks that refuse a message to a bare service nick, keyed by lowercased network name
// :hash.ix.nl.dal.net 487 mynick :Error! "/msg NickServ" is no longer supported. Use "/msg NickServ@services.dal.net" or "/NickServ" instead.
const SERVICES_HOSTS = new Map([
  ['dalnet', 'services.dal.net'],
]);

// Networks whose NickServ replaced GHOST, keyed by lowercased network name
// :NickServ!NickServ@serwisy.pirc.pl NOTICE mynick :Nieznana komenda GHOST someoneelse. Napisz "/msg NickServ HELP" aby uzyskać pomoc.
const NICK_RECLAIM_COMMANDS = new Map([
  ['pirc.pl', 'RECOVER'],
]);

const DEFAULT_NICK_RECLAIM_COMMAND = 'GHOST';

const networkQuirk = (quirks: Map<string, string>): string | undefined => {
  const network = getNetworkName();
  return network === undefined ? undefined : quirks.get(network.toLowerCase());
};

/** The target a message for `service` (NickServ, ChanServ…) is addressed to on this network */
export const serviceTarget = (service: string): string => {
  const host = networkQuirk(SERVICES_HOSTS);
  return host === undefined ? service : `${service}@${host}`;
};

/** The NickServ command that frees the user's nick from another session on this network */
export const nickReclaimCommand = (): string => networkQuirk(NICK_RECLAIM_COMMANDS) ?? DEFAULT_NICK_RECLAIM_COMMAND;

/** The PRIVMSG line that sends `text` to `service` */
export const serviceMessage = (service: string, text: string): string => `PRIVMSG ${serviceTarget(service)} :${text}`;
