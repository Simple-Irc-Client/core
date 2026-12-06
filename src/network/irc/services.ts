import { getNetworkName } from '@features/settings/store/settings';

// Networks that refuse a message to a bare service nick, keyed by lowercased network name
// :hash.ix.nl.dal.net 487 mynick :Error! "/msg NickServ" is no longer supported. Use "/msg NickServ@services.dal.net" or "/NickServ" instead.
const SERVICES_HOSTS = new Map([
  ['dalnet', 'services.dal.net'],
]);

/** The target a message for `service` (NickServ, ChanServ…) is addressed to on this network */
export const serviceTarget = (service: string): string => {
  const network = getNetworkName();
  const host = network === undefined ? undefined : SERVICES_HOSTS.get(network.toLowerCase());
  return host === undefined ? service : `${service}@${host}`;
};

/** The PRIVMSG line that sends `text` to `service` */
export const serviceMessage = (service: string, text: string): string => `PRIVMSG ${serviceTarget(service)} :${text}`;
