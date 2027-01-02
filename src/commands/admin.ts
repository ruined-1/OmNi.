import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder, SlashCommandBuilder, TextInputBuilder,
  TextInputStyle, UserSelectMenuBuilder,
  type RepliableInteraction, type SlashCommandIntegerOption, type SlashCommandUserOption,
} from 'discord.js';
import { clearRig, getRig, listRigs, logAdmin, recentAdminLogs, setRig, type RigMode } from '../database/admin.ts';
import { adjustBalance, clearCooldowns, economyStats, getAccount, setBalance } from '../database/economy.ts';
import type { ComponentHandler, SlashCommand, SlashInteraction } from '../types.ts';
import { money } from '../utils/economy.ts';
import { isOwner } from '../utils/owners.ts';
import { NO_MENTIONS, replyEphemeral } from '../utils/replies.ts';
import { COLORS, richCard, richContainer } from '../utils/style.ts';
import { routeSubcommands } from '../utils/subcommands.ts';
import { relativeTime } from '../utils/time.ts';

const PANEL_SCOPE = 'adm';
const MAX_AMOUNT = 1_000_000_000_000;
const DEFAULT_ROUNDS = 10;
const MAX_ROUNDS = 100;
const PRIVATE = MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral;
const OWNERS_ONLY = 'Owners only.';
const NO_BOT_ACCOUNTS = 'Bots do not have accounts.';

type MoneyAction = 'give' | 'take' | 'set';
type RigAction = 'rigwin' | 'riglose';

const MONEY_TITLES: Record<MoneyAction, string> = { give: 'Give coins', take: 'Take coins', set: 'Set balance' };
const isMoneyAction = (action: string): action is MoneyAction => Object.hasOwn(MONEY_TITLES, action);
const isRigAction = (action: string): action is RigAction => action === 'rigwin' || action === 'riglose';
const rigModeOf = (action: RigAction): RigMode => (action === 'rigwin' ? 'win' : 'lose');
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const selectedTargets = new Map<string, string>();
const selectionKey = (guildId: string, adminId: string) => `${guildId}:${adminId}`;

async function changeMoney(guildId: string, adminId: string, action: MoneyAction, targetId: string, amount: number): Promise<string> {
  const before = (await getAccount(guildId, targetId)).balance;
  const after = action === 'set'
    ? await setBalance(guildId, targetId, amount)
    : await adjustBalance(guildId, targetId, action === 'give' ? amount : -amount);
  await logAdmin(guildId, adminId, action, targetId, `${before} -> ${after}`);
  return `<@${targetId}>: ${money(before)} ➜ ${money(after)}`;
}

async function rig(guildId: string, adminId: string, targetId: string, mode: RigMode, rounds: number): Promise<string> {
  await setRig(guildId, targetId, mode, rounds);
  await logAdmin(guildId, adminId, 'rig', targetId, `${mode} x${rounds}`);
  return `<@${targetId}> will **${mode}** their next ${plural(rounds, 'gambling round')}.`;
}

async function unrig(guildId: string, adminId: string, targetId: string): Promise<string> {
  const hadRig = await clearRig(guildId, targetId);
  if (!hadRig) return `<@${targetId}> had no rig.`;
  await logAdmin(guildId, adminId, 'unrig', targetId, null);
  return `Cleared the rig on <@${targetId}>.`;
}

async function resetCooldowns(guildId: string, adminId: string, targetId: string): Promise<string> {
  await clearCooldowns(guildId, targetId);
  await logAdmin(guildId, adminId, 'cooldowns', targetId, null);
  return `Reset daily, work and rob cooldowns for <@${targetId}>.`;
}

function parseAmount(text: string, min: number): number | null {
  const value = Number(text.trim().replaceAll(',', ''));
  return Number.isSafeInteger(value) && value >= min && value <= MAX_AMOUNT ? value : null;
}

async function targetSummary(guildId: string, targetId: string | undefined): Promise<string> {
  if (!targetId) return 'Pick a member below to get started.';
  const [{ balance }, targetRig] = await Promise.all([getAccount(guildId, targetId), getRig(guildId, targetId)]);
  return [
    `🎯 **Target** › <@${targetId}>`,
    `💰 **Balance** › ${money(balance)}`,
    `🎭 **Rig** › ${targetRig ? `${targetRig.mode} (${targetRig.rounds} left)` : 'none'}`,
  ].join('\n');
}

