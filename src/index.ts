#!/usr/bin/env node

const argv = process.argv.slice(2);

if (argv.includes('--plain')) {
  delete process.env['FORCE_COLOR'];
  process.env['NO_COLOR'] = '1';
}

const wantsHelp = argv.includes('--help') || argv.includes('-h');

if (argv[0] === 'prompt' && !wantsHelp) {
  const { runPromptCommand } = await import('./prompt.js');
  process.exitCode = runPromptCommand(argv.slice(1));
} else if (argv[0] === 'remind' && !wantsHelp) {
  const { runRemindCommand } = await import('./remind.js');
  process.exitCode = await runRemindCommand(argv.slice(1));
} else if (argv[0] === 'today' && !wantsHelp) {
  const { runTodayCommand } = await import('./today.js');
  process.exitCode = runTodayCommand(argv.slice(1));
} else {
  await import('./cli.js');
}
