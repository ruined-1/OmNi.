import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, MessageFlags, ModalBuilder,
  SlashCommandBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle,
  type ButtonInteraction, type Client, type Interaction, type ModalSubmitInteraction,
} from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import {
  addApplication, addSession, dueSessions, findApplication, findSession, hasPendingApplication, markStarted,
  recordAttendance, resolveApplication, sessionSignups, toggleSignup, type Application, type Session,
} from '../database/programs.ts';
import { addTester, findTester } from '../database/testers.ts';
import type { SlashCommand } from '../types.ts';
import { denyAccess, hasAccess } from '../utils/access.ts';
import { ignore } from '../utils/helpers.ts';
import { NO_MENTIONS, TEXT_DISPLAY_LIMIT, card, replyEphemeral } from '../utils/replies.ts';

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

function applicationModal(): ModalBuilder {
  const field = (id: string, label: string, style: TextInputStyle, max: number) =>
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(true));
  return new ModalBuilder().setCustomId('app:submit').setTitle('Tester Application').addComponents(
    field('game', 'Which game(s) do you want to test?', TextInputStyle.Short, 100),
    field('experience', 'Your testing experience', TextInputStyle.Paragraph, 1000));
}

function reviewPayload(app: Application, result?: string) {
  const text = [
    `## Tester Application #${app.id}`, '',
    `* **Applicant:** <@${app.user}>`, `* **Game(s):** ${app.game}`, `* **Experience:** ${app.experience}`,
    ...(result ? ['', result] : []),
  ].join('\n');
  return result ? card(text.slice(0, TEXT_DISPLAY_LIMIT))
    : withButtons(text, button(`app:approve:${app.id}`, 'Approve', ButtonStyle.Success),
      button(`app:deny:${app.id}`, 'Deny', ButtonStyle.Danger));
}

async function submitApplication(i: ModalSubmitInteraction<'cached'>) {
  if (findTester(i.guildId, i.user.id)) return replyEphemeral(i, 'You are already a tester.');
  if (hasPendingApplication(i.guildId, i.user.id)) return replyEphemeral(i, 'You already have a pending application.');
  const channelId = getGuildConfig(i.guildId).log_channel;
  const channel = channelId ? await i.guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel?.isSendable()) return replyEphemeral(i, 'Applications are not set up. Ask staff to set a log channel with /setup.');

  const game = i.fields.getTextInputValue('game').trim();
  const experience = i.fields.getTextInputValue('experience').trim();
  const id = addApplication(i.guildId, i.user.id, game, experience);
  await channel.send(reviewPayload({ id, user: i.user.id, game, experience }));
  return replyEphemeral(i, 'Application sent. Staff will review it.');
}

async function reviewApplication(i: ButtonInteraction<'cached'>, id: number, approve: boolean) {
  if (!hasAccess(i, 'manager')) return denyAccess(i, 'manager');
  const app = findApplication(i.guildId, id);
  if (!app || !resolveApplication(i.guildId, id, approve ? 'approved' : 'denied'))
    return replyEphemeral(i, 'That application was already handled.');
  if (approve && !findTester(i.guildId, app.user)) addTester(i.guildId, app.user);

  await i.update(reviewPayload(app, `**${approve ? 'Approved' : 'Denied'} by ${i.user}**`));

  const roleId = getGuildConfig(i.guildId).tester_role;
  if (approve && roleId) await i.guild.members.fetch(app.user).then(member => member.roles.add(roleId)).catch(ignore);
  const verdict = approve ? 'accepted. Welcome to the testing team!' : 'not accepted this time.';
  await i.client.users.fetch(app.user).then(user => user.send(card(`Your tester application in ${i.guild.name} was ${verdict}`))).catch(ignore);
}

function sessionPayload(session: Session) {
  const users = sessionSignups(session.id);
  const text = [
    `## Playtest Session • ${session.game}`, '',
    `* **Starts:** <t:${Math.floor(session.starts / 1000)}:f> (<t:${Math.floor(session.starts / 1000)}:R>)`,
    `* **Host:** <@${session.host}>`,
    `* **Signed up (${users.length}):** ${users.map(user => `<@${user}>`).join(' ') || 'nobody yet'}`,
  ].join('\n');
  return withButtons(text, button(`session:toggle:${session.id}`, 'Join / Leave', ButtonStyle.Primary));
}

async function toggleSession(i: ButtonInteraction<'cached'>, id: number) {
  const session = findSession(i.guildId, id);
  if (!session) return replyEphemeral(i, 'Session not found.');
  if (session.notified || session.starts <= Date.now()) return replyEphemeral(i, 'This session has already started.');
  if (!findTester(i.guildId, i.user.id)) return replyEphemeral(i, 'Only registered testers can join.');
  toggleSignup(id, i.user.id);
  return i.update(sessionPayload(session));
}

export async function handleProgramInteraction(i: Interaction): Promise<boolean> {
  if (!i.inCachedGuild() || !(i.isButton() || i.isModalSubmit())) return false;
  const [scope, action, rawId] = i.customId.split(':');
  if (scope !== 'app' && scope !== 'session') return false;
  const id = Number(rawId);
  try {
    if (i.isButton()) {
      if (scope === 'app' && action === 'apply') await i.showModal(applicationModal());
      else if (scope === 'app') await reviewApplication(i, id, action === 'approve');
      else await toggleSession(i, id);
    } else if (action === 'submit') await submitApplication(i);
  } catch (err) {
    console.error(err);
    if (!i.replied && !i.deferred) await replyEphemeral(i, 'Something went wrong. Check the console.').catch(ignore);
  }
  return true;
}

export function startSessionTimer(client: Client<true>): void {
  setInterval(async () => {
    try {
      for (const session of dueSessions()) {
        markStarted(session.id);
        const users = sessionSignups(session.id);
        recordAttendance(session.guild, users);
        const channel = await client.channels.fetch(session.channel).catch(() => null);
        if (!channel?.isSendable()) continue;
        const pings = users.map(user => `<@${user}>`).join(' ');
        await channel.send({ content: `**${session.game}** is starting now!\n${pings}`.slice(0, 2000), allowedMentions: { users } });
      }
    } catch (err) {
      console.error(err);
    }
  }, 30_000).unref();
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
    await target.send(withButtons(PANEL_TEXT, button('app:apply', 'Apply', ButtonStyle.Primary)));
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
    const { channel } = interaction;
    if (!channel?.isSendable()) return replyEphemeral(interaction, 'Use this in a text channel.');
    const starts = Date.now() + interaction.options.getInteger('minutes', true) * 60_000;
    const id = addSession(interaction.guildId, channel.id, interaction.options.getString('game', true), starts, interaction.user.id);
    await channel.send(sessionPayload(findSession(interaction.guildId, id)!));
    return replyEphemeral(interaction, 'Session posted.');
  },
};

export const testerProgramCommands = [panel, sessionCreate];