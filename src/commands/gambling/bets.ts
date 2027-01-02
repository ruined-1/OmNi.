import {
  SlashCommandBuilder, type AutocompleteInteraction, type SlashCommandOptionsOnlyBuilder, type SlashCommandStringOption,
} from 'discord.js';
import { consumeRig, type RigMode } from '../../database/admin.ts';
import { getAccount, settleBet } from '../../database/economy.ts';
import type { SlashCommand, SlashInteraction } from '../../types.ts';
import { GAMBLING, money } from '../../utils/economy.ts';
import { ignore } from '../../utils/helpers.ts';
import { replyEphemeral } from '../../utils/replies.ts';
import { COLORS, richReply } from '../../utils/style.ts';

const BET_WORDS: Record<string, number> = {
  all: 1, max: 1, allin: 1, 'all in': 1, 'all-in': 1, half: 0.5, quarter: 0.25, third: 1 / 3,
};
const BET_SUFFIXES: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };
const FRACTION_PATTERN = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/;
const PERCENT_PATTERN = /^(\d+(?:\.\d+)?)\s*%$/;
const AMOUNT_PATTERN = /^(\d+(?:\.\d+)?)\s*([kmb])?$/;

const betOption = (option: SlashCommandStringOption) =>
  option.setName('bet').setDescription('Amount: a number, all, half, 1/4, 25%, 10k...')
    .setRequired(true).setMaxLength(20).setAutocomplete(true);

function fractionOf(text: string): number | null {
  if (Object.hasOwn(BET_WORDS, text)) return BET_WORDS[text]!;
  const fraction = text.match(FRACTION_PATTERN);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  const percent = text.match(PERCENT_PATTERN);
  return percent ? Number(percent[1]) / 100 : null;
}

// Turns what the player typed into a bet, or returns a message explaining what was wrong
export function parseBet(input: string, balance: number): number | string {
  const text = input.trim().toLowerCase().replaceAll(',', '').replaceAll('_', '');

  const fraction = fractionOf(text);
  if (fraction !== null) {
    if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1)
      return 'Use a fraction between 0 and 1, like 1/4 or 25%.';
    const amount = Math.min(Math.floor(balance * fraction), GAMBLING.maxBet);
    return amount < GAMBLING.minBet ? `That works out to less than the minimum bet of ${money(GAMBLING.minBet)}.` : amount;
  }

  const match = text.match(AMOUNT_PATTERN);
  if (!match) return 'Enter a number or type all, half, 1/4, 25% or 10k.';
  const amount = Math.floor(Number(match[1]) * (match[2] ? BET_SUFFIXES[match[2]]! : 1));
  if (amount < GAMBLING.minBet || amount > GAMBLING.maxBet)
    return `Bets are between ${money(GAMBLING.minBet)} and ${money(GAMBLING.maxBet)}.`;
  return amount;
}

const balanceOf = async (interaction: SlashInteraction | AutocompleteInteraction<'cached'>) =>
  (await getAccount(interaction.guildId, interaction.user.id)).balance;

async function betAutocomplete(interaction: AutocompleteInteraction<'cached'>): Promise<void> {
  const focused = interaction.options.getFocused(true);
  if (focused.name !== 'bet') return;
  const balance = await balanceOf(interaction);
  const typed = String(focused.value).trim().slice(0, 100);
  // A single row. Picking it keeps whatever was typed, so it never changes the bet.
  await interaction.respond([{ name: `💵 Your Balance: ${money(balance)}`, value: typed || 'wallet' }]).catch(ignore);
}

// An admin-set outcome for this player, if any. Only used up when they can afford the bet
export const riggedFor = async (interaction: SlashInteraction, bet: number): Promise<RigMode | null> =>
  await balanceOf(interaction) >= bet ? consumeRig(interaction.guildId, interaction.user.id) : null;

export const cantAfford = (interaction: SlashInteraction, bet: number) =>
  replyEphemeral(interaction, `You do not have ${money(bet)}.`);

export function resultHeadline(bet: number, returned: number): string {
  const multiple = returned / bet;
  if (returned === 0) return `💸 You lost ${money(bet)}`;
  if (returned === bet) return '🤝 Push — your bet is returned';
  if (multiple >= 20) return `👑 JACKPOT! +${money(returned - bet)}`;
  if (multiple >= 5) return `💎 BIG WIN! +${money(returned - bet)}`;
  return `🎉 You won ${money(returned - bet)}!`;
}

export const resultColor = (bet: number, returned: number) =>
  returned > bet ? COLORS.gold : returned === bet ? COLORS.push : COLORS.loss;

export const resultStats = (bet: number, returned: number, balance: number) => [
  ['💰', 'Bet', money(bet)], ['💎', 'Payout', money(returned)], ['👑', 'Balance', money(balance)],
] as const;

export interface Table {
  icon: string;
  title: string;
}

// Charges the bet, pays any winnings, and posts the result card
export async function settle(interaction: SlashInteraction, table: Table, bet: number, returned: number, body: string) {
  const balance = await settleBet(interaction.guildId, interaction.user.id, bet, returned);
  if (balance === null) return cantAfford(interaction, bet);
  return richReply(interaction, {
    user: interaction.user, ...table, headline: resultHeadline(bet, returned), body,
    stats: resultStats(bet, returned, balance), color: resultColor(bet, returned),
  });
}

interface Game {
  name: string;
  description: string;
  options?: (builder: SlashCommandOptionsOnlyBuilder) => unknown;
  play(interaction: SlashInteraction, bet: number): Promise<unknown>;
}

export function gamblingGame({ name, description, options, play }: Game): SlashCommand {
  const data = new SlashCommandBuilder().setName(name).setDescription(description).addStringOption(betOption);
  options?.(data);
  return {
    data,
    category: 'Gambling',
    autocomplete: betAutocomplete,
    async run(interaction) {
      const bet = parseBet(interaction.options.getString('bet', true), await balanceOf(interaction));
      return typeof bet === 'string' ? replyEphemeral(interaction, bet) : play(interaction, bet);
    },
  };
}
