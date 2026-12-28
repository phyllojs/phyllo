#!/usr/bin/env bun

import { argv } from 'bun';
import { execute, Program } from 'rebake';

import { description, version } from '../package.json';
import { InitCommand } from './commands/init';

export { InitCommand };
export { ThemeCommand } from './commands/theme';
export { createProject } from './project';
export { createTheme } from './theme';
export { executeCommand } from './execute-command';

if (import.meta.main) {
  @Program({
    name: 'create-phyllo',
    description,
    version,
    commands: [InitCommand],
  })
  class CreatePhyllo {}

  const args = argv.slice(2);
  const [command] = args;

  // Rebake 0.1 没有默认命令，仅在创建项目时补上 init。
  execute(
    CreatePhyllo,
    command === 'init' || command === '--version' || command === '-v'
      ? args
      : ['init', ...args],
  );
}
