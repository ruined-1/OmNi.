import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, MessageFlags, ModalBuilder,
  SlashCommandBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle,
  type ButtonInteraction, type Client, type ModalSubmitInteraction,
} from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import {
  addApplication, addSession, claimDueSession, findApplication, findSession, hasPendingApplication,
  recordAttendance, resolveApplication, toggleSignup, type Application, type Session,
} from '../database/programs.ts';
import { addTester, findTester } from '../database/testers.ts';
import type { ComponentHandler, SlashCommand } from '../types.ts';
import { denyAccess, hasAccess } from '../utils/access.ts';
import { ignore } from '../utils/helpers.ts';
import { MESSAGE_LIMIT, NO_MENTIONS, TEXT_DISPLAY_LIMIT, card, replyEphemeral } from '../utils/replies.ts';
import { MINUTE, SECOND, relativeTime, repeatEvery, timestamp } from '../utils/time.ts';

const APPLICATION_SCOPE = 'app';
const SESSION_SCOPE = 'session';
const SESSION_CHECK_INTERVAL = 30 * SECOND;

const PANEL_TEXT = [
  '## Tester Applications',
  'Want to help test our games? Press **Apply** and tell us about your experience.',
  '',
  '-# Staff review every application.',
].join('\n');

const button = (id: string, label: string, style: ButtonStyle) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

function withButtons(text: string, ...buttons: ButtonBuilder[]) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text.slice(0, TEXT_DISPLAY_LIMIT)))
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons));
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: NO_MENTIONS } as const;
}

const mentions = (userIds: string[]) => userIds.map(userId => `<@${userId}>`).join(' ');

function applicationModal(): ModalBuilder {
  const field = (id: string, label: string, style: TextInputStyle, max: number) =>
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(true));
  return new ModalBuilder().setCustomId(`${APPLICATION_SCOPE}:submit`).setTitle('Tester Application').addComponents(
    field('game', 'Which game(s) do you want to test?', TextInputStyle.Short, 100),
    field('experience', 'Your testing experience', TextInputStyle.Paragraph, 1000));
}

function reviewPayload(app: Application, result?: string) {
  const text = [
    `## Tester Application #${app.id}`, '',
    `* **Applicant:** <@${app.userId}>`, `* **Game(s):** ${app.game}`, `* **Experience:** ${app.experience}`,
    ...(result ? ['', result] : []),
  ].join('\n');
  if (result) return card(text.slice(0, TEXT_DISPLAY_LIMIT));
  return withButtons(text,
    button(`${APPLICATION_SCOPE}:approve:${app.id}`, 'Approve', ButtonStyle.Success),
    button(`${APPLICATION_SCOPE}:deny:${app.id}`, 'Deny', ButtonStyle.Danger));
}

async function submitApplication(i: ModalSubmitInteraction<'cached'>) {
  if (await findTester(i.guildId, i.user.id)) return replyEphemeral(i, 'You are already a tester.');
  if (await hasPendingApplication(i.guildId, i.user.id)) return replyEphemeral(i, 'You already have a pending application.');
  const { logChannel } = await getGuildConfig(i.guildId);
  const channel = logChannel ? await i.guild.channels.fetch(logChannel).catch(() => null) : null;
  if (!channel?.isSendable()) return replyEphemeral(i, 'Applications are not set up. Ask staff to set a log channel with /setup.');

  const game = i.fields.getTextInputValue('game').trim();
  const experience = i.fields.getTextInputValue('experience').trim();
  const id = await addApplication(i.guildId, i.user.id, game, experience);
  await channel.send(reviewPayload({ id, userId: i.user.id, game, experience }));
  return replyEphemeral(i, 'Application sent. Staff will review it.');
}

async function reviewApplication(i: ButtonInteraction<'cached'>, id: number, approve: boolean) {
  if (!await hasAccess(i, 'manager')) return denyAccess(i, 'manager');
  const app = await findApplication(i.guildId, id);
  if (!app || !await resolveApplication(i.guildId, id, approve ? 'approved' : 'denied'))
    return replyEphemeral(i, 'That application was already handled.');
  if (approve && !await findTester(i.guildId, app.userId)) await addTester(i.guildId, app.userId);

  await i.update(reviewPayload(app, `**${approve ? 'Approved' : 'Denied'} by ${i.user}**`));

  const { testerRole } = await getGuildConfig(i.guildId);
  if (approve && testerRole) await i.guild.members.fetch(app.userId).then(member => member.roles.add(testerRole)).catch(ignore);
  const verdict = approve ? 'accepted. Welcome to the testing team!' : 'not accepted this time.';
  const notice = card(`Your tester application in ${i.guild.name} was ${verdict}`);
  await i.client.users.fetch(app.userId).then(user => user.send(notice)).catch(ignore);
}

