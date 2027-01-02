import { MessageFlags, SlashCommandBuilder, type SlashCommandStringOption } from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import { activeInfractions, addRecord, countActiveInfractions, pardonInfraction } from '../database/records.ts';
import { addTester, findTester, listTesters, removeTester } from '../database/testers.ts';
import type { CommandContext, TesterCommand } from '../types.ts';
import { discordTimestamp, ignore } from '../utils/helpers.ts';
import { logToModChannel } from '../utils/modLog.ts';
import { MESSAGE_LIMIT, NO_MENTIONS, card, replyEphemeral, respond } from '../utils/replies.ts';
import { sessionsAttended } from '../database/programs.ts';

export const STRIKE_LIMIT = 3;
export const MAX_REASON_LENGTH = 500;
const INFRACTIONS_SHOWN = 10;
const INFRACTION_PREVIEW_LENGTH = 120;
const NOT_A_TESTER = 'That user is not a registered tester.';
const ROLE_UPDATE_FAILED = ' (I could not update the tester role; check my role position.)';

function testerCommandData(name: string, description: string, withUser = true): SlashCommandBuilder {
  const builder = new SlashCommandBuilder().setName(`tester-${name}`).setDescription(description);
  if (withUser) builder.addUserOption(option => option.setName('user').setDescription('Tester').setRequired(true));
  return builder;
}

const reasonOption = (option: SlashCommandStringOption) =>
  option.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(MAX_REASON_LENGTH);

async function setTesterRole(ctx: CommandContext, userId: string, assign: boolean): Promise<string> {
  const roleId = (await getGuildConfig(ctx.guildId)).testerRole;
  if (!roleId) return '';
  try {
    const member = await ctx.guild.members.fetch(userId);
    await (assign ? member.roles.add(roleId) : member.roles.remove(roleId));
    return '';
  } catch {
    return ROLE_UPDATE_FAILED;
  }
}

export const testerRegister = {
  data: testerCommandData('register', 'Register a tester'),
  category: 'Tester Management',
  textCommand: '.tester register',
  access: 'manager',
  async run(ctx) {
    const user = ctx.options.getUser('user', true);
    if (await findTester(ctx.guildId, user.id)) return replyEphemeral(ctx, 'Already registered.');

    await addTester(ctx.guildId, user.id);
    const roleNote = await setTesterRole(ctx, user.id, true);
    await logToModChannel(ctx.guild, 'Tester registered', { Tester: user, By: ctx.user });
    return respond(ctx, 'Tester Registered', { Tester: user, 'Registered By': ctx.user, Warning: roleNote.trim() || undefined });
  },
} satisfies TesterCommand;

export const testerRemove = {
  data: testerCommandData('remove', 'Remove a tester (history is kept)'),
  category: 'Tester Management',
  textCommand: '.tester remove',
  access: 'manager',
  async run(ctx) {
    const user = ctx.options.getUser('user', true);
    if (!await removeTester(ctx.guildId, user.id)) return replyEphemeral(ctx, 'Not registered.');

    const roleNote = await setTesterRole(ctx, user.id, false);
    await logToModChannel(ctx.guild, 'Tester removed', { Tester: user, By: ctx.user });
    return respond(ctx, 'Tester Removed', { Tester: user, 'Removed By': ctx.user, Warning: roleNote.trim() || undefined });
  },
} satisfies TesterCommand;

export const testerPardon = {
  data: testerCommandData('pardon', 'Void a tester infraction', false)
    .addIntegerOption(option => option.setName('id').setDescription('Infraction ID').setRequired(true)),
  category: 'Tester Management',
  textCommand: '.tester pardon',
  access: 'manager',
  async run(ctx) {
    const id = ctx.options.getInteger('id', true);
    if (!await pardonInfraction(ctx.guildId, id)) return replyEphemeral(ctx, 'No active infraction with that ID.');

    await logToModChannel(ctx.guild, `Infraction #${id} pardoned`, { By: ctx.user });
    return respond(ctx, 'Infraction Pardoned', { 'Infraction ID': `#${id}`, 'Pardoned By': ctx.user });
  },
} satisfies TesterCommand;

