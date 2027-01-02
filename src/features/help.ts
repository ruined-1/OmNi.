import {
  ActionRowBuilder, ContainerBuilder, MessageFlags, PermissionFlagsBits, PermissionsBitField, SectionBuilder,
  SeparatorBuilder, SeparatorSpacingSize, SlashCommandBuilder, StringSelectMenuBuilder, TextDisplayBuilder,
  ThumbnailBuilder, type GuildMember, type Message,
} from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import type { CommandCategory, ComponentHandler, SlashCommand } from '../types.ts';
import { accessLabel, hasAccess } from '../utils/access.ts';
import { authorMember } from '../utils/helpers.ts';
import { replyEphemeral } from '../utils/replies.ts';
import { commandUsages, type CommandUsage } from '../utils/usage.ts';
import { readKeyword, tagTrigger } from './tags.ts';

const MENU_SCOPE = 'help';
const HOME = 'home';
const TEXT_LIMIT = 3800;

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
  unban: 'Staff with Ban permission or Server Manager',
  history: 'Staff or Server Manager',
  purge: 'Staff or Server Manager',
  case: 'Staff or Server Manager',
};

const CATEGORY_ICONS: Record<CommandCategory, string> = {
  'Tester Management': '🛠️', Moderation: '🛡️', 'Keyword Embeds': '🏷️', Automod: '🤖',
  Announcements: '📢', Economy: '💰', Gambling: '🎰', Settings: '⚙️', Admin: '🔧',
};

const iconFor = (category: string) => CATEGORY_ICONS[category as CommandCategory] ?? '📁';
const plural = (count: number) => `${count} command${count === 1 ? '' : 's'}`;
const text = (content: string) => new TextDisplayBuilder().setContent(content.slice(0, TEXT_LIMIT));
const divider = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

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

async function canUse(command: SlashCommand, member: GuildMember): Promise<boolean> {
  if (command.hidden) return false;
  if (command.access) {
    return hasAccess({ guildId: member.guild.id, member, memberPermissions: member.permissions }, command.access);
  }
  const required = command.data.toJSON().default_member_permissions;
  if (!required) return true;
  return member.permissions.has(required === '0' ? PermissionFlagsBits.Administrator : BigInt(required));
}

async function helpEntries(prefix: string, member: GuildMember): Promise<HelpEntry[]> {
  const { commands } = await import('../commands/index.ts');
  const usable = await Promise.all(commands.map(command => canUse(command, member)));
  const entries = commands.filter((_, index) => usable[index]).flatMap(command => {
    const permission = permissionLabel(command);
    return commandUsages(command).map(usage => ({ ...usage, category: command.category, permission }));
  });
  return [...entries, { ...tagTrigger, usage: `${prefix}${tagTrigger.usage}`, permission: 'All Members' }];
}

function formatEntries(entries: HelpEntry[]): string {
  // If every entry in the section has the same permission, display it once beneath
  // the section heading. Otherwise, display each entry's permission alongside its description.
  const shared = new Set(entries.map(entry => entry.permission)).size === 1 ? entries[0]?.permission : undefined;
  const lines = entries.flatMap(({ usage, description, textUsage, permission }) => [
    `- **\`${usage}\`**`,
    `  ${description}${shared ? '' : ` - *${permission}*`}`,
    ...(textUsage ? [`  Or type \`${textUsage}\``] : []),
  ]);
  return [...(shared ? [`-# ${shared}`] : []), ...lines].join('\n');
}

async function helpView(member: GuildMember, page = HOME) {
  const { prefix } = await getGuildConfig(member.guild.id);
  const groups = Map.groupBy(await helpEntries(prefix, member), entry => entry.category);
  const entries = groups.get(page);

  const header = entries
    ? `## ${iconFor(page)} ${page}\n-# Use the menu below to switch categories`
    : [
      '## 📖 ✦ Bot Commands ✦',
      'Pick a category from the menu below to see its commands.',
      `-# Prefix: \`${prefix}\` • Tester text commands start with \`.\``,
    ].join('\n');
  const body = entries
    ? formatEntries(entries)
    : [...groups].map(([category, list]) => `${iconFor(category)} **${category}** › ${plural(list.length)}`).join('\n');

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${MENU_SCOPE}:menu:${member.id}`)
    .setPlaceholder('Choose a category…')
    .addOptions(
      { label: 'Overview', value: HOME, description: 'Back to the start', emoji: { name: '🏠' }, default: page === HOME },
      ...[...groups].map(([category, list]) => ({
        label: category, value: category, description: plural(list.length),
        emoji: { name: iconFor(category) }, default: page === category,
      })),
    );

  const botAvatar = member.client.user.displayAvatarURL({ extension: 'png', size: 128 });
  const container = new ContainerBuilder()
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(text(header))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(botAvatar)))
    .addSeparatorComponents(divider())
    .addTextDisplayComponents(text(body))
    .addSeparatorComponents(divider())
    .addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu))
    .addTextDisplayComponents(text('-# `<required>` `[optional]`'));

  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [], repliedUser: false } };
}

export async function handleHelpTrigger(message: Message<true>): Promise<boolean> {
  const trigger = await readKeyword(message);
  if (trigger?.keyword !== 'help') return false;
  const member = await authorMember(message);
  if (!member) return false;
  await message.reply(await helpView(member));
  return true;
}

export const helpMenuHandler: ComponentHandler = {
  scope: MENU_SCOPE,
  async stringSelect(interaction, [, ownerId]) {
    if (interaction.user.id !== ownerId) return replyEphemeral(interaction, 'Type the help command yourself to get your own menu.');
    return interaction.update(await helpView(interaction.member, interaction.values[0]));
  },
};

export const helpCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('help').setDescription('Show the command list (only you can see it)'),
  category: 'Settings',
  async run(interaction) {
    return interaction.reply({
      ...await helpView(interaction.member),
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  },
};