async function panelView(guildId: string, adminId: string, notice?: string) {
  const targetId = selectedTargets.get(selectionKey(guildId, adminId));
  const [{ accounts, total }, rigs, summary] = await Promise.all([
    economyStats(guildId), listRigs(guildId), targetSummary(guildId, targetId),
  ]);

  const container = richContainer({
    icon: '🛠️', title: 'Admin Panel', headline: 'Owner controls', color: COLORS.purple,
    body: [summary, ...(notice ? ['', `📝 ${notice}`] : [])].join('\n'),
    stats: [['👥', 'Accounts', accounts], ['💰', 'In Circulation', money(total)], ['🎭', 'Active Rigs', rigs.length]],
  });

  const menu = new UserSelectMenuBuilder().setCustomId(`${PANEL_SCOPE}:target`).setPlaceholder('Select a member…')
    .setMinValues(1).setMaxValues(1);
  if (targetId) menu.setDefaultUsers(targetId);
  const button = (id: string, label: string, style: ButtonStyle, needsTarget = true) =>
    new ButtonBuilder().setCustomId(`${PANEL_SCOPE}:${id}`).setLabel(label).setStyle(style).setDisabled(needsTarget && !targetId);

  container
    .addActionRowComponents(new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu))
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('give', 'Give', ButtonStyle.Success), button('take', 'Take', ButtonStyle.Danger),
      button('set', 'Set', ButtonStyle.Primary)))
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('rigwin', 'Rig: Win', ButtonStyle.Success), button('riglose', 'Rig: Lose', ButtonStyle.Danger),
      button('unrig', 'Clear Rig', ButtonStyle.Secondary), button('cooldowns', 'Reset Cooldowns', ButtonStyle.Secondary),
      button('refresh', 'Refresh', ButtonStyle.Secondary, false)));
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: NO_MENTIONS };
}

