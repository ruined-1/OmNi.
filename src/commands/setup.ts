import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from '../database/config.ts';
import type { SlashCommand } from '../types.ts';
import { respond } from '../utils/replies.ts';

const MAX_PREFIX_LENGTH = 5;

const channel = (id: string | null) => (id ? `<#${id}>` : 'Not set');
const role = (id: string | null) => (id ? `<@&${id}>` : 'Not set');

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

  async run(interaction) {
    const { options, guildId } = interaction;
    await updateGuildConfig(guildId, {
      prefix: options.getString('prefix')?.trim(),
      logChannel: options.getChannel('log_channel')?.id,
      managerRole: options.getRole('manager_role')?.id,
      testerRole: options.getRole('tester_role')?.id,
      helperRole: options.getRole('helper_role')?.id,
    });
    const config = await getGuildConfig(guildId);
    return respond(interaction, 'Settings Saved', {
      Prefix: `\`${config.prefix}\``,
      'Log Channel': channel(config.logChannel),
      'Tester Managers': role(config.managerRole),
      'Tester Role': role(config.testerRole),
      Helpers: role(config.helperRole),
      'Updated By': interaction.user,
    });
  },
};
