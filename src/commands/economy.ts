import { SlashCommandBuilder } from 'discord.js';
import {
  claimDaily, claimRobAttempt, claimWork, getAccount, getRobState, protectUser, rankOf, topBalances, transfer,
} from '../database/economy.ts';
import type { SlashCommand } from '../types.ts';
import { DAILY, MAX_PAY, ROB, WORK, bar, money, randomInt, tierOf } from '../utils/economy.ts';
import { replyEphemeral } from '../utils/replies.ts';
import { COLORS, richReply } from '../utils/style.ts';
import { relativeTime } from '../utils/time.ts';

const JOBS: ((pay: string) => string)[] = [
  pay => `You fixed a broken game build and were paid ${pay}.`,
  pay => `You spent an evening testing a new level and earned ${pay}.`,
  pay => `You moderated a busy chat for an hour and got ${pay}.`,
  pay => `You designed a few icons for a server and received ${pay}.`,
  pay => `You wrote patch notes for the dev team and earned ${pay}.`,
  pay => `You hunted down a nasty bug and collected a ${pay} bounty.`,
];
const MEDALS = ['🥇', '🥈', '🥉'];
const between = ([min, max]: readonly [number, number]) => min + Math.random() * (max - min);

const balanceCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('balance').setDescription('Check your balance or another member')
    .addUserOption(option => option.setName('user').setDescription('Whose balance')),
  category: 'Economy',
  async run(interaction) {
    const user = interaction.options.getUser('user') ?? interaction.user;
    if (user.bot) return replyEphemeral(interaction, 'Bots do not have accounts.');
    const { balance } = await getAccount(interaction.guildId, user.id);
    return richReply(interaction, {
      user, icon: '👛', title: 'Balance', headline: `${user.displayName}'s wallet`, color: COLORS.sky,
      stats: [
        ['💰', 'You Have', money(balance)],
        ['🏆', 'Server Rank', `#${await rankOf(interaction.guildId, balance)}`],
        ['✨', 'Status', tierOf(balance)],
      ],
    });
  },
};

const dailyCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('daily').setDescription('Claim your daily reward'),
  category: 'Economy',
  async run(interaction) {
    const { guildId, user } = interaction;
    const account = await getAccount(guildId, user.id);
    const now = Date.now();
    const readyAt = account.lastDaily + DAILY.cooldownMs;
    const alreadyClaimed = `You already claimed your daily reward. Come back ${relativeTime(readyAt)}.`;
    if (now < readyAt) return replyEphemeral(interaction, alreadyClaimed);

    const keepsStreak = account.lastDaily > 0 && now - account.lastDaily <= DAILY.streakWindowMs;
    const streak = keepsStreak ? account.streak + 1 : 1;
    const bonus = Math.min(streak - 1, DAILY.maxBonusDays) * DAILY.streakBonus;
    const reward = DAILY.reward + bonus;
    const balance = await claimDaily(guildId, user.id, account.lastDaily, reward, streak, now);
    if (balance === null) return replyEphemeral(interaction, alreadyClaimed);
    const cap = DAILY.maxBonusDays + 1;
    return richReply(interaction, {
      user, icon: '🎁', title: 'Daily Reward', headline: `🎉 You claimed ${money(reward)}!`, color: COLORS.pink,
      body: `${'🔥'.repeat(Math.min(streak, 7))} **${streak}-day streak**\n${bar(streak, cap)} ${Math.min(streak, cap)}/${cap} to the max bonus`,
      stats: [
        ['🎁', 'Base Reward', money(DAILY.reward)],
        ['🔥', 'Streak Bonus', bonus ? `+${money(bonus)}` : undefined],
        ['👑', 'Balance', money(balance)],
        ['⏳', 'Next Claim', relativeTime(now + DAILY.cooldownMs)],
      ],
    });
  },
};

const workCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('work').setDescription('Work a shift to earn coins'),
  category: 'Economy',
  async run(interaction) {
    const { guildId, user } = interaction;
    const account = await getAccount(guildId, user.id);
    const now = Date.now();
    const readyAt = account.lastWork + WORK.cooldownMs;
    const tired = `You are tired. You can work again ${relativeTime(readyAt)}.`;
    if (now < readyAt) return replyEphemeral(interaction, tired);

    const pay = randomInt(WORK.min, WORK.max);
    const balance = await claimWork(guildId, user.id, account.lastWork, pay, now);
    if (balance === null) return replyEphemeral(interaction, tired);
    return richReply(interaction, {
      user, icon: '💼', title: 'Shift Complete', headline: `💵 You earned ${money(pay)}`, color: COLORS.mint,
      body: JOBS[randomInt(0, JOBS.length - 1)]!(money(pay)),
      stats: [['👑', 'Balance', money(balance)], ['⏳', 'Next Shift', relativeTime(now + WORK.cooldownMs)]],
    });
  },
};

const payCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('pay').setDescription('Send coins to another member')
    .addUserOption(option => option.setName('user').setDescription('Who to pay').setRequired(true))
    .addIntegerOption(option => option.setName('amount').setDescription('How much').setRequired(true)
      .setMinValue(1).setMaxValue(MAX_PAY)),
  category: 'Economy',
  async run(interaction) {
    const target = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    if (target.bot || target.id === interaction.user.id) return replyEphemeral(interaction, 'Pick another member.');
    const remaining = await transfer(interaction.guildId, interaction.user.id, target.id, amount);
    if (remaining === null) return replyEphemeral(interaction, `You do not have ${money(amount)}.`);
    return richReply(interaction, {
      user: interaction.user, icon: '💸', title: 'Transfer', color: COLORS.sky,
      headline: `${interaction.user.displayName} ➜ ${target.displayName}`,
      stats: [
        ['💵', 'Amount', money(amount)],
        ['🎯', 'Sent To', `${target}`],
        ['👑', 'Your Balance', money(remaining)],
      ],
    });
  },
};

const leaderboardCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('leaderboard').setDescription('Show the richest members'),
  category: 'Economy',
  async run(interaction) {
    const rows = await topBalances(interaction.guildId);
    const lines = rows.map((row, index) => `${MEDALS[index] ?? `**${index + 1}.**`} <@${row.userId}> › ${money(row.balance)}`);
    return richReply(interaction, {
      icon: '🏆', title: 'Rich List', headline: 'The wealthiest members', color: COLORS.gold,
      body: lines.join('\n') || 'Nobody has an account yet.',
    });
  },
};

const robCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('rob').setDescription('Try to rob another member (risky!)')
    .addUserOption(option => option.setName('user').setDescription('Your target').setRequired(true)),
  category: 'Economy',
  async run(interaction) {
    const { guildId, user } = interaction;
    const target = interaction.options.getUser('user', true);
    if (target.bot || target.id === user.id) return replyEphemeral(interaction, 'Pick another member.');

    const now = Date.now();
    const mine = await getRobState(guildId, user.id);
    const layingLow = `You are laying low. Try again ${relativeTime(mine.lastRob + ROB.cooldownMs)}.`;
    if (now < mine.lastRob + ROB.cooldownMs) return replyEphemeral(interaction, layingLow);
    const theirs = await getRobState(guildId, target.id);
    if (now < theirs.protectedUntil)
      return replyEphemeral(interaction, `${target} was robbed recently and is protected until ${relativeTime(theirs.protectedUntil)}.`);

    const robber = await getAccount(guildId, user.id);
    const victim = await getAccount(guildId, target.id);
    if (robber.balance < ROB.minRobberBalance)
      return replyEphemeral(interaction, `You need at least ${money(ROB.minRobberBalance)} to risk a robbery, in case you get fined.`);
    if (victim.balance < ROB.minVictimBalance)
      return replyEphemeral(interaction, `${target} does not have enough coins to be worth robbing.`);

    if (!await claimRobAttempt(guildId, user.id, mine.lastRob, now)) return replyEphemeral(interaction, layingLow);
    const next = ['⏳', 'Next Attempt', relativeTime(now + ROB.cooldownMs)] as const;

    if (Math.random() < ROB.successChance) {
      const amount = Math.min(ROB.maxAmount, Math.max(1, Math.floor(victim.balance * between(ROB.stealShare))));
      if (await transfer(guildId, target.id, user.id, amount) === null)
        return replyEphemeral(interaction, 'They spent their coins before you could grab them!');
      await protectUser(guildId, target.id, now + ROB.protectionMs);
      return richReply(interaction, {
        user, icon: '🥷', title: 'Heist', color: COLORS.mint, headline: `💰 Success! You stole ${money(amount)}`,
        body: `You slipped past ${target.displayName}'s guard and made off with the cash.`,
        stats: [
          ['🎯', 'Victim', `${target}`], ['💵', 'Stolen', money(amount)],
          ['👑', 'Your Balance', money((await getAccount(guildId, user.id)).balance)], next,
        ],
      });
    }

    const fine = Math.min(ROB.maxAmount, Math.max(1, Math.floor(robber.balance * between(ROB.fineShare))));
    const remaining = await transfer(guildId, user.id, target.id, fine);
    if (remaining === null) {
      return richReply(interaction, {
        user, icon: '🥷', title: 'Heist', color: COLORS.push, headline: '🏃 You got away',
        body: 'The heist fell apart, but you escaped without paying anything.', stats: [next],
      });
    }
    return richReply(interaction, {
      user, icon: '🚨', title: 'Busted', color: COLORS.loss, headline: `💸 You were fined ${money(fine)}`,
      body: `${target.displayName} caught you red-handed, and you had to pay up.`,
      stats: [
        ['🎯', 'Paid To', `${target}`], ['💵', 'Fine', money(fine)],
        ['👑', 'Your Balance', money(remaining)], next,
      ],
    });
  },
};

export const economyCommands = [
  balanceCommand, dailyCommand, workCommand, payCommand, leaderboardCommand, robCommand,
];