import {
  ActionRowBuilder, ContainerBuilder, MessageFlags, PermissionsBitField, SectionBuilder, SeparatorBuilder,
  SeparatorSpacingSize, SlashCommandBuilder, StringSelectMenuBuilder, PermissionFlagsBits, TextDisplayBuilder, ThumbnailBuilder,
  type Interaction, type Message, type GuildMember, type User,
} from 'discord.js';
import { replyEphemeral } from '../utils/replies.ts';
import { commands } from '../commands/index.ts';
import { getGuildConfig } from '../database/config.ts';
import type { SlashCommand } from '../types.ts';
import { accessLabel, hasAccess } from '../utils/access.ts';
import { commandUsages, type CommandUsage } from '../utils/usage.ts';
import { normalizeKeyword, tagTrigger } from './tags.ts';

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

async function canUse(command: SlashCommand, member: GuildMember): Promise<boolean> {
  if (command.hidden) return false;
  if (command.access) {
    return hasAccess(
      { guildId: member.guild.id, member, memberPermissions: member.permissions, reply: async () => undefined },
      command.access);
  }
  const required = command.data.toJSON().default_member_permissions;
  if (!required) return true;
  return required === '0'
    ? member.permissions.has(PermissionFlagsBits.Administrator)
    : member.permissions.has(BigInt(required));
}

async function helpEntries(prefix: string, member: GuildMember): Promise<HelpEntry[]> {
  const usable = await Promise.all(commands.map(command => canUse(command, member)));
  const entries = commands.filter((_, index) => usable[index]).flatMap(command => {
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

const HELP_COLOR = 0x5865f2;
const CATEGORY_ICONS: Record<string, string> = {
  'Tester Management': '🛠️', Moderation: '🛡️', 'Embed Management': '🏷️', Automod: '🤖',
  Announcements: '📢', Economy: '💰', Gambling: '🎰', Settings: '⚙️',
};
const iconFor = (category: string) => CATEGORY_ICONS[category] ?? '📁';
const plural = (count: number) => `${count} command${count === 1 ? '' : 's'}`;
const text = (content: string) => new TextDisplayBuilder().setContent(content.slice(0, 3800));
const divider = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

async function helpView(prefix: string, page: string, ownerId: string, bot: User, member: GuildMember) {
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
    ? formatSection(page, entries).split('\n').slice(1).join('\n')
    : [...groups].map(([category, list]) => `${iconFor(category)} **${category}** › ${plural(list.length)}`).join('\n');

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`help:menu:${ownerId}`)
    .setPlaceholder('Choose a category…')
    .addOptions(
      { label: 'Overview', value: 'home', description: 'Back to the start', emoji: { name: '🏠' }, default: page === 'home' },
      ...[...groups].map(([category, list]) => ({
        label: category, value: category, description: plural(list.length),
        emoji: { name: iconFor(category) }, default: page === category,
      })),
    );

  const container = new ContainerBuilder()
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(text(header))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(bot.displayAvatarURL({ extension: 'png', size: 128 }))))
    .addSeparatorComponents(divider())
    .addTextDisplayComponents(text(body))
    .addSeparatorComponents(divider())
    .addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu))
    .addTextDisplayComponents(text('-# `<required>` `[optional]`'));

  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [], repliedUser: false } };
}

export async function handleHelpTrigger(message: Message): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const { prefix } = await getGuildConfig(message.guildId);
  if (!message.content.startsWith(prefix)) return false;
  if (normalizeKeyword(message.content.slice(prefix.length)) !== 'help') return false;

  const member = message.member ?? await message.guild.members.fetch(message.author.id);
  await message.reply(await helpView(prefix, 'home', message.author.id, message.client.user, member));
  return true;
}

export async function handleHelpInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.inCachedGuild() || !interaction.isStringSelectMenu() || !interaction.customId.startsWith('help:')) return false;
  const ownerId = interaction.customId.split(':')[2] ?? '';
  if (interaction.user.id !== ownerId) {
    await replyEphemeral(interaction, 'Type the help command yourself to get your own menu.');
    return true;
  }
  const { prefix } = await getGuildConfig(interaction.guildId);
  await interaction.update(await helpView(prefix, interaction.values[0] ?? 'home', ownerId, interaction.client.user, interaction.member));
  return true;
}

export function createHelpCommand(): SlashCommand {
  return {
    data: new SlashCommandBuilder().setName('help').setDescription('Show the command list (only you can see it)'),
    category: 'Settings',
    async run(interaction) {
      const { prefix } = await getGuildConfig(interaction.guildId);
      return interaction.reply({
        ...await helpView(prefix, 'home', interaction.user.id, interaction.client.user, interaction.member),
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
    },
  };
}