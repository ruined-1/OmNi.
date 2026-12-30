import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SlashCommandBuilder,
  TextDisplayBuilder, type Interaction, type SlashCommandIntegerOption, type SlashCommandOptionsOnlyBuilder,
} from 'discord.js';
import { getAccount, payout, settleBet, takeBet } from '../database/economy.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { GAMBLING, money, pick, randomInt } from '../utils/economy.ts';
import { ignore } from '../utils/helpers.ts';
import { NO_MENTIONS, TEXT_DISPLAY_LIMIT, replyEphemeral, respond } from '../utils/replies.ts';

const betOption = (option: SlashCommandIntegerOption) =>
  option.setName('bet').setDescription(`Amount to bet (${GAMBLING.minBet}-${GAMBLING.maxBet.toLocaleString('en-US')})`)
    .setRequired(true).setMinValue(GAMBLING.minBet).setMaxValue(GAMBLING.maxBet);
const betFrom = (interaction: SlashInteraction) => interaction.options.getInteger('bet', true);
const cantAfford = (interaction: SlashInteraction, bet: number) =>
  replyEphemeral(interaction, `You do not have ${money(bet)}.`);

function outcome(bet: number, returned: number): string {
  if (returned > bet) return `Won ${money(returned - bet)}`;
  if (returned === bet) return 'Push (bet returned)';
  return `Lost ${money(bet)}`;
}

// Charges the bet, pays any winnings, and posts the result card
function settle(interaction: SlashInteraction, title: string, bet: number, returned: number, body: string) {
  const balance = settleBet(interaction.guildId, interaction.user.id, bet, returned);
  if (balance === null) return cantAfford(interaction, bet);
  return respond(interaction, title, {
    Player: interaction.user, Result: outcome(bet, returned), Bet: money(bet), Balance: money(balance),
  }, body);
}

const game = (
  name: string,
  description: string,
  build: (b: SlashCommandBuilder) => SlashCommandBuilder | SlashCommandOptionsOnlyBuilder,
) => build(new SlashCommandBuilder().setName(name).setDescription(description));

// Coinflip
const coinflip: SlashCommand = {
  data: game('coinflip', 'Bet on heads or tails', b => b
    .addIntegerOption(betOption)
    .addStringOption(option => option.setName('side').setDescription('Your call').setRequired(true)
      .addChoices({ name: 'heads', value: 'heads' }, { name: 'tails', value: 'tails' }))),
  category: 'Gambling',
  run(interaction) {
    const bet = betFrom(interaction);
    const side = interaction.options.getString('side', true);
    const landed = pick(['heads', 'tails']);
    return settle(interaction, 'Coinflip', bet, landed === side ? bet * 2 : 0,
      `You called **${side}**. The coin landed on **${landed}**.`);
  },
};

// Dice
const rollTwo = () => [randomInt(1, 6), randomInt(1, 6)] as const;
const dice: SlashCommand = {
  data: game('dice', 'Roll two dice against the dealer', b => b.addIntegerOption(betOption)),
  category: 'Gambling',
  run(interaction) {
    const bet = betFrom(interaction);
    const [a, b] = rollTwo();
    const [c, d] = rollTwo();
    const you = a + b;
    const dealer = c + d;
    const returned = you > dealer ? bet * 2 : you === dealer ? bet : 0;
    return settle(interaction, 'Dice', bet, returned,
      `🎲 You rolled ${a} + ${b} = **${you}**\n🎲 Dealer rolled ${c} + ${d} = **${dealer}**`);
  },
};

// Slots
const SYMBOL_WEIGHTS: Record<string, number> = { '🍒': 8, '🍋': 6, '🍇': 5, '🔔': 3, '💎': 1, '7️⃣': 1 };
const REEL = Object.entries(SYMBOL_WEIGHTS).flatMap(([symbol, count]) => Array<string>(count).fill(symbol));
const THREE_OF_A_KIND: Record<string, number> = { '🍒': 4, '🍋': 6, '🍇': 10, '🔔': 25, '💎': 100, '7️⃣': 250 };

