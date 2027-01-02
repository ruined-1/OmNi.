import {
  ActionRowBuilder, ChannelType, ModalBuilder, PermissionFlagsBits, SlashCommandBuilder, TextInputBuilder,
  TextInputStyle, type Client, type ModalSubmitInteraction,
} from 'discord.js';
import {
  MAX_ANNOUNCEMENTS, addAnnouncement, advanceAnnouncement, countAnnouncements, deleteAnnouncement, dueAnnouncements,
  listAnnouncements, type Announcement,
} from '../database/announcements.ts';
import type { ComponentHandler, SlashCommand } from '../types.ts';
import { TEXT_DISPLAY_LIMIT, card, replyEphemeral, respond } from '../utils/replies.ts';
import { routeSubcommands } from '../utils/subcommands.ts';
import { HOUR, MINUTE, SECOND, relativeTime, repeatEvery, timestamp } from '../utils/time.ts';

const MODAL_SCOPE = 'ann';
const NO_ROLE = '0';
const CHECK_INTERVAL = 30 * SECOND;
const PREVIEW_LENGTH = 120;
const SUMMARY_LENGTH = 500;

function announcementPayload(announcement: Pick<Announcement, 'title' | 'body' | 'pingRole'>) {
  const { title, body, pingRole } = announcement;
  const text = [pingRole ? `<@&${pingRole}>` : '', title ? `## ${title}` : '', body].filter(Boolean).join('\n\n');
  return { ...card(text.slice(0, TEXT_DISPLAY_LIMIT)), allowedMentions: { roles: pingRole ? [pingRole] : [] } };
}

function announcementModal(customId: string): ModalBuilder {
  const row = (id: string, label: string, style: TextInputStyle, max: number, required: boolean) =>
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required));
  return new ModalBuilder().setCustomId(customId).setTitle('New Announcement').addComponents(
    row('title', 'Title (optional)', TextInputStyle.Short, 100, false),
    row('body', 'Message', TextInputStyle.Paragraph, 3500, true));
}

async function createAnnouncement(i: ModalSubmitInteraction<'cached'>, [channelId = '', startMinutes = '0', repeatHours = '0', pingRole = NO_ROLE]: string[]) {
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return replyEphemeral(i, 'Server managers only.');
  const channel = await i.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) return replyEphemeral(i, 'I cannot post in that channel.');
  if (await countAnnouncements(i.guildId) >= MAX_ANNOUNCEMENTS)
    return replyEphemeral(i, `You can have up to ${MAX_ANNOUNCEMENTS} announcements. Delete one first.`);

  const title = i.fields.getTextInputValue('title').trim();
  const body = i.fields.getTextInputValue('body').trim();
  if (!body) return replyEphemeral(i, 'The message cannot be blank.');

  const nextAt = Date.now() + Number(startMinutes) * MINUTE;
  const repeatMs = Number(repeatHours) * HOUR;
  const ping = pingRole === NO_ROLE ? null : pingRole;
  const id = await addAnnouncement({ guildId: i.guildId, channelId, title, body, nextAt, repeatMs, pingRole: ping });
  return respond(i, 'Announcement Scheduled', {
    ID: `#${id}`,
    Channel: channel,
    'First Post': `${timestamp(nextAt, 'f')} (${relativeTime(nextAt)})`,
    Repeats: repeatMs ? `Every ${repeatHours} hour(s)` : 'Once',
    Ping: ping ? `<@&${ping}>` : 'None',
    'Scheduled By': i.user,
  }, body.slice(0, SUMMARY_LENGTH));
}

export const announcementModalHandler: ComponentHandler = {
  scope: MODAL_SCOPE,
  modal: (interaction, [, ...settings]) => createAnnouncement(interaction, settings),
};

function followingPostAt({ nextAt, repeatMs }: Announcement): number | null {
  if (repeatMs <= 0) return null;
  const missed = Math.floor((Date.now() - nextAt) / repeatMs) + 1;
  return nextAt + missed * repeatMs;
}

export function startAnnouncementTimer(client: Client<true>): void {
  repeatEvery(CHECK_INTERVAL, async () => {
    for (const announcement of await dueAnnouncements()) {
      // Reschedule first so a slow send can never post twice. Missed repeats are skipped, not replayed.
      if (!await advanceAnnouncement(announcement, followingPostAt(announcement))) continue;
      const channel = await client.channels.fetch(announcement.channelId).catch(() => null);
      if (channel?.isSendable()) await channel.send(announcementPayload(announcement)).catch(console.error);
    }
  });
}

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
  run: routeSubcommands({
    async create(interaction) {
      const { options } = interaction;
      const settings = [
        options.getChannel('channel', true).id,
        options.getInteger('in_minutes', true),
        options.getInteger('repeat_hours') ?? 0,
        options.getRole('ping')?.id ?? NO_ROLE,
      ];
      return interaction.showModal(announcementModal([MODAL_SCOPE, 'new', ...settings].join(':')));
    },
    async list(interaction) {
      const announcements = await listAnnouncements(interaction.guildId);
      const lines = announcements.map(({ id, channelId, nextAt, repeatMs, title, body }) => {
        const repeats = repeatMs ? `every ${repeatMs / HOUR}h` : 'once';
        return `- **#${id}** <#${channelId}> • next ${relativeTime(nextAt)} • ${repeats}\n  ${(title || body).slice(0, PREVIEW_LENGTH)}`;
      });
      return respond(interaction, `Announcements (${announcements.length})`, {}, lines.join('\n') || 'No scheduled announcements.');
    },
    async delete(interaction) {
      const id = interaction.options.getInteger('id', true);
      if (!await deleteAnnouncement(interaction.guildId, id)) return replyEphemeral(interaction, 'No announcement with that ID.');
      return respond(interaction, 'Announcement Deleted', { ID: `#${id}`, 'Deleted By': interaction.user });
    },
  }),
};

export const announcementCommands = [announce];
