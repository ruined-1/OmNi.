import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder,
  type Interaction, type SlashCommandStringOption,
} from 'discord.js';
import { getAccount, payout, settleBet, takeBet } from '../database/economy.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { GAMBLING, money, pick, randomInt } from '../utils/economy.ts';
import { ignore } from '../utils/helpers.ts';
import { NO_MENTIONS, replyEphemeral } from '../utils/replies.ts';
import { COLORS, richContainer, richReply } from '../utils/style.ts';
import { consumeRig, type RigMode } from '../database/admin.ts';

const betOption = (option: SlashCommandStringOption) =>
  option.setName('bet').setDescription('Amount: a number, all, half, 1/4, 25%, 10k...')
    .setRequired(true).setMaxLength(20).setAutocomplete(true);

const BET_WORDS: Record<string, number> = {
  all: 1, max: 1, allin: 1, 'all in': 1, 'all-in': 1, half: 0.5, quarter: 0.25, third: 1 / 3,
};
const BET_SUFFIXES: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

// Turns what the player typed into a bet, or returns a message explaining what was wrong
function parseBet(input: string, balance: number): number | string {
  const text = input.trim().toLowerCase().replaceAll(',', '').replaceAll('_', '');
  const range = `Bets are between ${money(GAMBLING.minBet)} and ${money(GAMBLING.maxBet)}.`;

  let fraction: number | null = null;
  let match: RegExpMatchArray | null;
  if (Object.hasOwn(BET_WORDS, text)) fraction = BET_WORDS[text]!;
  else if ((match = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/))) fraction = Number(match[1]) / Number(match[2]);
  else if ((match = text.match(/^(\d+(?:\.\d+)?)\s*%$/))) fraction = Number(match[1]) / 100;

  if (fraction !== null) {
    if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1)
      return 'Use a fraction between 0 and 1, like 1/4 or 25%.';
    const amount = Math.min(Math.floor(balance * fraction), GAMBLING.maxBet);
    return amount < GAMBLING.minBet ? `That works out to less than the minimum bet of ${money(GAMBLING.minBet)}.` : amount;
  }

  match = text.match(/^(\d+(?:\.\d+)?)\s*([kmb])?$/);
  if (!match) return 'Enter a number or type all, half, 1/4, 25% or 10k.';
  const amount = Math.floor(Number(match[1]) * (match[2] ? BET_SUFFIXES[match[2]]! : 1));
  return amount < GAMBLING.minBet || amount > GAMBLING.maxBet ? range : amount;
}

const betFrom = async (interaction: SlashInteraction) =>
  parseBet(interaction.options.getString('bet', true), (await getAccount(interaction.guildId, interaction.user.id)).balance);

const BET_COMMANDS = new Set(['coinflip', 'dice', 'slots', 'roulette', 'blackjack']);

export async function handleBetAutocomplete(interaction: Interaction): Promise<boolean> {
  if (!interaction.isAutocomplete() || !BET_COMMANDS.has(interaction.commandName) || !interaction.guildId) return false;
  const focused = interaction.options.getFocused(true);
  if (focused.name !== 'bet') return false;

  const { balance } = await getAccount(interaction.guildId, interaction.user.id);
  const typed = String(focused.value).trim().slice(0, 100);
  // A single row. Picking it keeps whatever was typed, so it never changes the bet.
  await interaction.respond([{ name: `💵 Your Balance: ${money(balance)}`, value: typed || 'wallet' }]).catch(ignore);
  return true;
}

// An admin-set outcome for this player, if any. Only used up when they can afford the bet
const riggedFor = async (interaction: SlashInteraction, bet: number): Promise<RigMode | null> =>
  (await getAccount(interaction.guildId, interaction.user.id)).balance >= bet
    ? consumeRig(interaction.guildId, interaction.user.id) : null;

const until = <T>(make: () => T, ok: (value: T) => boolean): T => {
  let value = make();
  for (let tries = 0; tries < 500 && !ok(value); tries++) value = make();
  return value;
};
const cantAfford = (interaction: SlashInteraction, bet: number) =>
  replyEphemeral(interaction, `You do not have ${money(bet)}.`);

