#!/usr/bin/env node

const argv = process.argv.slice(2);

if (argv.includes('--plain')) {
  delete process.env['FORCE_COLOR'];
  process.env['NO_COLOR'] = '1';
}

if (argv[0] === 'prompt' && !argv.includes('--help')) {
  const { runPromptCommand } = await import('./prompt.js');
  process.exitCode = runPromptCommand(argv.slice(1));
} else if (argv[0] === 'remind' && !argv.includes('--help')) {
  const { runRemindCommand } = await import('./remind.js');
  process.exitCode = await runRemindCommand(argv.slice(1));
} else if (argv[0] === 'today' && !argv.includes('--help')) {
  const { runTodayCommand } = await import('./today.js');
  process.exitCode = runTodayCommand(argv.slice(1));
} else {
  await import('./cli.js');
}
