import { describe, it, expect } from 'vitest';
import { isSafeUrl, isSafeImageUrl, isSafeCssColor, redactSensitiveIrc, ensureReadableColor, cssColorToRgb, DARK_BACKGROUND_LUMINANCE, LIGHT_BACKGROUND_LUMINANCE } from '../utils';

describe('redactSensitiveIrc', () => {
  it('should redact AUTHENTICATE payloads', () => {
    expect(redactSensitiveIrc('AUTHENTICATE dXNlcm5hbWUAcGFzc3dvcmQ=')).toBe('AUTHENTICATE ***');
  });

  it('should redact AUTHENTICATE + (server challenge)', () => {
    expect(redactSensitiveIrc('AUTHENTICATE +')).toBe('AUTHENTICATE ***');
  });

  it('should be case-insensitive for AUTHENTICATE', () => {
    expect(redactSensitiveIrc('authenticate payload123')).toBe('authenticate ***');
    expect(redactSensitiveIrc('Authenticate payload123')).toBe('Authenticate ***');
  });

  it('should redact PASS commands', () => {
    expect(redactSensitiveIrc('PASS mysecretpassword')).toBe('PASS ***');
    expect(redactSensitiveIrc('PASS :server-password')).toBe('PASS ***');
  });

  it('should be case-insensitive for PASS', () => {
    expect(redactSensitiveIrc('pass secret')).toBe('pass ***');
  });

  it('should redact NickServ IDENTIFY with password only', () => {
    expect(redactSensitiveIrc(':user!u@host PRIVMSG NickServ :IDENTIFY mypassword')).toBe(
      ':user!u@host PRIVMSG NickServ :IDENTIFY ***',
    );
  });

  it('should redact NickServ IDENTIFY with account and password', () => {
    expect(redactSensitiveIrc(':user!u@host PRIVMSG NickServ :IDENTIFY myaccount mypassword')).toBe(
      ':user!u@host PRIVMSG NickServ :IDENTIFY ***',
    );
  });

  it('should redact IDENTIFY to NickServ addressed at its services server', () => {
    expect(redactSensitiveIrc(':user!u@host PRIVMSG NickServ@services.dal.net :IDENTIFY mypassword')).toBe(
      ':user!u@host PRIVMSG NickServ@services.dal.net :IDENTIFY ***',
    );
  });

  it('should be case-insensitive for NickServ IDENTIFY', () => {
    expect(redactSensitiveIrc(':u!u@h PRIVMSG nickserv :identify pass')).toBe(
      ':u!u@h PRIVMSG nickserv :identify ***',
    );
  });

  it('should not redact normal PRIVMSG', () => {
    const line = ':user!u@host PRIVMSG #channel :hello world';
    expect(redactSensitiveIrc(line)).toBe(line);
  });

  it('should not redact normal server messages', () => {
    const line = ':server 001 nick :Welcome to the network';
    expect(redactSensitiveIrc(line)).toBe(line);
  });

  it('should not redact NICK or USER commands', () => {
    const nick = 'NICK mynick';
    const user = 'USER myuser 0 * :realname';
    expect(redactSensitiveIrc(nick)).toBe(nick);
    expect(redactSensitiveIrc(user)).toBe(user);
  });

  it('should return empty string unchanged', () => {
    expect(redactSensitiveIrc('')).toBe('');
  });

  it('should not redact PRIVMSG to channels mentioning NickServ in text', () => {
    const line = ':user!u@host PRIVMSG #help :how do I use NickServ IDENTIFY?';
    expect(redactSensitiveIrc(line)).toBe(line);
  });
});

