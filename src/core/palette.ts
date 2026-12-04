export type Rgb = readonly [number, number, number];

export interface TerminalColors {
  fg: Rgb;
  bg: Rgb;
}

let detected: TerminalColors | undefined;

/** The terminal's own foreground and background, when it answered the startup query. */
export function terminalColors(): TerminalColors | undefined {
  return detected;
}

export function setTerminalColors(colors: TerminalColors | undefined): void {
  detected = colors;
}

export function blend(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  const mix = (index: 0 | 1 | 2) => Math.round(fg[index] * alpha + bg[index] * (1 - alpha));
  return [mix(0), mix(1), mix(2)];
}

export function isLight(color: Rgb): boolean {
  return 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2] > 128;
}

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function luminance(color: Rgb): number {
  return 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** The color itself when it reaches the ratio, else the least shift toward black or white that does. */
export function readable(color: Rgb, bg: Rgb, ratio: number): Rgb {
  if (contrast(color, bg) >= ratio) return color;
  const end: Rgb =
    contrast([0, 0, 0], bg) > contrast([255, 255, 255], bg) ? [0, 0, 0] : [255, 255, 255];
  for (let step = 1; step <= 32; step += 1) {
    const candidate = blend(end, color, step / 32);
    if (contrast(candidate, bg) >= ratio) return candidate;
  }
  return end;
}

/** Parses the `rgb:R/G/B` body of an OSC 10 or 11 reply, with one to four hex digits per channel. */
export function parseOscColor(body: string): Rgb | undefined {
  const match = /^rgba?:([\da-f]{1,4})\/([\da-f]{1,4})\/([\da-f]{1,4})/i.exec(body);
  if (!match) return undefined;
  const channel = (hex: string) =>
    Math.round((Number.parseInt(hex, 16) / (16 ** hex.length - 1)) * 255);
  return [channel(match[1] ?? '0'), channel(match[2] ?? '0'), channel(match[3] ?? '0')];
}

const REPLY_RE = /\x1b\](1[01]);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
const DA1_RE = /\x1b\[\?[\d;]*c/;

export function parseColorReplies(text: string): Partial<TerminalColors> & { done: boolean } {
  const result: Partial<TerminalColors> & { done: boolean } = { done: DA1_RE.test(text) };
  for (const [, code, body] of text.matchAll(REPLY_RE)) {
    const color = parseOscColor(body ?? '');
    if (!color) continue;
    if (code === '10') result.fg = color;
    else result.bg = color;
  }
  return result;
}

const QUERY = '\x1b]10;?\x1b\\\x1b]11;?\x1b\\\x1b[c';

/**
 * Asks the terminal for its colors. Every terminal answers the trailing DA1 query, so one that ignores
 * the color queries is detected by that reply instead of by waiting out the timeout.
 */
export function probeTerminalColors(timeoutMs = 250): Promise<TerminalColors | undefined> {
  const { stdin, stdout } = process;
  const term = (process.env['TERM'] ?? '').toLowerCase();
  const legacyConsole = process.platform === 'win32' && !process.env['WT_SESSION'];
  if (!stdin.isTTY || !stdout.isTTY || term === 'dumb' || legacyConsole) {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    let received = '';
    const finish = () => {
      clearTimeout(timer);
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      const { fg, bg } = parseColorReplies(received);
      // tmux under mosh reports white whatever the real background is.
      const suspect = process.env['TMUX'] && bg?.every((channel) => channel === 255);
      resolve(fg && bg && !suspect ? { fg, bg } : undefined);
    };
    const onData = (chunk: Buffer) => {
      received += chunk.toString('latin1');
      if (parseColorReplies(received).done) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    stdin.setRawMode(true);
    stdin.on('data', onData);
    stdin.resume();
    stdout.write(QUERY);
  });
}
