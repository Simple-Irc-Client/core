/** Delimits a CTCP message inside a PRIVMSG or NOTICE */
export const CTCP = '\x01';

/** Extract the CTCP body from a raw IRC line, or null if it carries none. */
export const ctcpBody = (line: string): string | null => {
  const colon = line.indexOf(' :');
  if (colon === -1) {
    return null;
  }
  const trailing = line.slice(colon + 2);
  return trailing.startsWith(CTCP) && trailing.endsWith(CTCP) && trailing.length > 1
    ? trailing.slice(1, -1)
    : null;
};
