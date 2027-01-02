import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder, SlashCommandBuilder, TextInputBuilder,
  TextInputStyle, UserSelectMenuBuilder, type Interaction, type RepliableInteraction,
} from 'discord.js';
import {
  adjustBalance, clearCooldowns, clearRig, economyStats, getRig, listRigs, logAdmin, recentAdminLogs, setBalance,
  setRig, type RigMode,
} from '../database/admin.ts';
import { getAccount } from '../database/economy.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { money, when } from '../utils/economy.ts';
import { isOwner } from '../utils/owners.ts';
import { NO_MENTIONS, replyEphemeral } from '../utils/replies.ts';
import { COLORS, richCard, richContainer } from '../utils/style.ts';

const MAX_AMOUNT = 1_000_000_000_000;
const DEFAULT_ROUNDS = 10;
const MAX_ROUNDS = 100;
const PRIVATE = MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral;

type MoneyAction = 'give' | 'take' | 'set';
const selected = new Map<string, string>();
const slot = (guildId: string, adminId: string) => `${guildId}:${adminId}`;

// Actions
async function changeMoney(guildId: string, adminId: string, action: MoneyAction, targetId: string, amount: number): Promise<string> {
  const before = (await getAccount(guildId, targetId)).balance;
  const after = action === 'set' ? await setBalance(guildId, targetId, amount)
    : await adjustBalance(guildId, targetId, action === 'give' ? amount : -amount);
  await logAdmin(guildId, adminId, action, targetId, `${before} -> ${after}`);
  return `<@${targetId}>: ${money(before)} ➜ ${money(after)}`;
}

async function rig(guildId: string, adminId: string, targetId: string, mode: RigMode, rounds: number): Promise<string> {
  await setRig(guildId, targetId, mode, rounds);
  await logAdmin(guildId, adminId, 'rig', targetId, `${mode} x${rounds}`);
  return `<@${targetId}> will **${mode}** their next ${rounds} gambling round${rounds === 1 ? '' : 's'}.`;
}

async function unrig(guildId: string, adminId: string, targetId: string): Promise<string> {
  const had = await clearRig(guildId, targetId);
  if (had) await logAdmin(guildId, adminId, 'unrig', targetId, null);
  return had ? `Cleared the rig on <@${targetId}>.` : `<@${targetId}> had no rig.`;
}

async function resetCooldowns(guildId: string, adminId: string, targetId: string): Promise<string> {
  await clearCooldowns(guildId, targetId);
  await logAdmin(guildId, adminId, 'cooldowns', targetId, null);
  return `Reset daily, work and rob cooldowns for <@${targetId}>.`;
}

const parseAmount = (text: string, min: number): number | null => {
  const value = Number(text.trim().replaceAll(',', ''));
  return Number.isSafeInteger(value) && value >= min && value <= MAX_AMOUNT ? value : null;
};

// Panel
async function panelView(guildId: string, adminId: string, notice?: string) {
  const targetId = selected.get(slot(guildId, adminId));
  const { accounts, total } = await economyStats(guildId);
  const targetRig = targetId ? await getRig(guildId, targetId) : null;
  const targetBalance = targetId ? (await getAccount(guildId, targetId)).balance : 0;
  const activeRigs = (await listRigs(guildId)).length;
  const body = [
    targetId
      ? [`🎯 **Target** › <@${targetId}>`,
        `💰 **Balance** › ${money(targetBalance)}`,
        `🎭 **Rig** › ${targetRig ? `${targetRig.mode} (${targetRig.rounds} left)` : 'none'}`].join('\n')
      : 'Pick a member below to get started.',
    ...(notice ? ['', `📝 ${notice}`] : []),
  ].join('\n');

  const container = richContainer({
    icon: '🛠️', title: 'Admin Panel', headline: 'Owner controls', color: COLORS.purple, body,
    stats: [['👥', 'Accounts', accounts], ['💰', 'In Circulation', money(total)], ['🎭', 'Active Rigs', activeRigs]],
  });

  const menu = new UserSelectMenuBuilder().setCustomId('adm:target').setPlaceholder('Select a member…')
    .setMinValues(1).setMaxValues(1);
  if (targetId) menu.setDefaultUsers(targetId);
  const button = (id: string, label: string, style: ButtonStyle, needsTarget = true) =>
    new ButtonBuilder().setCustomId(`adm:${id}`).setLabel(label).setStyle(style).setDisabled(needsTarget && !targetId);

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

function inputModal(customId: string, title: string, label: string, placeholder: string, required: boolean) {
  return new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('value').setLabel(label)
      .setStyle(TextInputStyle.Short).setMaxLength(15).setRequired(required).setPlaceholder(placeholder)));
}

const MONEY_TITLES: Record<MoneyAction, string> = { give: 'Give coins', take: 'Take coins', set: 'Set balance' };