function inputModal(action: string, targetId: string, title: string, label: string, placeholder: string, required: boolean) {
  const input = new TextInputBuilder().setCustomId('value').setLabel(label)
    .setStyle(TextInputStyle.Short).setMaxLength(15).setRequired(required).setPlaceholder(placeholder);
  return new ModalBuilder().setCustomId(`${PANEL_SCOPE}:m:${action}:${targetId}`).setTitle(title)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

function ownerOnly<Interaction extends RepliableInteraction>(
  handle: (interaction: Interaction, args: string[]) => Promise<unknown>,
) {
  return (interaction: Interaction, args: string[]) =>
    isOwner(interaction.user.id) ? handle(interaction, args) : replyEphemeral(interaction, OWNERS_ONLY);
}

async function applyModalInput(guildId: string, adminId: string, action: string, targetId: string, input: string): Promise<string> {
  if (isRigAction(action)) {
    const rounds = input.trim() ? parseAmount(input, 1) : DEFAULT_ROUNDS;
    if (rounds === null || rounds > MAX_ROUNDS) return `Rounds must be 1-${MAX_ROUNDS}.`;
    return rig(guildId, adminId, targetId, rigModeOf(action), rounds);
  }
  const amount = parseAmount(input, action === 'set' ? 0 : 1);
  if (amount === null || !isMoneyAction(action)) return 'Enter a whole number.';
  return changeMoney(guildId, adminId, action, targetId, amount);
}

export const adminPanelHandler: ComponentHandler = {
  scope: PANEL_SCOPE,
  userSelect: ownerOnly(async interaction => {
    const user = interaction.users.first();
    if (user && !user.bot) selectedTargets.set(selectionKey(interaction.guildId, interaction.user.id), user.id);
    return interaction.update(await panelView(interaction.guildId, interaction.user.id, user?.bot ? NO_BOT_ACCOUNTS : undefined));
  }),
  modal: ownerOnly(async (interaction, [, action = '', targetId = '']) => {
    const { guildId, user } = interaction;
    const notice = await applyModalInput(guildId, user.id, action, targetId, interaction.fields.getTextInputValue('value'));
    const view = await panelView(guildId, user.id, notice);
    return interaction.isFromMessage() ? interaction.update(view) : interaction.reply({ ...view, flags: PRIVATE });
  }),
  button: ownerOnly(async (interaction, [action = '']) => {
    const { guildId, user } = interaction;
    const targetId = selectedTargets.get(selectionKey(guildId, user.id));
    if (action === 'refresh' || !targetId)
      return interaction.update(await panelView(guildId, user.id, targetId || action === 'refresh' ? undefined : 'Pick a member first.'));
    if (isMoneyAction(action))
      return interaction.showModal(inputModal(action, targetId, MONEY_TITLES[action], 'Amount', 'e.g. 5000', true));
    if (isRigAction(action)) {
      return interaction.showModal(inputModal(action, targetId, `Rig: ${action === 'rigwin' ? 'Win' : 'Lose'}`,
        `Rounds (1-${MAX_ROUNDS}, default ${DEFAULT_ROUNDS})`, String(DEFAULT_ROUNDS), false));
    }
    const notice = action === 'unrig' ? await unrig(guildId, user.id, targetId) : await resetCooldowns(guildId, user.id, targetId);
    return interaction.update(await panelView(guildId, user.id, notice));
  }),
};

const done = (interaction: RepliableInteraction, title: string, body: string) =>
  interaction.reply({ ...richCard({ icon: '🛠️', title, body, color: COLORS.purple }), flags: PRIVATE });

const targetOf = (interaction: SlashInteraction) => interaction.options.getUser('user', true);

const moneyCommand = (action: MoneyAction) => async (interaction: SlashInteraction) => {
  const target = targetOf(interaction);
  if (target.bot) return replyEphemeral(interaction, NO_BOT_ACCOUNTS);
  const amount = interaction.options.getInteger('amount', true);
  return done(interaction, MONEY_TITLES[action], await changeMoney(interaction.guildId, interaction.user.id, action, target.id, amount));
};

const userOption = (option: SlashCommandUserOption) => option.setName('user').setDescription('Target member').setRequired(true);
const amountOption = (option: SlashCommandIntegerOption) =>
  option.setName('amount').setDescription('Amount').setRequired(true).setMinValue(0).setMaxValue(MAX_AMOUNT);

const runSubcommand = routeSubcommands({
  panel: async interaction => interaction.reply({ ...await panelView(interaction.guildId, interaction.user.id), flags: PRIVATE }),
  give: moneyCommand('give'),
  take: moneyCommand('take'),
  set: moneyCommand('set'),
  async rig(interaction) {
    const target = targetOf(interaction);
    if (target.bot) return replyEphemeral(interaction, NO_BOT_ACCOUNTS);
    const mode = interaction.options.getString('mode', true) as RigMode;
    const rounds = interaction.options.getInteger('rounds') ?? DEFAULT_ROUNDS;
    return done(interaction, 'Rig Set', await rig(interaction.guildId, interaction.user.id, target.id, mode, rounds));
  },
  unrig: async interaction =>
    done(interaction, 'Rig Cleared', await unrig(interaction.guildId, interaction.user.id, targetOf(interaction).id)),
  cooldowns: async interaction =>
    done(interaction, 'Cooldowns Reset', await resetCooldowns(interaction.guildId, interaction.user.id, targetOf(interaction).id)),
  async rigs(interaction) {
    const lines = (await listRigs(interaction.guildId))
      .map(({ userId, mode, rounds }) => `<@${userId}> › **${mode}** • ${plural(rounds, 'round')} left`);
    return done(interaction, 'Active Rigs', lines.join('\n') || 'No active rigs.');
  },
  async audit(interaction) {
    const lines = (await recentAdminLogs(interaction.guildId)).map(({ id, createdAt, adminId, action, targetId, detail }) =>
      `\`#${id}\` ${relativeTime(createdAt.getTime())} <@${adminId}> **${action}**${targetId ? ` ➜ <@${targetId}>` : ''}${detail ? ` • ${detail}` : ''}`);
    return done(interaction, 'Admin Audit Log', lines.join('\n') || 'Nothing logged yet.');
  },
});

const admin: SlashCommand = {
  data: new SlashCommandBuilder().setName('admin').setDescription('Owner tools')
    .setDefaultMemberPermissions(0)
    .addSubcommand(sub => sub.setName('panel').setDescription('Open the admin panel'))
    .addSubcommand(sub => sub.setName('give').setDescription('Give coins').addUserOption(userOption).addIntegerOption(amountOption))
    .addSubcommand(sub => sub.setName('take').setDescription('Take coins').addUserOption(userOption).addIntegerOption(amountOption))
    .addSubcommand(sub => sub.setName('set').setDescription('Set a balance').addUserOption(userOption).addIntegerOption(amountOption))
    .addSubcommand(sub => sub.setName('rig').setDescription('Rig a player\'s gambling')
      .addUserOption(userOption)
      .addStringOption(option => option.setName('mode').setDescription('Outcome').setRequired(true)
        .addChoices({ name: 'win', value: 'win' }, { name: 'lose', value: 'lose' }))
      .addIntegerOption(option => option.setName('rounds').setDescription(`Rounds (default ${DEFAULT_ROUNDS})`)
        .setMinValue(1).setMaxValue(MAX_ROUNDS)))
    .addSubcommand(sub => sub.setName('unrig').setDescription('Clear a rig').addUserOption(userOption))
    .addSubcommand(sub => sub.setName('rigs').setDescription('List active rigs'))
    .addSubcommand(sub => sub.setName('cooldowns').setDescription('Reset economy cooldowns').addUserOption(userOption))
    .addSubcommand(sub => sub.setName('audit').setDescription('Recent admin actions')),
  category: 'Admin',
  hidden: true,
  run: interaction => (isOwner(interaction.user.id) ? runSubcommand(interaction) : replyEphemeral(interaction, OWNERS_ONLY)),
};

export const adminCommands = [admin];
