import { PermissionFlagsBits, SlashCommandBuilder, type GuildMember, type SlashCommandStringOption, type User } from 'discord.js';
import { addRecord, moderationHistory } from '../database/records.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { ignore } from '../utils/helpers.ts';
import { logToModChannel } from '../utils/modLog.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';
import { MINUTE } from '../utils/time.ts';

const DEFAULT_REASON = 'No reason given.';
const MAX_REASON_LENGTH = 400;
const MAX_TIMEOUT_MINUTES = 40320;
const MAX_PURGE = 100;
const HISTORY_PREVIEW_LENGTH = 90;
const USER_ID_PATTERN = /^\d{17,20}$/;

interface Target<Member> {
  interaction: SlashInteraction;
  user: User;
  member: Member;
  reason: string;
}

type ModerationAction = {
  data: SlashCommand['data'];
  verb: string;
  botNeeds?: 'kickable' | 'bannable' | 'moderatable';
} & (
  | { requiresMember?: true; execute(target: Target<GuildMember>): Promise<unknown> }
  | { requiresMember: false; execute(target: Target<GuildMember | null>): Promise<unknown> }
);

const commandData = (name: string, description: string, permission: bigint) => new SlashCommandBuilder()
  .setName(name).setDescription(description).setDefaultMemberPermissions(permission);

const targetCommandData = (name: string, description: string, permission: bigint) => commandData(name, description, permission)
  .addUserOption(option => option.setName('user').setDescription('Target').setRequired(true));

const reasonOption = (option: SlashCommandStringOption) =>
  option.setName('reason').setDescription('Reason').setMaxLength(MAX_REASON_LENGTH);

const PAST_TENSE: Record<string, string> = {
  kick: 'Kicked', ban: 'Banned', mute: 'Muted', unmute: 'Unmuted', warn: 'Warned',
};

function targetProblem(interaction: SlashInteraction, user: User, member: GuildMember | null, botNeeds?: ModerationAction['botNeeds']): string | null {
  if (user.id === interaction.user.id || user.id === interaction.client.user.id) return 'Invalid target.';
  if (!member) return null;
  const isOwner = interaction.user.id === interaction.guild.ownerId;
  if (!isOwner && interaction.member.roles.highest.comparePositionTo(member.roles.highest) <= 0)
    return 'Their role is equal to or above yours.';
  if (botNeeds && !member[botNeeds]) return 'My role or permissions are too low for that.';
  return null;
}

function moderationCommand(action: ModerationAction): SlashCommand {
  return {
    data: action.data,
    category: 'Moderation',
    async run(interaction) {
      const user = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') ?? DEFAULT_REASON;
      const member = await interaction.guild.members.fetch(user.id).catch(() => null);

      const problem = targetProblem(interaction, user, member, action.botNeeds);
      if (problem) return replyEphemeral(interaction, problem);

      if (action.requiresMember === false) await action.execute({ interaction, user, member, reason });
      else if (member) await action.execute({ interaction, user, member, reason });
      else return replyEphemeral(interaction, 'That user is not in this server.');

      const id = await addRecord(interaction.guildId, user.id, action.verb, reason, interaction.user.id);
      await logToModChannel(interaction.guild, `${action.verb} #${id}`, {
        User: `${user} (${user.id})`, Reason: reason, By: interaction.user,
      });
      const minutes = interaction.options.getInteger('minutes');
      return respond(interaction, `Member ${PAST_TENSE[action.verb] ?? action.verb}`, {
        User: `${user} (${user.id})`,
        Moderator: interaction.user,
        Reason: reason,
        Duration: minutes ? `${minutes} minutes` : undefined,
        'Case ID': `#${id}`,
      });
    },
  };
}

const kick = moderationCommand({
  data: targetCommandData('kick', 'Kick a member.', PermissionFlagsBits.KickMembers).addStringOption(reasonOption),
  verb: 'kick',
  botNeeds: 'kickable',
  execute: ({ member, reason }) => member.kick(reason),
});

