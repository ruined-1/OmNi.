import {
  ContainerBuilder, MessageFlags, PermissionsBitField, SeparatorBuilder, TextDisplayBuilder, type Message,
} from 'discord.js';
import { commands } from '../commands/index.ts';
import { getGuildConfig } from '../database/config.ts';
import type { SlashCommand } from '../types.ts';
import { accessLabel } from '../utils/access.ts';
import { commandUsages, type CommandUsage } from '../utils/usage.ts';
import { normalizeKeyword, tagTrigger } from './tags.ts';

const HEADER = '# Bot Commands\n-# `<required>` `[optional]`';

interface HelpEntry extends CommandUsage {
  category: string;
  permission: string;
}

function permissionLabel({ access, data }: SlashCommand): string {
  if (access) return accessLabel(access);
  const permissions = data.toJSON().default_member_permissions;
  if (!permissions) return 'Everyone';
  return new PermissionsBitField(BigInt(permissions)).toArray()
    .map(name => name.replace('Guild', 'Server').replace(/(?<=[a-z])(?=[A-Z])/g, ' '))
    .join(', ');
}

function helpEntries(prefix: string): HelpEntry[] {
  const entries = commands.flatMap(command => {
    const permission = permissionLabel(command);
    return commandUsages(command).map(usage => ({ ...usage, category: command.category, permission }));
  });
  return [...entries, { ...tagTrigger, usage: `${prefix}${tagTrigger.usage}`, permission: 'Everyone' }];
}

function formatSection(category: string, entries: HelpEntry[]): string {
   // If every entry in the section has the same permission, display it once beneath
  // the section heading. Otherwise, display each entry's permission alongside its description.
  const shared = new Set(entries.map(entry => entry.permission)).size === 1 ? entries[0]?.permission : undefined;
  const lines = entries.flatMap(({ usage, description, textUsage, permission }) => [
    `- **\`${usage}\`**`,
    `  ${description}${shared ? '' : ` - *${permission}*`}`,
    ...(textUsage ? [`  Or type \`${textUsage}\``] : []),
  ]);
  return [`## ${category}`, ...(shared ? [`-# ${shared}`] : []), ...lines].join('\n');
}

export function buildHelpSections(prefix: string): string[] {
  const categories = Map.groupBy(helpEntries(prefix), entry => entry.category);
  return [HEADER, ...Array.from(categories, ([category, entries]) => formatSection(category, entries))];
}

export async function handleHelpTrigger(message: Message): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const { prefix } = getGuildConfig(message.guildId);
  if (!message.content.startsWith(prefix)) return false;
  if (normalizeKeyword(message.content.slice(prefix.length)) !== 'help') return false;

  const container = new ContainerBuilder();
  buildHelpSections(prefix).forEach((section, index) => {
    if (index) container.addSeparatorComponents(new SeparatorBuilder());
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(section));
  });
  await message.reply({
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false },
  });
  return true;
}
