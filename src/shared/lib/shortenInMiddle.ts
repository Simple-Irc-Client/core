export const ELLIPSIS = '…';

/** Shortens text to `maxLength` by cutting out its middle, so both its start and its end stay readable */
export const shortenInMiddle = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) {
    return text;
  }
  const keptLength = maxLength - ELLIPSIS.length;
  const startLength = Math.ceil(keptLength / 2);
  const endLength = keptLength - startLength;
  return `${text.slice(0, startLength)}${ELLIPSIS}${text.slice(text.length - endLength)}`;
};