const ban = moderationCommand({
  data: targetCommandData('ban', 'Ban a member.', PermissionFlagsBits.BanMembers).addStringOption(reasonOption),
  verb: 'ban',
  botNeeds: 'bannable',
  requiresMember: false,
  execute: ({ interaction, user, reason }) => interaction.guild.members.ban(user, { reason }),
});

const mute = moderationCommand({
  data: targetCommandData('mute', 'Mute a member.', PermissionFlagsBits.ModerateMembers)
    .addIntegerOption(option => option.setName('minutes').setDescription('Duration').setRequired(true)
      .setMinValue(1).setMaxValue(MAX_TIMEOUT_MINUTES))
    .addStringOption(reasonOption),
  verb: 'mute',
  botNeeds: 'moderatable',
  execute: ({ interaction, member, reason }) =>
    member.timeout(interaction.options.getInteger('minutes', true) * MINUTE, reason),
});

const unmute = moderationCommand({
  data: targetCommandData('unmute', 'Unmute a member.', PermissionFlagsBits.ModerateMembers).addStringOption(reasonOption),
  verb: 'unmute',
  botNeeds: 'moderatable',
  execute: ({ member, reason }) => member.timeout(null, reason),
});

const warn = moderationCommand({
  data: targetCommandData('warn', 'Warn a member by DM', PermissionFlagsBits.ModerateMembers).addStringOption(reasonOption),
  verb: 'warn',
  execute: ({ interaction, user, reason }) => user.send(`Warning in ${interaction.guild.name}: ${reason}`).catch(ignore),
});

const unban: SlashCommand = {
  data: commandData('unban', 'Unban a user by ID', PermissionFlagsBits.BanMembers)
    .addStringOption(option => option.setName('user_id').setDescription('User ID').setRequired(true)),
  category: 'Moderation',
  async run(interaction) {
    const userId = interaction.options.getString('user_id', true);
    if (!USER_ID_PATTERN.test(userId)) return replyEphemeral(interaction, 'That is not a user ID.');

    await interaction.guild.members.unban(userId);
    await logToModChannel(interaction.guild, 'unban', { User: userId, By: interaction.user });
    return respond(interaction, 'User Unbanned', { User: userId, Moderator: interaction.user });
  },
};

const history: SlashCommand = {
  data: targetCommandData('history', `Show a user's moderation record`, PermissionFlagsBits.ModerateMembers),
  category: 'Moderation',
  async run(interaction) {
    const user = interaction.options.getUser('user', true);
    const lines = (await moderationHistory(interaction.guildId, user.id))
      .map(record => `#${record.id} ${record.type}: ${record.reason.slice(0, HISTORY_PREVIEW_LENGTH)}`);
    return respond(interaction, 'Moderation History', { User: user, 'Records Shown': lines.length },
      lines.map(line => `- ${line}`).join('\n') || 'Clean record.');
  },
};

const purge: SlashCommand = {
  data: commandData('purge', `Delete up to ${MAX_PURGE} recent messages (under 14 days old)`, PermissionFlagsBits.ManageMessages)
    .addIntegerOption(option => option.setName('count').setDescription(`1-${MAX_PURGE}`).setRequired(true)
      .setMinValue(1).setMaxValue(MAX_PURGE)),
  category: 'Moderation',
  async run(interaction) {
    const { channel } = interaction;
    if (!channel) return replyEphemeral(interaction, 'Use this in a channel.');

    const deleted = await channel.bulkDelete(interaction.options.getInteger('count', true), true);
    await logToModChannel(interaction.guild, 'purge', { Channel: channel, Count: deleted.size, By: interaction.user });
    return respond(interaction, 'Messages Purged', { Channel: channel, Deleted: deleted.size, Moderator: interaction.user });
  },
};

export const moderationCommands = [kick, ban, mute, unmute, warn, unban, history, purge];