const slots: SlashCommand = {
  data: game('slots', 'Spin the slot machine', b => b.addIntegerOption(betOption)),
  category: 'Gambling',
  run(interaction) {
    const bet = betFrom(interaction);
    const reels = [pick(REEL), pick(REEL), pick(REEL)] as const;
    const [a, b, c] = reels;
    let multiplier = 0;
    let note = 'No match.';
    if (a === b && b === c) {
      multiplier = THREE_OF_A_KIND[a] ?? 0;
      note = `**Three of a kind!** Pays ${multiplier}x.`;
    } else if (a === b || b === c || a === c) {
      multiplier = 1;
      note = 'Two of a kind. Your bet is returned.';
    }
    return settle(interaction, 'Slots', bet, bet * multiplier, `## [ ${reels.join(' | ')} ]\n${note}`);
  },
};

// Roulette
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const colorOf = (n: number) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
const COLOR_EMOJI = { green: '🟢', red: '🔴', black: '⚫' } as const;
const OUTSIDE_BETS: Record<string, (n: number) => boolean> = {
  red: n => colorOf(n) === 'red',
  black: n => colorOf(n) === 'black',
  even: n => n > 0 && n % 2 === 0,
  odd: n => n % 2 === 1,
  low: n => n >= 1 && n <= 18,
  high: n => n >= 19,
  green: n => n === 0,
};

const roulette: SlashCommand = {
  data: game('roulette', 'Bet on a roulette wheel (0-36)', b => b
    .addIntegerOption(betOption)
    .addStringOption(option => option.setName('pick').setDescription('Outside bet')
      .addChoices(...Object.keys(OUTSIDE_BETS).map(name => ({ name, value: name }))))
    .addIntegerOption(option => option.setName('number').setDescription('Or a single number (pays 36x)')
      .setMinValue(0).setMaxValue(36))),
  category: 'Gambling',
  run(interaction) {
    const bet = betFrom(interaction);
    const choice = interaction.options.getString('pick');
    const number = interaction.options.getInteger('number');
    if ((choice === null) === (number === null)) return replyEphemeral(interaction, 'Choose either a pick or a number, not both.');

    const spun = randomInt(0, 36);
    const won = number !== null ? spun === number : OUTSIDE_BETS[choice!]!(spun);
    const multiplier = number !== null || choice === 'green' ? 36 : 2;
    const color = colorOf(spun);
    return settle(interaction, 'Roulette', bet, won ? bet * multiplier : 0,
      `You bet on **${number ?? choice}**.\nThe ball landed on ${COLOR_EMOJI[color]} **${spun}** (${color}).`);
  },
};

// Blackjack
interface Card { rank: string; suit: string }
interface BlackjackGame {
  id: number;
  guild: string;
  user: string;
  bet: number;
  deck: Card[];
  player: Card[];
  dealer: Card[];
  interaction: SlashInteraction;
  timer?: NodeJS.Timeout;
}

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FACE_CARDS = ['10', 'J', 'Q', 'K'];
const TURN_LIMIT_MS = 120_000;
const games = new Map<string, BlackjackGame>();
let nextGameId = 1;

function newDeck(): Card[] {
  const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

function total(hand: Card[]): number {
  let sum = 0;
  let aces = 0;
  for (const { rank } of hand) {
    if (rank === 'A') { aces++; sum += 11; }
    else sum += FACE_CARDS.includes(rank) ? 10 : Number(rank);
  }
  while (sum > 21 && aces > 0) { sum -= 10; aces--; }
  return sum;
}

const show = (hand: Card[]) => hand.map(card => `\`${card.rank}${card.suit}\``).join(' ');
const gameKey = (guild: string, user: string) => `${guild}:${user}`;
const button = (action: string, id: number, label: string, style: ButtonStyle, disabled = false) =>
  new ButtonBuilder().setCustomId(`bj:${action}:${id}`).setLabel(label).setStyle(style).setDisabled(disabled);

function view(g: BlackjackGame, result?: string) {
  const dealer = result ? `${show(g.dealer)} (${total(g.dealer)})` : `${show([g.dealer[0]!])} \`??\``;
  const text = [
    '## Blackjack', '',
    `* **Player:** <@${g.user}>`,
    `* **Bet:** ${money(g.bet)}`, '',
    `**Your hand:** ${show(g.player)} (${total(g.player)})`,
    `**Dealer:** ${dealer}`,
    ...(result ? ['', result] : []),
  ].join('\n').slice(0, TEXT_DISPLAY_LIMIT);

  const container = new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  if (!result) {
    const canDouble = g.player.length === 2;
    container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('hit', g.id, 'Hit', ButtonStyle.Primary),
      button('stand', g.id, 'Stand', ButtonStyle.Secondary),
      button('double', g.id, 'Double Down', ButtonStyle.Success, !canDouble)));
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: NO_MENTIONS } as const;
}

