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

const PERMISSION_OVERRIDES: Record<string, string> = {
  kick: 'Staff or Server Manager',
  ban: 'Staff with Ban permission or Server Manager',
  mute: 'Staff or Server Manager',
  unmute: 'Staff or Server Manager',
  warn: 'Staff or Server Manager',
  unban: 'Staff with Ban permissionor Server Manager',
  history: 'Staff or Server Manager',
  purge: 'Staff or Server Manager',
  case: 'Staff or Server Manager',
};

function permissionLabel({ access, data }: SlashCommand): string {
  const override = PERMISSION_OVERRIDES[data.name];
  if (override) return override;
  if (access) return accessLabel(access);
  const permissions = data.toJSON().default_member_permissions;
  if (!permissions) return 'Everyone';
  return new PermissionsBitField(BigInt(permissions)).toArray()
    .map(name => name.replace('Guild', 'Server').replace(/(?<=[a-z])(?=[A-Z])/g, ' '))
    .join(', ');
}

function helpEntries(prefix: string): HelpEntry[] {
  const entries = commands
    .filter(command => !command.hidden)
    .flatMap(command => {
      const permission = permissionLabel(command);
      return commandUsages(command).map(usage => ({ ...usage, category: command.category, permission }));
    });
  return [...entries, { ...tagTrigger, usage: `${prefix}${tagTrigger.usage}`, permission: 'All Members' }];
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

const PAGE_LIMIT = 3500;

function paginate(sections: string[]): string[][] {
  const pages: string[][] = [];
  let page: string[] = [];
  let length = 0;
  for (const text of sections) {
    const section = text.slice(0, 3900);
    if (page.length && length + section.length > PAGE_LIMIT) {
      pages.push(page);
      page = [];
      length = 0;
    }
    page.push(section);
    length += section.length;
  }
  if (page.length) pages.push(page);
  return pages;
}

export async function handleHelpTrigger(message: Message): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const { prefix } = getGuildConfig(message.guildId);
  if (!message.content.startsWith(prefix)) return false;
  if (normalizeKeyword(message.content.slice(prefix.length)) !== 'help') return false;

  for (const [index, sections] of paginate(buildHelpSections(prefix)).entries()) {
    const container = new ContainerBuilder();
    sections.forEach((section, i) => {
      if (i) container.addSeparatorComponents(new SeparatorBuilder());
      container.addTextDisplayComponents(new TextDisplayBuilder().setContent(section));
    });
    const payload = {
      components: [container],
      flags: MessageFlags.IsComponentsV2 as const,
      allowedMentions: { parse: [], repliedUser: false },
    };
    if (index === 0) await message.reply(payload);
    else await message.channel.send(payload);
  }
  return true;
}
