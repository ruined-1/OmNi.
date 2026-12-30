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