export async function handleAdminInteraction(i: Interaction): Promise<boolean> {
  if (!i.inCachedGuild()) return false;
  if (!(i.isButton() || i.isUserSelectMenu() || i.isModalSubmit()) || !i.customId.startsWith('adm:')) return false;
  if (!isOwner(i.user.id)) {
    await replyEphemeral(i, 'Owners only.');
    return true;
  }

  try {
    const { guildId } = i;
    const adminId = i.user.id;
    const parts = i.customId.split(':');
    const kind = parts[1] ?? '';

    if (i.isUserSelectMenu()) {
      const user = i.users.first();
      if (user && !user.bot) selected.set(slot(guildId, adminId), user.id);
      await i.update(await panelView(guildId, adminId, user?.bot ? 'Bots do not have accounts.' : undefined));
      return true;
    }

    if (i.isModalSubmit()) {
      const [action = '', targetId = ''] = parts.slice(2);
      const text = i.fields.getTextInputValue('value');
      let notice: string;
      if (action === 'rigwin' || action === 'riglose') {
        const rounds = text.trim() ? parseAmount(text, 1) : DEFAULT_ROUNDS;
        notice = rounds === null || rounds > MAX_ROUNDS ? `Rounds must be 1-${MAX_ROUNDS}.`
          : await rig(guildId, adminId, targetId, action === 'rigwin' ? 'win' : 'lose', rounds);
      } else {
        const amount = parseAmount(text, action === 'set' ? 0 : 1);
        notice = amount === null ? 'Enter a whole number.' : await changeMoney(guildId, adminId, action as MoneyAction, targetId, amount);
      }
      const view = await panelView(guildId, adminId, notice);
      await (i.isFromMessage() ? i.update(view) : i.reply({ ...view, flags: PRIVATE }));
      return true;
    }

    const target = selected.get(slot(guildId, adminId));
    if (kind === 'refresh' || !target) {
      await i.update(await panelView(guildId, adminId, target || kind === 'refresh' ? undefined : 'Pick a member first.'));
    } else if (kind === 'give' || kind === 'take' || kind === 'set') {
      await i.showModal(inputModal(`adm:m:${kind}:${target}`, MONEY_TITLES[kind], 'Amount', 'e.g. 5000', true));
    } else if (kind === 'rigwin' || kind === 'riglose') {
      await i.showModal(inputModal(`adm:m:${kind}:${target}`, `Rig: ${kind === 'rigwin' ? 'Win' : 'Lose'}`,
        `Rounds (1-${MAX_ROUNDS}, default ${DEFAULT_ROUNDS})`, String(DEFAULT_ROUNDS), false));
    } else {
      const notice = kind === 'unrig' ? await unrig(guildId, adminId, target) : await resetCooldowns(guildId, adminId, target);
      await i.update(await panelView(guildId, adminId, notice));
    }
  } catch (err) {
    console.error(err);
  }
  return true;
}

// Slash commands
const done = (i: RepliableInteraction, title: string, body: string) =>
  i.reply({ ...richCard({ icon: '🛠️', title, body, color: COLORS.purple }), flags: PRIVATE });

const moneyCommand = (action: MoneyAction) => async (i: SlashInteraction) => {
  const target = i.options.getUser('user', true);
  if (target.bot) return replyEphemeral(i, 'Bots do not have accounts.');
  return done(i, MONEY_TITLES[action], await changeMoney(i.guildId, i.user.id, action, target.id, i.options.getInteger('amount', true)));
};

const SUBCOMMANDS: Record<string, (i: SlashInteraction) => Promise<unknown>> = {
  panel: async i => i.reply({ ...await panelView(i.guildId, i.user.id), flags: PRIVATE }),
  give: moneyCommand('give'),
  take: moneyCommand('take'),
  set: moneyCommand('set'),
  async rig(i) {
    const target = i.options.getUser('user', true);
    if (target.bot) return replyEphemeral(i, 'Bots do not have accounts.');
    const rounds = i.options.getInteger('rounds') ?? DEFAULT_ROUNDS;
    return done(i, 'Rig Set', await rig(i.guildId, i.user.id, target.id, i.options.getString('mode', true) as RigMode, rounds));
  },
  unrig: async i => done(i, 'Rig Cleared', await unrig(i.guildId, i.user.id, i.options.getUser('user', true).id)),
  cooldowns: async i => done(i, 'Cooldowns Reset', await resetCooldowns(i.guildId, i.user.id, i.options.getUser('user', true).id)),
  async rigs(i) {
    const lines = (await listRigs(i.guildId)).map(r => `<@${r.userId}> › **${r.mode}** • ${r.rounds} round${r.rounds === 1 ? '' : 's'} left`);
    return done(i, 'Active Rigs', lines.join('\n') || 'No active rigs.');
  },
  async audit(i) {
    const lines = (await recentAdminLogs(i.guildId)).map(l =>
      `\`#${l.id}\` ${when(l.createdAt.getTime())} <@${l.adminId}> **${l.action}**${l.targetId ? ` ➜ <@${l.targetId}>` : ''}${l.detail ? ` • ${l.detail}` : ''}`);
    return done(i, 'Admin Audit Log', lines.join('\n') || 'Nothing logged yet.');
  },
};

const userOption = (option: import('discord.js').SlashCommandUserOption) =>
  option.setName('user').setDescription('Target member').setRequired(true);
const amountOption = (option: import('discord.js').SlashCommandIntegerOption) =>
  option.setName('amount').setDescription('Amount').setRequired(true).setMinValue(0).setMaxValue(MAX_AMOUNT);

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
  run(interaction) {
    if (!isOwner(interaction.user.id)) return replyEphemeral(interaction, 'Owners only.');
    return SUBCOMMANDS[interaction.options.getSubcommand()]?.(interaction);
  },
};

export const adminCommands = [admin];