describe('URL Validation', () => {
  describe('isSafeUrl', () => {
    it('should allow https URLs', () => {
      expect(isSafeUrl('https://example.com')).toBe(true);
      expect(isSafeUrl('https://sub.example.com/path?query=value')).toBe(true);
    });

    it('should allow http URLs', () => {
      expect(isSafeUrl('http://example.com')).toBe(true);
      expect(isSafeUrl('http://localhost:8080')).toBe(true);
    });

    it('should block javascript URLs', () => {
      expect(isSafeUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeUrl('javascript:alert(document.cookie)')).toBe(false);
      expect(isSafeUrl('JAVASCRIPT:alert(1)')).toBe(false); // Case insensitive
    });

    it('should block data URLs', () => {
      expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
      expect(isSafeUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
      expect(isSafeUrl('DATA:text/plain,test')).toBe(false); // Case insensitive
    });

    it('should block vbscript URLs', () => {
      expect(isSafeUrl('vbscript:msgbox(1)')).toBe(false);
      expect(isSafeUrl('VBScript:msgbox(1)')).toBe(false); // Case insensitive
    });

    it('should block file URLs', () => {
      expect(isSafeUrl('file:///etc/passwd')).toBe(false);
      expect(isSafeUrl('file:///C:/Windows/system.ini')).toBe(false);
      expect(isSafeUrl('FILE:///path')).toBe(false); // Case insensitive
    });

    it('should block about URLs', () => {
      expect(isSafeUrl('about:blank')).toBe(false);
      expect(isSafeUrl('about:config')).toBe(false);
      expect(isSafeUrl('ABOUT:blank')).toBe(false); // Case insensitive
    });

    it('should handle invalid URLs', () => {
      expect(isSafeUrl('not-a-url')).toBe(false);
      expect(isSafeUrl('')).toBe(false);
      expect(isSafeUrl('http://')).toBe(false);
      expect(isSafeUrl('https://')).toBe(false);
    });

    it('should handle URLs with special characters', () => {
      expect(isSafeUrl('https://example.com/path?query=value&other=test')).toBe(true);
      expect(isSafeUrl('http://example.com:8080/path#fragment')).toBe(true);
      expect(isSafeUrl('https://user:pass@example.com')).toBe(true);
    });
  });

  describe('isSafeImageUrl', () => {
    it('should allow https URLs on public hosts', () => {
      expect(isSafeImageUrl('https://example.com/avatar.png')).toBe(true);
      expect(isSafeImageUrl('https://img.youtube.com/vi/abc/default.jpg')).toBe(true);
    });

    it('should reject http URLs (mixed content in the secure webview)', () => {
      expect(isSafeImageUrl('http://example.com/avatar.png')).toBe(false);
      expect(isSafeImageUrl('http://img.youtube.com/vi/abc/default.jpg')).toBe(false);
    });

    it('should reject private and internal hosts', () => {
      expect(isSafeImageUrl('https://localhost/avatar.png')).toBe(false);
      expect(isSafeImageUrl('https://127.0.0.1/avatar.png')).toBe(false);
      expect(isSafeImageUrl('https://192.168.1.10/avatar.png')).toBe(false);
      expect(isSafeImageUrl('https://10.0.0.5/avatar.png')).toBe(false);
      expect(isSafeImageUrl('https://169.254.0.1/avatar.png')).toBe(false);
    });

    it('should reject dangerous and non-https protocols', () => {
      expect(isSafeImageUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
      expect(isSafeImageUrl('file:///etc/passwd')).toBe(false);
    });

    it('should handle invalid URLs', () => {
      expect(isSafeImageUrl('not-a-url')).toBe(false);
      expect(isSafeImageUrl('')).toBe(false);
      expect(isSafeImageUrl('https://')).toBe(false);
    });
  });
});

describe('CSS Color Validation', () => {
  describe('isSafeCssColor', () => {
    it('should allow valid hex colors', () => {
      expect(isSafeCssColor('#fff')).toBe(true);
      expect(isSafeCssColor('#FFF')).toBe(true);
      expect(isSafeCssColor('#FF0000')).toBe(true);
      expect(isSafeCssColor('#ff0000')).toBe(true);
      expect(isSafeCssColor('#ff000080')).toBe(true); // 8-digit hex (with alpha)
    });

    it('should allow valid named colors', () => {
      expect(isSafeCssColor('red')).toBe(true);
      expect(isSafeCssColor('blue')).toBe(true);
      expect(isSafeCssColor('transparent')).toBe(true);
    });

    it('should allow valid rgb() colors', () => {
      expect(isSafeCssColor('rgb(255, 0, 0)')).toBe(true);
      expect(isSafeCssColor('rgb(0,0,0)')).toBe(true);
    });

    it('should allow valid rgba() colors', () => {
      expect(isSafeCssColor('rgba(255, 0, 0, 0.5)')).toBe(true);
      expect(isSafeCssColor('rgba(0,0,0,1)')).toBe(true);
    });

    it('should reject empty string', () => {
      expect(isSafeCssColor('')).toBe(false);
    });

    it('should reject expression() CSS injection', () => {
      expect(isSafeCssColor('expression(alert(1))')).toBe(false);
    });

    it('should reject url() CSS injection', () => {
      expect(isSafeCssColor('url(https://evil.com/steal)')).toBe(false);
      expect(isSafeCssColor('url(javascript:alert(1))')).toBe(false);
    });

    it('should reject var() CSS injection', () => {
      expect(isSafeCssColor('var(--malicious)')).toBe(false);
    });

    it('should reject calc() CSS injection', () => {
      expect(isSafeCssColor('calc(100px)')).toBe(false);
    });

    it('should reject values with semicolons (property injection)', () => {
      expect(isSafeCssColor('red; background: url(evil)')).toBe(false);
    });

    it('should reject values with curly braces', () => {
      expect(isSafeCssColor('red} .evil { background: url(x)')).toBe(false);
    });

    it('should reject strings exceeding named color max length', () => {
      expect(isSafeCssColor('a'.repeat(31))).toBe(false);
    });

    it('should reject named colors with numbers', () => {
      expect(isSafeCssColor('color123')).toBe(false);
    });

    it('should reject hex color without hash', () => {
      expect(isSafeCssColor('FF0000')).toBe(false);
    });

    it('should reject hex color with too many digits', () => {
      expect(isSafeCssColor('#FF0000FF00')).toBe(false); // 10 hex digits
    });

    it('should reject JavaScript protocol in color value', () => {
      expect(isSafeCssColor('javascript:alert(1)')).toBe(false);
    });

    it('should reject data URI in color value', () => {
      expect(isSafeCssColor('data:text/css,*{}')).toBe(false);
    });

    it('should reject -moz-binding CSS injection', () => {
      expect(isSafeCssColor('-moz-binding:url(evil)')).toBe(false);
    });
  });
});

describe('ensureReadableColor', () => {
  describe('dark mode - lightens dark colors', () => {
    it('should lighten black on dark background', () => {
      const result = ensureReadableColor('#000000', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#000000');
      // Result should be a lighter color (higher hex values)
      expect(result).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should lighten very dark colors', () => {
      const result = ensureReadableColor('#1a1a1a', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#1a1a1a');
      expect(result).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should lighten dark blue', () => {
      const result = ensureReadableColor('#000080', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#000080');
    });

    it('should lighten dark red', () => {
      const result = ensureReadableColor('#330000', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#330000');
    });

    it('should not change already bright colors on dark background', () => {
      expect(ensureReadableColor('#ffffff', DARK_BACKGROUND_LUMINANCE)).toBe('#ffffff');
      expect(ensureReadableColor('#00ff00', DARK_BACKGROUND_LUMINANCE)).toBe('#00ff00');
      expect(ensureReadableColor('#ffff00', DARK_BACKGROUND_LUMINANCE)).toBe('#ffff00');
    });
  });

  describe('light mode - darkens light colors', () => {
    it('should darken white on light background', () => {
      const result = ensureReadableColor('#ffffff', LIGHT_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#ffffff');
      expect(result).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should darken very light colors', () => {
      const result = ensureReadableColor('#e0e0e0', LIGHT_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#e0e0e0');
    });

    it('should darken light yellow', () => {
      const result = ensureReadableColor('#ffff99', LIGHT_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#ffff99');
    });

    it('should not change already dark colors on light background', () => {
      expect(ensureReadableColor('#000000', LIGHT_BACKGROUND_LUMINANCE)).toBe('#000000');
      expect(ensureReadableColor('#333333', LIGHT_BACKGROUND_LUMINANCE)).toBe('#333333');
    });
  });

  describe('preserves hue', () => {
    it('should keep red hue when lightening', () => {
      const result = ensureReadableColor('#330000', DARK_BACKGROUND_LUMINANCE);
      // Parse result to verify red channel dominates
      const r = Number.parseInt(result.slice(1, 3), 16);
      const g = Number.parseInt(result.slice(3, 5), 16);
      const b = Number.parseInt(result.slice(5, 7), 16);
      expect(r).toBeGreaterThan(g);
      expect(r).toBeGreaterThan(b);
    });

    it('should keep blue hue when lightening', () => {
      const result = ensureReadableColor('#000033', DARK_BACKGROUND_LUMINANCE);
      const r = Number.parseInt(result.slice(1, 3), 16);
      const g = Number.parseInt(result.slice(3, 5), 16);
      const b = Number.parseInt(result.slice(5, 7), 16);
      expect(b).toBeGreaterThan(r);
      expect(b).toBeGreaterThan(g);
    });
  });

  describe('handles different color formats', () => {
    it('should handle 3-digit hex', () => {
      const result = ensureReadableColor('#000', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('#000');
      expect(result).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should handle rgb() format', () => {
      const result = ensureReadableColor('rgb(0, 0, 0)', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('rgb(0, 0, 0)');
      expect(result).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should handle rgba() format', () => {
      const result = ensureReadableColor('rgba(0, 0, 0, 1)', DARK_BACKGROUND_LUMINANCE);
      expect(result).not.toBe('rgba(0, 0, 0, 1)');
      expect(result).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should handle named CSS colors', () => {
      // Named colors get resolved via DOM, so they should be processed
      const result = ensureReadableColor('red', LIGHT_BACKGROUND_LUMINANCE);
      // Red should have enough contrast on light background
      expect(result).toBe('red');
    });
  });

  describe('mid-range colors pass through', () => {
    it('should not adjust medium-brightness colors on dark background', () => {
      // Medium bright colors should have enough contrast on dark bg
      expect(ensureReadableColor('#6e9ecf', DARK_BACKGROUND_LUMINANCE)).toBe('#6e9ecf');
    });

    it('should not adjust medium colors on light background', () => {
      expect(ensureReadableColor('#555555', LIGHT_BACKGROUND_LUMINANCE)).toBe('#555555');
    });
  });
  describe('measured theme backgrounds', () => {
    const luminanceOf = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
      const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r ?? 0) + 0.7152 * lin(g ?? 0) + 0.0722 * lin(b ?? 0);
    };
    const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

    it('should darken white text on the IRC theme paper background', () => {
      const bg = luminanceOf('#fbfaf7');
      const result = ensureReadableColor('#ffffff', bg);
      expect(ratio(luminanceOf(result), bg)).toBeGreaterThanOrEqual(3);
    });

    it('should lighten black text on the IRC theme dark background', () => {
      const bg = luminanceOf('#141311');
      const result = ensureReadableColor('#000000', bg);
      expect(ratio(luminanceOf(result), bg)).toBeGreaterThanOrEqual(3);
    });

    it('should pick the direction that can reach contrast on a mid-grey background', () => {
      // #666 contrasts more with white (5.7:1) than black (3.7:1), so a grey
      // that is too close to it must be lightened, not darkened toward black
      const bg = luminanceOf('#666666');
      const result = ensureReadableColor('#999999', bg);
      expect(ratio(luminanceOf(result), bg)).toBeGreaterThanOrEqual(3);
      expect(luminanceOf(result)).toBeGreaterThan(bg);
    });

    it('should return the same answer for the same color and background (cached)', () => {
      expect(ensureReadableColor('#eeeeee', 0.9)).toBe(ensureReadableColor('#eeeeee', 0.9));
    });

    it('should return unparseable colors unchanged', () => {
      expect(ensureReadableColor('not-a-color', DARK_BACKGROUND_LUMINANCE)).toBe('not-a-color');
    });
  });
});

describe('cssColorToRgb', () => {
  it('should parse hex and rgb()', () => {
    expect(cssColorToRgb('#fbfaf7')).toEqual([251, 250, 247]);
    expect(cssColorToRgb('#fff')).toEqual([255, 255, 255]);
    expect(cssColorToRgb('rgb(20, 19, 17)')).toEqual([20, 19, 17]);
    expect(cssColorToRgb(' rgba(1, 2, 3, 0.5) ')).toEqual([1, 2, 3]);
  });

  it('should treat a fully transparent color as no color', () => {
    // An unset background computes to rgba(0, 0, 0, 0)
    expect(cssColorToRgb('rgba(0, 0, 0, 0)')).toBeNull();
    expect(cssColorToRgb('transparent')).toBeNull();
    expect(cssColorToRgb('')).toBeNull();
  });

  it('should return null for malformed input', () => {
    expect(cssColorToRgb('#12')).toBeNull();
    expect(cssColorToRgb('definitely not a color')).toBeNull();
  });
});
