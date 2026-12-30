import { SlashCommandBuilder } from 'discord.js';
import { claimDaily, claimWork, getAccount, rankOf, topBalances, transfer } from '../database/economy.ts';
import type { SlashCommand } from '../types.ts';
import { DAILY, MAX_PAY, WORK, money, randomInt, when } from '../utils/economy.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';

const JOBS: ((pay: string) => string)[] = [
  pay => `You fixed a broken game build and were paid ${pay}.`,
  pay => `You spent an evening testing a new level and earned ${pay}.`,
  pay => `You moderated a busy chat for an hour and got ${pay}.`,
  pay => `You designed a few icons for a server and received ${pay}.`,
  pay => `You wrote patch notes for the dev team and earned ${pay}.`,
  pay => `You hunted down a nasty bug and collected a ${pay} bounty.`,
];

const balanceCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('balance').setDescription('Check your balance or another member')
    .addUserOption(option => option.setName('user').setDescription('Whose balance')),
  category: 'Economy',
  run(interaction) {
    const user = interaction.options.getUser('user') ?? interaction.user;
    if (user.bot) return replyEphemeral(interaction, 'Bots do not have accounts.');
    const { balance } = getAccount(interaction.guildId, user.id);
    return respond(interaction, 'Balance', {
      User: user, Balance: money(balance), Rank: `#${rankOf(interaction.guildId, balance)}`,
    });
  },
};

const dailyCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('daily').setDescription('Claim your daily reward'),
  category: 'Economy',
  run(interaction) {
    const { guildId, user } = interaction;
    const account = getAccount(guildId, user.id);
    const now = Date.now();
    const readyAt = account.last_daily + DAILY.cooldownMs;
    if (now < readyAt) return replyEphemeral(interaction, `You already claimed your daily reward. Come back ${when(readyAt)}.`);

    const keepsStreak = account.last_daily > 0 && now - account.last_daily <= DAILY.streakWindowMs;
    const streak = keepsStreak ? account.streak + 1 : 1;
    const bonus = Math.min(streak - 1, DAILY.maxBonusDays) * DAILY.streakBonus;
    const reward = DAILY.reward + bonus;
    const balance = claimDaily(guildId, user.id, reward, streak, now);
    return respond(interaction, 'Daily Reward', {
      User: user,
      Reward: money(reward),
      'Streak Bonus': bonus ? money(bonus) : undefined,
      Streak: `${streak} day${streak === 1 ? '' : 's'}`,
      Balance: money(balance),
      'Next Claim': when(now + DAILY.cooldownMs),
    });
  },
};

const workCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('work').setDescription('Work a shift to earn coins'),
  category: 'Economy',
  run(interaction) {
    const { guildId, user } = interaction;
    const account = getAccount(guildId, user.id);
    const now = Date.now();
    const readyAt = account.last_work + WORK.cooldownMs;
    if (now < readyAt) return replyEphemeral(interaction, `You are tired. You can work again ${when(readyAt)}.`);

    const pay = randomInt(WORK.min, WORK.max);
    const balance = claimWork(guildId, user.id, pay, now);
    const job = JOBS[randomInt(0, JOBS.length - 1)]!;
    return respond(interaction, 'Shift Complete', {
      User: user, Earned: money(pay), Balance: money(balance), 'Next Shift': when(now + WORK.cooldownMs),
    }, job(money(pay)));
  },
};

const payCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('pay').setDescription('Send coins to another member')
    .addUserOption(option => option.setName('user').setDescription('Who to pay').setRequired(true))
    .addIntegerOption(option => option.setName('amount').setDescription('How much').setRequired(true)
      .setMinValue(1).setMaxValue(MAX_PAY)),
  category: 'Economy',
  run(interaction) {
    const target = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    if (target.bot || target.id === interaction.user.id) return replyEphemeral(interaction, 'Pick another member.');
    if (!transfer(interaction.guildId, interaction.user.id, target.id, amount))
      return replyEphemeral(interaction, `You do not have ${money(amount)}.`);
    return respond(interaction, 'Payment Sent', {
      From: interaction.user,
      To: target,
      Amount: money(amount),
      'Your Balance': money(getAccount(interaction.guildId, interaction.user.id).balance),
    });
  },
};

const leaderboardCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('leaderboard').setDescription('Show the richest members'),
  category: 'Economy',
  run(interaction) {
    const rows = topBalances(interaction.guildId);
    const lines = rows.map((row, index) => `${index + 1}. <@${row.user}> • ${money(row.balance)}`);
    return respond(interaction, 'Leaderboard', {}, lines.join('\n') || 'Nobody has an account yet.');
  },
};

export const economyCommands = [balanceCommand, dailyCommand, workCommand, payCommand, leaderboardCommand];