// Plays out the dealer, pays the player, ends the game and returns the result text
function finish(g: BlackjackGame, natural = false): string {
  clearTimeout(g.timer);
  games.delete(gameKey(g.guild, g.user));

  const player = total(g.player);
  if (player <= 21 && !natural) while (total(g.dealer) < 17) g.dealer.push(g.deck.pop()!);
  const dealer = total(g.dealer);

  let returned = 0;
  let note = '';
  if (natural) {
    const push = dealer === 21;
    returned = push ? g.bet : Math.floor(g.bet * 2.5);
    note = push ? 'Both have blackjack. Push.' : '**Blackjack!** Pays 3:2.';
  } else if (player > 21) note = 'You busted.';
  else if (dealer > 21) { returned = g.bet * 2; note = 'The dealer busted. You win!'; }
  else if (player > dealer) { returned = g.bet * 2; note = 'You beat the dealer!'; }
  else if (player === dealer) { returned = g.bet; note = 'Push.'; }
  else note = 'The dealer wins.';

  const balance = returned > 0 ? payout(g.guild, g.user, returned) : getAccount(g.guild, g.user).balance;
  return `${note}\n**${outcome(g.bet, returned)}** • Balance: ${money(balance)}`;
}

function arm(g: BlackjackGame): void {
  clearTimeout(g.timer);
  g.timer = setTimeout(() => {
    if (games.get(gameKey(g.guild, g.user))?.id !== g.id) return;
    const result = `⏰ Out of time, so you stand.\n${finish(g)}`;
    g.interaction.editReply(view(g, result)).catch(ignore);
  }, TURN_LIMIT_MS);
  g.timer.unref();
}

const blackjack: SlashCommand = {
  data: game('blackjack', 'Play a hand of blackjack', b => b.addIntegerOption(betOption)),
  category: 'Gambling',
  run(interaction) {
    const { guildId, user } = interaction;
    if (games.has(gameKey(guildId, user.id))) return replyEphemeral(interaction, 'You already have a blackjack game running.');
    const bet = betFrom(interaction);
    if (!takeBet(guildId, user.id, bet)) return cantAfford(interaction, bet);

    const deck = newDeck();
    const g: BlackjackGame = {
      id: nextGameId++, guild: guildId, user: user.id, bet, deck,
      player: [deck.pop()!, deck.pop()!], dealer: [deck.pop()!, deck.pop()!], interaction,
    };
    games.set(gameKey(guildId, user.id), g);
    if (total(g.player) === 21) return interaction.reply(view(g, finish(g, true)));
    arm(g);
    return interaction.reply(view(g));
  },
};

export async function handleGamblingInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.inCachedGuild() || !interaction.isButton() || !interaction.customId.startsWith('bj:')) return false;
  try {
    const [, action, id] = interaction.customId.split(':');
    const g = games.get(gameKey(interaction.guildId, interaction.user.id));
    if (!g || String(g.id) !== id) {
      await replyEphemeral(interaction, 'This is not your game, or it has already ended.');
      return true;
    }

    if (action === 'double') {
      if (g.player.length !== 2 || !takeBet(g.guild, g.user, g.bet)) {
        await replyEphemeral(interaction, `You cannot double down (you need ${money(g.bet)} more).`);
        return true;
      }
      g.bet *= 2;
      g.player.push(g.deck.pop()!);
      await interaction.update(view(g, finish(g)));
    } else if (action === 'stand') {
      await interaction.update(view(g, finish(g)));
    } else {
      g.player.push(g.deck.pop()!);
      if (total(g.player) >= 21) {
        await interaction.update(view(g, finish(g)));
      } else {
        arm(g);
        await interaction.update(view(g));
      }
    }
  } catch (err) {
    console.error(err);
  }
  return true;
}

export const gamblingCommands = [coinflip, dice, slots, roulette, blackjack];