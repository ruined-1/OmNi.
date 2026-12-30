import {
  ActionRowBuilder, ChannelType, ModalBuilder, PermissionFlagsBits, SlashCommandBuilder, TextInputBuilder,
  TextInputStyle, type Client, type Interaction, type ModalSubmitInteraction,
} from 'discord.js';
import {
  MAX_ANNOUNCEMENTS, addAnnouncement, countAnnouncements, deleteAnnouncement, dueAnnouncements, listAnnouncements,
  removeAnnouncement, rescheduleAnnouncement, type Announcement,
} from '../database/announcements.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { ignore } from '../utils/helpers.ts';
import { TEXT_DISPLAY_LIMIT, card, replyEphemeral, respond } from '../utils/replies.ts';

const MODAL_PREFIX = 'ann:new:';
const MINUTE = 60_000;
const HOUR = 3_600_000;
const PREVIEW_LENGTH = 120;

const stamp = (ms: number, style: 'f' | 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

function payload(a: Pick<Announcement, 'title' | 'body' | 'ping_role'>) {
  const text = [a.ping_role ? `<@&${a.ping_role}>` : '', a.title ? `## ${a.title}` : '', a.body].filter(Boolean).join('\n\n');
  return { ...card(text.slice(0, TEXT_DISPLAY_LIMIT)), allowedMentions: { roles: a.ping_role ? [a.ping_role] : [] } };
}

function announcementModal(customId: string): ModalBuilder {
  const row = (id: string, label: string, style: TextInputStyle, max: number, required: boolean) =>
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required));
  return new ModalBuilder().setCustomId(customId).setTitle('New Announcement').addComponents(
    row('title', 'Title (optional)', TextInputStyle.Short, 100, false),
    row('body', 'Message', TextInputStyle.Paragraph, 3500, true));
}

async function createAnnouncement(i: ModalSubmitInteraction<'cached'>) {
  const [, , channelId = '', startMinutes = '0', repeatHours = '0', pingRole = '0'] = i.customId.split(':');
  const channel = await i.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) return replyEphemeral(i, 'I cannot post in that channel.');
  if (countAnnouncements(i.guildId) >= MAX_ANNOUNCEMENTS)
    return replyEphemeral(i, `You can have up to ${MAX_ANNOUNCEMENTS} announcements. Delete one first.`);

  const title = i.fields.getTextInputValue('title').trim();
  const body = i.fields.getTextInputValue('body').trim();
  if (!body) return replyEphemeral(i, 'The message cannot be blank.');

  const nextAt = Date.now() + Number(startMinutes) * MINUTE;
  const repeatMs = Number(repeatHours) * HOUR;
  const ping = pingRole === '0' ? null : pingRole;
  const id = addAnnouncement({
    guild: i.guildId, channel: channelId, title, body, next_at: nextAt, repeat_ms: repeatMs, ping_role: ping,
  });
  return respond(i, 'Announcement Scheduled', {
    ID: `#${id}`,
    Channel: channel,
    'First Post': `${stamp(nextAt, 'f')} (${stamp(nextAt, 'R')})`,
    Repeats: repeatMs ? `Every ${repeatHours} hour(s)` : 'Once',
    Ping: ping ? `<@&${ping}>` : 'None',
    'Scheduled By': i.user,
  }, body.slice(0, 500));
}

export async function handleAnnouncementInteraction(i: Interaction): Promise<boolean> {
  if (!i.inCachedGuild() || !i.isModalSubmit() || !i.customId.startsWith(MODAL_PREFIX)) return false;
  try {
    if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) await replyEphemeral(i, 'Server managers only.');
    else await createAnnouncement(i);
  } catch (err) {
    console.error(err);
    if (!i.replied && !i.deferred) await replyEphemeral(i, 'Something went wrong. Check the console.').catch(ignore);
  }
  return true;
}

export function startAnnouncementTimer(client: Client<true>): void {
  setInterval(async () => {
    try {
      for (const a of dueAnnouncements()) {
        // Reschedule first so a slow send can never post twice. Missed repeats are skipped, not replayed.
        if (a.repeat_ms > 0) {
          const missed = Math.floor((Date.now() - a.next_at) / a.repeat_ms) + 1;
          rescheduleAnnouncement(a.id, a.next_at + missed * a.repeat_ms);
        } else removeAnnouncement(a.id);
        const channel = await client.channels.fetch(a.channel).catch(() => null);
        if (channel?.isSendable()) await channel.send(payload(a)).catch(console.error);
      }
    } catch (err) {
      console.error(err);
    }
  }, 30_000).unref();
}

const SUBCOMMANDS: Record<string, (interaction: SlashInteraction) => unknown> = {
  create(interaction) {
    const { options } = interaction;
    const channel = options.getChannel('channel', true);
    const start = options.getInteger('in_minutes', true);
    const repeat = options.getInteger('repeat_hours') ?? 0;
    const ping = options.getRole('ping')?.id ?? '0';
    return interaction.showModal(announcementModal(`${MODAL_PREFIX}${channel.id}:${start}:${repeat}:${ping}`));
  },
  list(interaction) {
    const items = listAnnouncements(interaction.guildId);
    const lines = items.map(a => {
      const repeats = a.repeat_ms ? `every ${a.repeat_ms / HOUR}h` : 'once';
      return `- **#${a.id}** <#${a.channel}> • next ${stamp(a.next_at, 'R')} • ${repeats}\n  ${(a.title || a.body).slice(0, PREVIEW_LENGTH)}`;
    });
    return respond(interaction, `Announcements (${items.length})`, {}, lines.join('\n') || 'No scheduled announcements.');
  },
  delete(interaction) {
    const id = interaction.options.getInteger('id', true);
    if (!deleteAnnouncement(interaction.guildId, id)) return replyEphemeral(interaction, 'No announcement with that ID.');
    return respond(interaction, 'Announcement Deleted', { ID: `#${id}`, 'Deleted By': interaction.user });
  },
};

const announce: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('announce').setDescription('Schedule announcements')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub => sub.setName('create').setDescription('Schedule an announcement')
      .addChannelOption(option => option.setName('channel').setDescription('Where to post')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
      .addIntegerOption(option => option.setName('in_minutes').setDescription('First post, in how many minutes')
        .setRequired(true).setMinValue(1).setMaxValue(43_200))
      .addIntegerOption(option => option.setName('repeat_hours').setDescription('Repeat every X hours (leave empty for once)')
        .setMinValue(1).setMaxValue(720))
      .addRoleOption(option => option.setName('ping').setDescription('Role to ping')))
    .addSubcommand(sub => sub.setName('list').setDescription('Show scheduled announcements'))
    .addSubcommand(sub => sub.setName('delete').setDescription('Delete an announcement')
      .addIntegerOption(option => option.setName('id').setDescription('Announcement ID').setRequired(true).setMinValue(1))),
  category: 'Announcements',
  run: interaction => SUBCOMMANDS[interaction.options.getSubcommand()]?.(interaction),
};

export const announcementCommands = [announce];