export const applicationHandler: ComponentHandler = {
  scope: APPLICATION_SCOPE,
  button: (interaction, [action, id]) => action === 'apply'
    ? interaction.showModal(applicationModal())
    : reviewApplication(interaction, Number(id), action === 'approve'),
  modal: (interaction, [action]) => (action === 'submit' ? submitApplication(interaction) : Promise.resolve()),
};

function sessionPayload(session: Session) {
  const text = [
    `## Playtest Session • ${session.game}`, '',
    `* **Starts:** ${timestamp(session.startsAt, 'f')} (${relativeTime(session.startsAt)})`,
    `* **Host:** <@${session.hostId}>`,
    `* **Signed up (${session.signups.length}):** ${mentions(session.signups) || 'nobody yet'}`,
  ].join('\n');
  return withButtons(text, button(`${SESSION_SCOPE}:toggle:${session.id}`, 'Join / Leave', ButtonStyle.Primary));
}

async function toggleSession(i: ButtonInteraction<'cached'>, id: number) {
  const session = await findSession(i.guildId, id);
  if (!session) return replyEphemeral(i, 'Session not found.');
  if (session.started || session.startsAt <= Date.now()) return replyEphemeral(i, 'This session has already started.');
  if (!await findTester(i.guildId, i.user.id)) return replyEphemeral(i, 'Only registered testers can join.');
  const updated = await toggleSignup(i.guildId, id, i.user.id);
  return i.update(sessionPayload(updated ?? session));
}

export const sessionHandler: ComponentHandler = {
  scope: SESSION_SCOPE,
  button: (interaction, [, id]) => toggleSession(interaction, Number(id)),
};

export function startSessionTimer(client: Client<true>): void {
  repeatEvery(SESSION_CHECK_INTERVAL, async () => {
    for (let session = await claimDueSession(); session; session = await claimDueSession()) {
      const { signups } = session;
      await recordAttendance(session.guildId, signups);
      const channel = await client.channels.fetch(session.channelId).catch(() => null);
      if (!channel?.isSendable()) continue;
      const content = `**${session.game}** is starting now!\n${mentions(signups)}`.slice(0, MESSAGE_LIMIT);
      await channel.send({ content, allowedMentions: { users: signups } });
    }
  });
}

const panel: SlashCommand = {
  data: new SlashCommandBuilder().setName('tester-panel').setDescription('Post the tester application panel')
    .addChannelOption(option => option.setName('channel').setDescription('Where to post (default: here)')
      .addChannelTypes(ChannelType.GuildText)),
  category: 'Tester Management',
  access: 'manager',
  async run(interaction) {
    const target = interaction.options.getChannel('channel') ?? interaction.channel;
    if (!target?.isSendable()) return replyEphemeral(interaction, 'I cannot post there.');
    await target.send(withButtons(PANEL_TEXT, button(`${APPLICATION_SCOPE}:apply`, 'Apply', ButtonStyle.Primary)));
    return replyEphemeral(interaction, 'Panel posted.');
  },
};

const sessionCreate: SlashCommand = {
  data: new SlashCommandBuilder().setName('session-create').setDescription('Schedule a playtest session')
    .addStringOption(option => option.setName('game').setDescription('Game').setRequired(true).setMaxLength(100))
    .addIntegerOption(option => option.setName('minutes').setDescription('Starts in how many minutes')
      .setRequired(true).setMinValue(1).setMaxValue(10_080)),
  category: 'Tester Management',
  access: 'manager',
  async run(interaction) {
    const { channel, options } = interaction;
    if (!channel?.isSendable()) return replyEphemeral(interaction, 'Use this in a text channel.');
    const startsAt = Date.now() + options.getInteger('minutes', true) * MINUTE;
    const session = await addSession(interaction.guildId, channel.id, options.getString('game', true), startsAt, interaction.user.id);
    await channel.send(sessionPayload(session));
    return replyEphemeral(interaction, 'Session posted.');
  },
};

export const testerProgramCommands = [panel, sessionCreate];
