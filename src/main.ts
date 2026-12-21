import { runStartup } from './core/logo.js';
import { clearScreen } from './core/ui.js';
import { enableVimKeys } from './core/vim-keys.js';
import { probeTerminalColors, setTerminalColors } from './core/palette.js';
import type { RunAppOptions } from './app/app.js';

export interface MainOptions {
  skipLogo?: boolean;
  open?: RunAppOptions['open'];
}

export async function main(options: MainOptions = {}): Promise<void> {
  setTerminalColors(await probeTerminalColors());
  enableVimKeys();
  clearScreen();
  if (!options.skipLogo) await runStartup();
  const { runApp } = await import('./app/app.js');
  await runApp(options.open ? { open: options.open } : {});
}