function headline(bet: number, returned: number): string {
  const multiple = returned / bet;
  if (returned === 0) return `💸 You lost ${money(bet)}`;
  if (returned === bet) return '🤝 Push — your bet is returned';
  if (multiple >= 20) return `👑 JACKPOT! +${money(returned - bet)}`;
  if (multiple >= 5) return `💎 BIG WIN! +${money(returned - bet)}`;
  return `🎉 You won ${money(returned - bet)}!`;
}
const colorFor = (bet: number, returned: number) =>
  returned > bet ? COLORS.gold : returned === bet ? COLORS.push : COLORS.loss;
const betStats = (bet: number, returned: number, balance: number) => [
  ['💰', 'Bet', money(bet)], ['💎', 'Payout', money(returned)], ['👑', 'Balance', money(balance)],
] as const;

interface Table { icon: string; title: string }

// Charges the bet, pays any winnings, and posts the result card
async function settle(interaction: SlashInteraction, table: Table, bet: number, returned: number, body: string) {
  const balance = await settleBet(interaction.guildId, interaction.user.id, bet, returned);
  if (balance === null) return cantAfford(interaction, bet);
  return richReply(interaction, {
    user: interaction.user, ...table, headline: headline(bet, returned), body,
    stats: betStats(bet, returned, balance), color: colorFor(bet, returned),
  });
}

const game = (name: string, description: string, build: (b: SlashCommandBuilder) => void) => {
  const command = new SlashCommandBuilder().setName(name).setDescription(description);
  build(command);
  return command;
};

// Coinflip
const coinflip: SlashCommand = {
  data: game('coinflip', 'Bet on heads or tails', b => b
    .addStringOption(betOption)
    .addStringOption(option => option.setName('side').setDescription('Your call').setRequired(true)
      .addChoices({ name: 'heads', value: 'heads' }, { name: 'tails', value: 'tails' }))),
  category: 'Gambling',
  async run(interaction) {
    const bet = await betFrom(interaction);
    if (typeof bet === 'string') return replyEphemeral(interaction, bet);
    const side = interaction.options.getString('side', true);
    const rig = await riggedFor(interaction, bet);
    const landed = rig ? (rig === 'win' ? side : side === 'heads' ? 'tails' : 'heads') : pick(['heads', 'tails']);
    return settle(interaction, { icon: '🪙', title: 'Royal Coinflip' }, bet, landed === side ? bet * 2 : 0,
      `You called **${side}**.\nThe golden coin landed on **${landed}**.`);
  },
};

// Dice
const rollTwo = () => [randomInt(1, 6), randomInt(1, 6)] as const;
const dice: SlashCommand = {
  data: game('dice', 'Roll two dice against the dealer', b => b.addStringOption(betOption)),
  category: 'Gambling',
  async run(interaction) {
    const bet = await betFrom(interaction);
    if (typeof bet === 'string') return replyEphemeral(interaction, bet);
    const rig = await riggedFor(interaction, bet);
    const [[a, b], [c, d]] = until(() => [rollTwo(), rollTwo()] as const, ([mine, theirs]) => {
      const diff = mine[0] + mine[1] - (theirs[0] + theirs[1]);
      return rig === null || (rig === 'win' ? diff > 0 : diff < 0);
    });
    const you = a + b;
    const dealer = c + d;
    const returned = you > dealer ? bet * 2 : you === dealer ? bet : 0;
    return settle(interaction, { icon: '🎲', title: 'High Roller Dice' }, bet, returned,
      `🎲 **You** rolled ${a} + ${b} = **${you}**\n🎩 **Dealer** rolled ${c} + ${d} = **${dealer}**`);
  },
};

// Slots
const SYMBOL_WEIGHTS: Record<string, number> = { '🍒': 8, '🍋': 6, '🍇': 5, '🔔': 3, '💎': 1, '7️⃣': 1 };
const REEL = Object.entries(SYMBOL_WEIGHTS).flatMap(([symbol, count]) => Array<string>(count).fill(symbol));
const THREE_OF_A_KIND: Record<string, number> = { '🍒': 4, '🍋': 6, '🍇': 10, '🔔': 25, '💎': 100, '7️⃣': 250 };

