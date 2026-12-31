// Keep in sync with the --msg-* fallbacks on :root / .dark in src/index.css

export const MSG_COLOR_KEYS = [
  'time',
  'default',
  'body',
  'join',
  'part',
  'quit',
  'kick',
  'mode',
  'notice',
  'info',
  'me',
  'error',
] as const;

export type MsgColorKey = (typeof MSG_COLOR_KEYS)[number];

export type MsgColorPalette = Record<MsgColorKey, string>;

export const DEFAULT_LIGHT_COLORS: MsgColorPalette = {
  time: '#666666',
  default: '#000000',
  body: '#3a3a47',
  join: '#247500',
  part: '#4733ff',
  quit: '#57534b',
  kick: '#b42318',
  mode: '#247500',
  notice: '#0066ff',
  info: '#666666',
  me: '#800080',
  error: '#b42318',
};

export const DEFAULT_DARK_COLORS: MsgColorPalette = {
  time: '#9b9bb5',
  default: '#c7c7dc',
  body: '#c7c7dc',
  join: '#8fc98f',
  part: '#b7a4d8',
  quit: '#aaaac4',
  kick: '#e39a9a',
  mode: '#9fc49f',
  notice: '#9dbbdc',
  info: '#9b9bb5',
  me: '#d99ae0',
  error: '#f47c6f',
};

/** The website's tokens (website/public/app.css), each WCAG AA against the theme background. */
export const IRC_LIGHT_COLORS: MsgColorPalette = {
  time: '#6f6a60',
  default: '#1c1b18',
  body: '#1c1b18',
  join: '#4a7309',
  part: '#9a4a06',
  quit: '#57534b',
  kick: '#b42318',
  mode: '#391dd8',
  notice: '#391dd8',
  info: '#6f6a60',
  me: '#7c2d86',
  error: '#b42318',
};

export const IRC_DARK_COLORS: MsgColorPalette = {
  time: '#948f84',
  default: '#ebe8e1',
  body: '#ebe8e1',
  join: '#9ccc4a',
  part: '#e9a23b',
  quit: '#b3aea3',
  kick: '#f47c6f',
  mode: '#a597ff',
  notice: '#a597ff',
  info: '#948f84',
  me: '#d99ae0',
  error: '#f47c6f',
};

const paletteToCss = (selector: string, palette: MsgColorPalette): string => {
  const lines = MSG_COLOR_KEYS.map((key) => `  --msg-${key}: ${palette[key]};`);
  return `${selector} {\n${lines.join('\n')}\n}`;
};

export const buildPaletteCss = (light: MsgColorPalette, dark: MsgColorPalette): string =>
  [
    '/* Message colors — light mode */',
    paletteToCss(':root', light),
    '',
    '/* Message colors — dark mode */',
    paletteToCss('.dark', dark),
  ].join('\n');
