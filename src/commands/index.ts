import { testerProgramCommands } from '../features/testerPrograms.ts';
import type { SlashCommand } from '../types.ts';
import { denyAccess, hasAccess, type AccessTarget } from '../utils/access.ts';
import { automod } from './automod.ts';
import { moderationCommands } from './moderation.ts';
import { setup } from './setup.ts';
import { tagCommands } from './tags.ts';
import { testerCommands } from './tester.ts';
import { filterCommands } from './filters.ts';
import { announcementCommands } from '../features/announcements.ts';
import { economyCommands } from './economy.ts';
import { gamblingCommands } from './gambling.ts';
import { adminCommands } from './admin.ts';
import { createHelpCommand } from '../features/help.ts';

export const commands: readonly SlashCommand[] = [
  createHelpCommand(),
  ...testerCommands,
  ...testerProgramCommands,
  ...moderationCommands,
  ...tagCommands,
  ...filterCommands,
  ...announcementCommands,
  ...economyCommands,
  ...gamblingCommands,
  ...adminCommands,
  automod,
  setup,
];

export const commandsByName = new Map(commands.map(command => [command.data.name, command]));

export async function runCommand<Ctx extends AccessTarget>(command: SlashCommand<Ctx>, ctx: Ctx): Promise<unknown> {
  if (command.access && !await hasAccess(ctx, command.access)) return denyAccess(ctx, command.access);
  return command.run(ctx);
}
