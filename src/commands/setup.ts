import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getGuildConfig, updateGuildConfig, type ConfigColumn } from '../database/config.ts';
import type { SlashCommand } from '../types.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';

const MAX_PREFIX_LENGTH = 5;

export const setup: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('setup').setDescription('Configure the prefix, log channel and roles')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(option => option.setName('prefix').setDescription('Keyword prefix').setMaxLength(MAX_PREFIX_LENGTH))
    .addChannelOption(option => option.setName('log_channel').setDescription('Log channel').addChannelTypes(ChannelType.GuildText))
    .addRoleOption(option => option.setName('manager_role').setDescription('Tester managers'))
    .addRoleOption(option => option.setName('tester_role').setDescription('Given to testers'))
    .addRoleOption(option => option.setName('helper_role').setDescription('Can edit keywords')),
  category: 'Settings',

  run(interaction) {
    const { options, guildId } = interaction;
    const updates: [ConfigColumn, string | undefined][] = [
      ['prefix', options.getString('prefix')?.trim()],
      ['log_channel', options.getChannel('log_channel')?.id],
      ['manager_role', options.getRole('manager_role')?.id],
      ['tester_role', options.getRole('tester_role')?.id],
      ['helper_role', options.getRole('helper_role')?.id],
    ];
    for (const [column, value] of updates)
      if (value) updateGuildConfig(guildId, column, value);
    const config = getGuildConfig(guildId);
    const channel = (id: string | null) => (id ? `<#${id}>` : 'Not set');
    const role = (id: string | null) => (id ? `<@&${id}>` : 'Not set');
    return respond(interaction, 'Settings Saved', {
      Prefix: `\`${config.prefix}\``,
      'Log Channel': channel(config.log_channel),
      'Tester Managers': role(config.manager_role),
      'Tester Role': role(config.tester_role),
      Helpers: role(config.helper_role),
      'Updated By': interaction.user,
    });
  },
};
