import { announcementCommands } from '../features/announcements.ts';
import { helpCommand } from '../features/help.ts';
import { testerProgramCommands } from '../features/testerPrograms.ts';
import type { SlashCommand } from '../types.ts';
import { denyAccess, hasAccess, type AccessTarget } from '../utils/access.ts';
import { adminCommands } from './admin.ts';
import { automod } from './automod.ts';
import { economyCommands } from './economy.ts';
import { filterCommands } from './filters.ts';
import { blackjackCommands } from './gambling/blackjack.ts';
import { quickGames } from './gambling/games.ts';
import { moderationCommands } from './moderation.ts';
import { setup } from './setup.ts';
import { tagCommands } from './tags.ts';
import { testerCommands } from './tester.ts';

export const commands: readonly SlashCommand[] = [
  helpCommand,
  ...testerCommands,
  ...testerProgramCommands,
  ...moderationCommands,
  ...tagCommands,
  ...filterCommands,
  ...announcementCommands,
  ...economyCommands,
  ...quickGames,
  ...blackjackCommands,
  ...adminCommands,
  automod,
  setup,
];

export const commandsByName = new Map(commands.map(command => [command.data.name, command]));

export async function runCommand<Ctx extends AccessTarget>(command: SlashCommand<Ctx>, ctx: Ctx): Promise<unknown> {
  if (command.access && !await hasAccess(ctx, command.access)) return denyAccess(ctx, command.access);
  return command.run(ctx);
}
