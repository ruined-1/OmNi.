import {
  ChannelType, PermissionFlagsBits, SlashCommandBuilder,
  type SlashCommandBooleanOption, type SlashCommandStringOption,
} from 'discord.js';
import { SEVERITIES, type Severity } from '../database/automod.ts';
import {
  allowDomain, getFilterSettings, listDomains, removeDomain, updateFilterSettings,
} from '../database/filters.ts';
import { findCase } from '../database/records.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { discordTimestamp } from '../utils/helpers.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';

const DOMAIN_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;

const enabledOption = (option: SlashCommandBooleanOption) =>
  option.setName('enabled').setDescription('Turn on or off').setRequired(true);
const actionOption = (option: SlashCommandStringOption) =>
  option.setName('action').setDescription('Punishment').addChoices(...SEVERITIES.map(level => ({ name: level, value: level })));
const domainOption = (option: SlashCommandStringOption) =>
  option.setName('domain').setDescription('Domain, e.g. youtube.com').setRequired(true).setMaxLength(100);

const cleanDomain = (input: string) =>
  input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0] ?? '';
const optionalAction = (interaction: SlashInteraction) =>
  (interaction.options.getString('action') as Severity | null) ?? undefined;

const SUBCOMMANDS: Record<string, (interaction: SlashInteraction) => unknown> = {
  spam(interaction) {
    updateFilterSettings(interaction.guildId, {
      spam_on: interaction.options.getBoolean('enabled', true) ? 1 : 0,
      spam_limit: interaction.options.getInteger('messages') ?? undefined,
      spam_seconds: interaction.options.getInteger('seconds') ?? undefined,
      spam_action: optionalAction(interaction),
    });
    const s = getFilterSettings(interaction.guildId);
    return respond(interaction, 'Anti-Spam Updated', {
      Status: s.spam_on ? 'On' : 'Off',
      Trigger: `${s.spam_limit} messages in ${s.spam_seconds}s`,
      Punishment: s.spam_action,
      'Updated By': interaction.user,
    });
  },
  links(interaction) {
    updateFilterSettings(interaction.guildId, {
      links_on: interaction.options.getBoolean('enabled', true) ? 1 : 0,
      links_action: optionalAction(interaction),
    });
    const s = getFilterSettings(interaction.guildId);
    return respond(interaction, 'Link Filter Updated', {
      Status: s.links_on ? 'On' : 'Off', Punishment: s.links_action, 'Updated By': interaction.user,
    });
  },
  'allow-domain'(interaction) {
    const domain = cleanDomain(interaction.options.getString('domain', true));
    if (!DOMAIN_PATTERN.test(domain)) return replyEphemeral(interaction, 'That does not look like a domain.');
    allowDomain(interaction.guildId, domain);
    return respond(interaction, 'Domain Allowed', { Domain: domain, 'Added By': interaction.user });
  },
  'remove-domain'(interaction) {
    const domain = cleanDomain(interaction.options.getString('domain', true));
    if (!removeDomain(interaction.guildId, domain)) return replyEphemeral(interaction, 'That domain is not on the list.');
    return respond(interaction, 'Domain Removed', { Domain: domain, 'Removed By': interaction.user });
  },
  'message-log'(interaction) {
    const channel = interaction.options.getChannel('channel');
    updateFilterSettings(interaction.guildId, { message_log: channel?.id ?? null });
    return respond(interaction, 'Message Log Updated', { Channel: channel ?? 'Off', 'Updated By': interaction.user });
  },
  status(interaction) {
    const s = getFilterSettings(interaction.guildId);
    return respond(interaction, 'Filter Settings', {
      'Anti-Spam': `${s.spam_on ? 'On' : 'Off'} (${s.spam_limit} messages in ${s.spam_seconds}s, ${s.spam_action})`,
      'Link Filter': `${s.links_on ? 'On' : 'Off'} (${s.links_action})`,
      'Allowed Domains': listDomains(interaction.guildId).join(', ') || 'None',
      'Message Log': s.message_log ? `<#${s.message_log}>` : 'Off',
    });
  },
};

const filter: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('filter').setDescription('Configure anti-spam, link filter and message log')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub => sub.setName('spam').setDescription('Configure anti-spam')
      .addBooleanOption(enabledOption)
      .addIntegerOption(option => option.setName('messages').setDescription('Messages that count as spam').setMinValue(2).setMaxValue(20))
      .addIntegerOption(option => option.setName('seconds').setDescription('Within how many seconds').setMinValue(2).setMaxValue(30))
      .addStringOption(actionOption))
    .addSubcommand(sub => sub.setName('links').setDescription('Configure the link filter')
      .addBooleanOption(enabledOption).addStringOption(actionOption))
    .addSubcommand(sub => sub.setName('allow-domain').setDescription('Allow links to a domain').addStringOption(domainOption))
    .addSubcommand(sub => sub.setName('remove-domain').setDescription('Stop allowing a domain').addStringOption(domainOption))
    .addSubcommand(sub => sub.setName('message-log').setDescription('Set the message log channel (empty turns it off)')
      .addChannelOption(option => option.setName('channel').setDescription('Log channel').addChannelTypes(ChannelType.GuildText)))
    .addSubcommand(sub => sub.setName('status').setDescription('Show the current filter settings')),
  category: 'Automod',
  run: interaction => SUBCOMMANDS[interaction.options.getSubcommand()]?.(interaction),
};

const caseLookup: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('case').setDescription('Look up a moderation case by ID')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addIntegerOption(option => option.setName('id').setDescription('Case number').setRequired(true).setMinValue(1)),
  category: 'Moderation',
  run(interaction) {
    const record = findCase(interaction.guildId, interaction.options.getInteger('id', true));
    if (!record) return replyEphemeral(interaction, 'No case with that ID.');
    const lines = [
      `## Case #${record.id} • ${record.type}`,
      '',
      `* **User:** <@${record.user}>`,
      `* **Moderator:** <@${record.mod}>`,
      `* **Date:** ${discordTimestamp(record.at, 'f')}`,
      `* **Reason:** ${record.reason}`,
      ...(record.type === 'infraction' ? [`* **Status:** ${record.active ? 'Active' : 'Pardoned'}`] : []),
    ];
    return respond(interaction, `Case #${record.id} • ${record.type}`, {
      User: `<@${record.user}>`,
      Moderator: `<@${record.mod}>`,
      Date: discordTimestamp(record.at, 'f'),
      Reason: record.reason,
      Status: record.type === 'infraction' ? (record.active ? 'Active' : 'Pardoned') : undefined,
    });
  },
};

export const filterCommands = [filter, caseLookup];