type Reels = readonly [string, string, string];
const spin = (): Reels => [pick(REEL), pick(REEL), pick(REEL)];
const slots: SlashCommand = {
  data: game('slots', 'Spin the slot machine', b => b.addStringOption(betOption)),
  category: 'Gambling',
  async run(interaction) {
    const bet = await betFrom(interaction);
    if (typeof bet === 'string') return replyEphemeral(interaction, bet);
    const rig = await riggedFor(interaction, bet);
    const reels: Reels = rig === 'win' ? ((s: string) => [s, s, s] as const)(pick(['🍒', '🍋', '🍇', '🔔']))
      : rig === 'lose' ? until(spin, r => new Set(r).size === 3) : spin();
    const [a, b, c] = reels;
    let multiplier = 0;
    let note = 'No match this time.';
    if (a === b && b === c) {
      multiplier = THREE_OF_A_KIND[a] ?? 0;
      note = `✨ **Three of a kind!** Pays ${multiplier}x ✨`;
    } else if (a === b || b === c || a === c) {
      multiplier = 1;
      note = 'Two of a kind. Your bet is returned.';
    }
    return settle(interaction, { icon: '🎰', title: 'Golden Slots' }, bet, bet * multiplier,
      `## 「 ${reels.join(' ┃ ')} 」\n${note}`);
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
    .addStringOption(betOption)
    .addStringOption(option => option.setName('pick').setDescription('Outside bet')
      .addChoices(...Object.keys(OUTSIDE_BETS).map(name => ({ name, value: name }))))
    .addIntegerOption(option => option.setName('number').setDescription('Or a single number (pays 36x)')
      .setMinValue(0).setMaxValue(36))),
  category: 'Gambling',
  async run(interaction) {
    const bet = await betFrom(interaction);
    if (typeof bet === 'string') return replyEphemeral(interaction, bet);
    const choice = interaction.options.getString('pick');
    const number = interaction.options.getInteger('number');
    if ((choice === null) === (number === null)) return replyEphemeral(interaction, 'Choose either a pick or a number, not both.');

    const rig = await riggedFor(interaction, bet);
    const wins = (n: number) => (number !== null ? n === number : OUTSIDE_BETS[choice!]!(n));
    const everyNumber = Array.from({ length: 37 }, (_, n) => n);
    const spun = rig ? pick(everyNumber.filter(n => wins(n) === (rig === 'win'))) : randomInt(0, 36);
    const won = wins(spun);
    const multiplier = number !== null || choice === 'green' ? 36 : 2;
    const color = colorOf(spun);
    return settle(interaction, { icon: '🎡', title: 'Grand Roulette' }, bet, won ? bet * multiplier : 0,
      `You bet on **${number ?? choice}**.\n## ${COLOR_EMOJI[color]} ${spun} ${COLOR_EMOJI[color]}\nThe ball landed on **${color}**.`);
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
interface Result { note: string; returned: number; balance: number }

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FACE_CARDS = ['10', 'J', 'Q', 'K'];
const TURN_LIMIT_MS = 120_000;
const games = new Map<string, BlackjackGame>();
const starting = new Set<string>();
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

function view(g: BlackjackGame, result?: Result) {
  const dealer = result ? `${show(g.dealer)} (${total(g.dealer)})` : `${show([g.dealer[0]!])} \`??\``;
  const hands = `🎩 **Dealer** ${dealer}\n\n🧑 **You** ${show(g.player)} (${total(g.player)})`;
  const container = richContainer({
    user: g.interaction.user, icon: '🃏', title: 'Blackjack Table',
    headline: result ? headline(g.bet, result.returned) : '🎩 Your move',
    body: result ? `${hands}\n\n${result.note}` : hands,
    stats: result
      ? betStats(g.bet, result.returned, result.balance)
      : [['💰', 'Bet', money(g.bet)]],
    color: result ? colorFor(g.bet, result.returned) : COLORS.felt,
  });
  if (!result) {
    container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('hit', g.id, 'Hit', ButtonStyle.Primary),
      button('stand', g.id, 'Stand', ButtonStyle.Secondary),
      button('double', g.id, 'Double Down', ButtonStyle.Success, g.player.length !== 2)));
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: NO_MENTIONS };
}

// Plays out the dealer, pays the player and ends the game
async function finish(g: BlackjackGame, natural = false, prefix = ''): Promise<Result> {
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
    note = push ? 'Both have blackjack. Push.' : '✨ **Blackjack!** Pays 3:2 ✨';
  } else if (player > 21) note = 'You busted.';
  else if (dealer > 21) { returned = g.bet * 2; note = 'The dealer busted. You win!'; }
  else if (player > dealer) { returned = g.bet * 2; note = 'You beat the dealer!'; }
  else if (player === dealer) { returned = g.bet; note = 'Push.'; }
  else note = 'The dealer wins.';

  const balance = returned > 0 ? await payout(g.guild, g.user, returned) : (await getAccount(g.guild, g.user)).balance;
  return { note: prefix + note, returned, balance };
}

