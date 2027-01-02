import { pick, randomInt } from '../../utils/economy.ts';
import { replyEphemeral } from '../../utils/replies.ts';
import { gamblingGame, riggedFor, settle } from './bets.ts';

const MAX_RIG_ATTEMPTS = 500;

const until = <T>(make: () => T, ok: (value: T) => boolean): T => {
  let value = make();
  for (let tries = 0; tries < MAX_RIG_ATTEMPTS && !ok(value); tries++) value = make();
  return value;
};

const coinflip = gamblingGame({
  name: 'coinflip',
  description: 'Bet on heads or tails',
  options: builder => builder.addStringOption(option => option.setName('side').setDescription('Your call').setRequired(true)
    .addChoices({ name: 'heads', value: 'heads' }, { name: 'tails', value: 'tails' })),
  async play(interaction, bet) {
    const side = interaction.options.getString('side', true);
    const otherSide = side === 'heads' ? 'tails' : 'heads';
    const rig = await riggedFor(interaction, bet);
    const landed = rig ? (rig === 'win' ? side : otherSide) : pick(['heads', 'tails']);
    return settle(interaction, { icon: '🪙', title: 'Royal Coinflip' }, bet, landed === side ? bet * 2 : 0,
      `You called **${side}**.\nThe golden coin landed on **${landed}**.`);
  },
});

const rollTwo = () => [randomInt(1, 6), randomInt(1, 6)] as const;

const dice = gamblingGame({
  name: 'dice',
  description: 'Roll two dice against the dealer',
  async play(interaction, bet) {
    const rig = await riggedFor(interaction, bet);
    const [[a, b], [c, d]] = until(() => [rollTwo(), rollTwo()] as const, ([mine, theirs]) => {
      const lead = mine[0] + mine[1] - (theirs[0] + theirs[1]);
      return rig === null || (rig === 'win' ? lead > 0 : lead < 0);
    });
    const you = a + b;
    const dealer = c + d;
    const returned = you > dealer ? bet * 2 : you === dealer ? bet : 0;
    return settle(interaction, { icon: '🎲', title: 'High Roller Dice' }, bet, returned,
      `🎲 **You** rolled ${a} + ${b} = **${you}**\n🎩 **Dealer** rolled ${c} + ${d} = **${dealer}**`);
  },
});

const SYMBOL_WEIGHTS: Record<string, number> = { '🍒': 8, '🍋': 6, '🍇': 5, '🔔': 3, '💎': 1, '7️⃣': 1 };
const REEL = Object.entries(SYMBOL_WEIGHTS).flatMap(([symbol, count]) => Array<string>(count).fill(symbol));
const THREE_OF_A_KIND: Record<string, number> = { '🍒': 4, '🍋': 6, '🍇': 10, '🔔': 25, '💎': 100, '7️⃣': 250 };
const RIGGED_WIN_SYMBOLS = ['🍒', '🍋', '🍇', '🔔'];

type Reels = readonly [string, string, string];
const spin = (): Reels => [pick(REEL), pick(REEL), pick(REEL)];
const threeOf = (symbol: string): Reels => [symbol, symbol, symbol];

function payoutFor([a, b, c]: Reels): { multiplier: number; note: string } {
  if (a === b && b === c) {
    const multiplier = THREE_OF_A_KIND[a] ?? 0;
    return { multiplier, note: `✨ **Three of a kind!** Pays ${multiplier}x ✨` };
  }
  if (a === b || b === c || a === c) return { multiplier: 1, note: 'Two of a kind. Your bet is returned.' };
  return { multiplier: 0, note: 'No match this time.' };
}

const slots = gamblingGame({
  name: 'slots',
  description: 'Spin the slot machine',
  async play(interaction, bet) {
    const rig = await riggedFor(interaction, bet);
    const reels = rig === 'win' ? threeOf(pick(RIGGED_WIN_SYMBOLS))
      : rig === 'lose' ? until(spin, spun => new Set(spun).size === 3) : spin();
    const { multiplier, note } = payoutFor(reels);
    return settle(interaction, { icon: '🎰', title: 'Golden Slots' }, bet, bet * multiplier,
      `## 「 ${reels.join(' ┃ ')} 」\n${note}`);
  },
});

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const WHEEL = Array.from({ length: 37 }, (_, n) => n);
const STRAIGHT_UP_PAYOUT = 36;
const OUTSIDE_PAYOUT = 2;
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

function winningRule(choice: string | null, number: number | null): ((n: number) => boolean) | null {
  const outsideBet = choice === null ? undefined : OUTSIDE_BETS[choice];
  if (outsideBet && number === null) return outsideBet;
  if (!outsideBet && number !== null) return n => n === number;
  return null;
}

const roulette = gamblingGame({
  name: 'roulette',
  description: 'Bet on a roulette wheel (0-36)',
  options: builder => builder
    .addStringOption(option => option.setName('pick').setDescription('Outside bet')
      .addChoices(...Object.keys(OUTSIDE_BETS).map(name => ({ name, value: name }))))
    .addIntegerOption(option => option.setName('number').setDescription('Or a single number (pays 36x)')
      .setMinValue(0).setMaxValue(36)),
  async play(interaction, bet) {
    const choice = interaction.options.getString('pick');
    const number = interaction.options.getInteger('number');
    const wins = winningRule(choice, number);
    if (!wins) return replyEphemeral(interaction, 'Choose either a pick or a number, not both.');

    const rig = await riggedFor(interaction, bet);
    const spun = rig ? pick(WHEEL.filter(n => wins(n) === (rig === 'win'))) : randomInt(0, 36);
    const multiplier = number !== null || choice === 'green' ? STRAIGHT_UP_PAYOUT : OUTSIDE_PAYOUT;
    const color = colorOf(spun);
    return settle(interaction, { icon: '🎡', title: 'Grand Roulette' }, bet, wins(spun) ? bet * multiplier : 0,
      `You bet on **${number ?? choice}**.\n## ${COLOR_EMOJI[color]} ${spun} ${COLOR_EMOJI[color]}\nThe ball landed on **${color}**.`);
  },
});

export const quickGames = [coinflip, dice, slots, roulette];