export const testerInfo = {
  data: testerCommandData('info', 'View a tester and their infraction IDs'),
  category: 'Tester Management',
  textCommand: '.tester info',
  access: 'manager',
  async run(ctx) {
    const user = ctx.options.getUser('user', true);
    const tester = await findTester(ctx.guildId, user.id);
    if (!tester) return replyEphemeral(ctx, 'Not registered.');

    const infractions = await activeInfractions(ctx.guildId, user.id);
    const joined = tester.joinedAt ? discordTimestamp(tester.joinedAt.getTime(), 'D') : 'unknown';
    return respond(ctx, 'Tester Info', {
      Tester: user,
      Joined: joined,
      'Active Infractions': `${infractions.length}/${STRIKE_LIMIT}`,
      'Playtests Attended': await sessionsAttended(ctx.guildId, user.id),
    }, infractions.slice(0, INFRACTIONS_SHOWN)
      .map(record => `- **#${record.id}** ${record.reason.slice(0, INFRACTION_PREVIEW_LENGTH)}`)
      .join('\n') || 'No active infractions.');
  },
} satisfies TesterCommand;

export const testerList = {
  data: testerCommandData('list', 'List testers', false),
  category: 'Tester Management',
  textCommand: '.tester list',
  access: 'manager',
  async run(ctx) {
    const testers = await listTesters(ctx.guildId);
    const mentions = testers.map(tester => `<@${tester.userId}>`).join('\n');
    return respond(ctx, `Testers (${testers.length})`, {}, mentions || 'No testers yet.');
  },
} satisfies TesterCommand;

export const testerInfract = {
  data: new SlashCommandBuilder()
    .setName('tester').setDescription('Tester actions')
    .addSubcommand(sub => sub.setName('infract').setDescription('Give a tester a strike')
      .addUserOption(option => option.setName('user').setDescription('Tester').setRequired(true))
      .addStringOption(reasonOption)),
  category: 'Tester Management',
  textCommand: '.tester infract',
  access: 'manager',
  async run(ctx) {
    const user = ctx.options.getUser('user', true);
    if (!await findTester(ctx.guildId, user.id)) return replyEphemeral(ctx, NOT_A_TESTER);

    const reason = ctx.options.getString('reason', true);
    await addRecord(ctx.guildId, user.id, 'infraction', reason, ctx.user.id);
    const strikes = await countActiveInfractions(ctx.guildId, user.id);

    const details = [
      `## Tester Infracted • ${user}`,
      '',
      `* **Date of Infraction:** ${discordTimestamp(Date.now(), 'f')}`,
      '* **Strike Added:** +1',
      `* **Reason of Infraction**: ${reason}`,
      `* **Strikes Total:** ${strikes}/${STRIKE_LIMIT}`,
    ];
    const thresholdHeader = strikes >= STRIKE_LIMIT ? ['# __THRESHOLD REACHED__'] : [];
    await ctx.reply(card([...thresholdHeader, ...details, `* **Infracted By:** ${ctx.user}`].join('\n')));

    try {
      await user.send(card(details.join('\n')));
    } catch {
      await ctx.followUp({ content: `Could not DM ${user}.`, flags: MessageFlags.Ephemeral, allowedMentions: NO_MENTIONS });
    }
    await logToModChannel(ctx.guild, 'Tester infraction', { Tester: user, Reason: reason, Active: strikes, By: ctx.user });
  },
} satisfies TesterCommand;

export const testerInfractLegacy = {
  data: testerCommandData('infract', 'Infract a Tester').addStringOption(reasonOption),
  category: 'Tester Management',
  access: 'manager',
  async run(ctx) {
    const user = ctx.options.getUser('user', true);
    if (!await findTester(ctx.guildId, user.id)) return replyEphemeral(ctx, NOT_A_TESTER);

    const reason = ctx.options.getString('reason', true);
    const id = await addRecord(ctx.guildId, user.id, 'infraction', reason, ctx.user.id);
    const strikes = await countActiveInfractions(ctx.guildId, user.id);
    await logToModChannel(ctx.guild, `Tester infraction #${id}`, { Tester: user, Reason: reason, Active: strikes, By: ctx.user });
    await user.send(`You received a tester infraction in ${ctx.guild.name}: ${reason}`).catch(ignore);

    const limitNote = strikes >= STRIKE_LIMIT ? ' Limit reached: review this tester.' : '';
    return replyEphemeral(ctx, `Infraction #${id} added (${strikes}/${STRIKE_LIMIT}).${limitNote}`);
  },
} satisfies TesterCommand;

export const testerCommands = [testerRegister, testerPardon, testerInfo, testerList, testerRemove, testerInfract];