function arm(g: BlackjackGame): void {
  clearTimeout(g.timer);
  g.timer = setTimeout(async () => {
    if (games.get(gameKey(g.guild, g.user))?.id !== g.id) return;
    const result = await finish(g, false, '⏰ Out of time, so you stand.\n');
    await g.interaction.editReply(view(g, result)).catch(ignore);
  }, TURN_LIMIT_MS);
  g.timer.unref();
}

function takeCard(deck: Card[], matches: (card: Card) => boolean): Card {
  const index = deck.findIndex(matches);
  return deck.splice(index === -1 ? deck.length - 1 : index, 1)[0]!;
}
const isTen = (card: Card) => FACE_CARDS.includes(card.rank);
const ofRank = (rank: string) => (card: Card) => card.rank === rank;

function deal(rig: RigMode | null): Pick<BlackjackGame, 'deck' | 'player' | 'dealer'> {
  const deck = newDeck();
  if (!rig) return { deck, player: [deck.pop()!, deck.pop()!], dealer: [deck.pop()!, deck.pop()!] };
  const win = rig === 'win';
  const player = [takeCard(deck, isTen), takeCard(deck, win ? isTen : ofRank('6'))];
  const dealer = win
    ? [takeCard(deck, ofRank('6')), takeCard(deck, isTen)]
    : [takeCard(deck, isTen), takeCard(deck, ofRank('9'))];
  // The end of the deck is drawn first: stack it so hitting, standing or doubling all end the same way.
  deck.push(takeCard(deck, isTen), takeCard(deck, isTen));
  if (win) deck.push(takeCard(deck, ofRank('A')));
  return { deck, player, dealer };
}

const blackjack: SlashCommand = {
  data: game('blackjack', 'Play a hand of blackjack', b => b.addStringOption(betOption)),
  category: 'Gambling',
  async run(interaction) {
    const { guildId, user } = interaction;
    const key = gameKey(guildId, user.id);
    if (games.has(key) || starting.has(key)) return replyEphemeral(interaction, 'You already have a blackjack game running.');
    starting.add(key);
    try {
      const bet = await betFrom(interaction);
      if (typeof bet === 'string') return replyEphemeral(interaction, bet);
      if (!await takeBet(guildId, user.id, bet)) return cantAfford(interaction, bet);

      const g: BlackjackGame = {
        id: nextGameId++, guild: guildId, user: user.id, bet, ...deal(await consumeRig(guildId, user.id)), interaction,
      };
      games.set(key, g);
      if (total(g.player) === 21) return interaction.reply(view(g, await finish(g, true)));
      arm(g);
      return interaction.reply(view(g));
    } finally {
      starting.delete(key);
    }
  },
};

export async function handleGamblingInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.inCachedGuild() || !interaction.isButton() || !interaction.customId.startsWith('bj:')) return false;
  try {
    const [, action, id] = interaction.customId.split(':');
    const key = gameKey(interaction.guildId, interaction.user.id);
    const g = games.get(key);
    const notYourGame = 'This is not your game, or it has already ended.';
    if (!g || String(g.id) !== id) {
      await replyEphemeral(interaction, notYourGame);
      return true;
    }

    if (action === 'double') {
      if (g.player.length !== 2 || !await takeBet(g.guild, g.user, g.bet)) {
        await replyEphemeral(interaction, `You cannot double down (you need ${money(g.bet)} more).`);
        return true;
      }
      if (games.get(key) !== g) {
        await payout(g.guild, g.user, g.bet);
        await replyEphemeral(interaction, notYourGame);
        return true;
      }
      g.bet *= 2;
      g.player.push(g.deck.pop()!);
      await interaction.update(view(g, await finish(g)));
    } else if (action === 'stand') {
      await interaction.update(view(g, await finish(g)));
    } else {
      g.player.push(g.deck.pop()!);
      if (total(g.player) >= 21) {
        await interaction.update(view(g, await finish(g)));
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