const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const CURRENCY = { name: 'tickets', symbol: '🎫' };
export const STARTING_BALANCE = 100;
export const MAX_PAY = 1_000_000_000;

export const DAILY = {
  reward: 500,
  streakBonus: 50,          // extra per streak day
  maxBonusDays: 10,         // bonus stops growing after this many days
  cooldownMs: 24 * HOUR,    // can claim again after 24 hours
  streakWindowMs: 48 * HOUR // claim within 48 hours to keep the streak
};

export const WORK = { min: 50, max: 200, cooldownMs: HOUR };

export const money = (amount: number) => `${CURRENCY.symbol} ${amount.toLocaleString('en-US')}`;
export const when = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;
export const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
export const GAMBLING = { minBet: 10, maxBet: 100_000 };
export const pick = <T>(items: readonly T[]): T => items[randomInt(0, items.length - 1)]!;

export const ROB = {
  cooldownMs: HOUR,
  protectionMs: 2 * HOUR,   // shield for a victim after being robbed
  successChance: 0.45,
  minRobberBalance: 100,    // you need this much to risk a fine
  minVictimBalance: 200,    // poorer members are not worth robbing
  stealShare: [0.1, 0.3] as const,
  fineShare: [0.1, 0.25] as const,
  maxAmount: 50_000,
};

const TIERS = [
  [0, '🪹 Pocket Lint'], [100, '🥉 Saver'], [1_000, '🥈 Comfortable'],
  [10_000, '🥇 Wealthy'], [100_000, '💎 Tycoon'], [1_000_000, '👑 Mogul'],
] as const;

export const tierOf = (balance: number): string =>
  [...TIERS].reverse().find(([min]) => balance >= min)?.[1] ?? TIERS[0][1];

export function bar(value: number, max: number, length = 10): string {
  const filled = Math.round((Math.min(value, max) / max) * length);
  return '▰'.repeat(filled) + '▱'.repeat(length - filled);
}