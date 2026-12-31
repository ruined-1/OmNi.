import { STARTING_BALANCE } from '../utils/economy.ts';
import { all, changed, get, run } from './connection.ts';

export interface Account {
  balance: number;
  last_daily: number;
  last_work: number;
  streak: number;
}

export function getAccount(guildId: string, userId: string): Account {
  run('INSERT OR IGNORE INTO economy (guild, user, balance) VALUES (?, ?, ?)', guildId, userId, STARTING_BALANCE);
  return get<Account>(
    'SELECT balance, last_daily, last_work, streak FROM economy WHERE guild = ? AND user = ?', guildId, userId)!;
}

export function claimDaily(guildId: string, userId: string, reward: number, streak: number, now: number): number {
  getAccount(guildId, userId);
  run('UPDATE economy SET balance = balance + ?, streak = ?, last_daily = ? WHERE guild = ? AND user = ?',
    reward, streak, now, guildId, userId);
  return getAccount(guildId, userId).balance;
}

export function claimWork(guildId: string, userId: string, pay: number, now: number): number {
  getAccount(guildId, userId);
  run('UPDATE economy SET balance = balance + ?, last_work = ? WHERE guild = ? AND user = ?', pay, now, guildId, userId);
  return getAccount(guildId, userId).balance;
}

// Moves coins between two accounts
export function transfer(guildId: string, fromId: string, toId: string, amount: number): boolean {
  getAccount(guildId, fromId);
  getAccount(guildId, toId);
  run('BEGIN');
  try {
    const taken = changed('UPDATE economy SET balance = balance - ? WHERE guild = ? AND user = ? AND balance >= ?',
      amount, guildId, fromId, amount);
    if (taken) run('UPDATE economy SET balance = balance + ? WHERE guild = ? AND user = ?', amount, guildId, toId);
    run(taken ? 'COMMIT' : 'ROLLBACK');
    return taken;
  } catch (err) {
    run('ROLLBACK');
    throw err;
  }
}

export const rankOf = (guildId: string, balance: number) =>
  get<{ rank: number }>('SELECT COUNT(*) + 1 AS rank FROM economy WHERE guild = ? AND balance > ?', guildId, balance)?.rank ?? 1;

export const topBalances = (guildId: string, limit = 10) =>
  all<{ user: string; balance: number }>(
    'SELECT user, balance FROM economy WHERE guild = ? ORDER BY balance DESC LIMIT ?', guildId, limit);

// Takes the bet and adds the winnings in one step. Returns the new balance, null if the player cannot afford it
export function settleBet(guildId: string, userId: string, bet: number, returned: number): number | null {
  getAccount(guildId, userId);
  const ok = changed(
    'UPDATE economy SET balance = balance - ? + ? WHERE guild = ? AND user = ? AND balance >= ?',
    bet, returned, guildId, userId, bet);
  return ok ? getAccount(guildId, userId).balance : null;
}

export const takeBet = (guildId: string, userId: string, bet: number) => settleBet(guildId, userId, bet, 0) !== null;

export function payout(guildId: string, userId: string, amount: number): number {
  getAccount(guildId, userId);
  run('UPDATE economy SET balance = balance + ? WHERE guild = ? AND user = ?', amount, guildId, userId);
  return getAccount(guildId, userId).balance;
}

export const getRobState = (guildId: string, userId: string) =>
  get<{ last_rob: number; protected_until: number }>(
    'SELECT last_rob, protected_until FROM rob_state WHERE guild = ? AND user = ?', guildId, userId)
  ?? { last_rob: 0, protected_until: 0 };

export const setRobCooldown = (guildId: string, userId: string, at: number) =>
  run('INSERT INTO rob_state (guild, user, last_rob) VALUES (?, ?, ?) ON CONFLICT(guild, user) DO UPDATE SET last_rob = excluded.last_rob',
    guildId, userId, at);

export const protectUser = (guildId: string, userId: string, until: number) =>
  run('INSERT INTO rob_state (guild, user, protected_until) VALUES (?, ?, ?) ON CONFLICT(guild, user) DO UPDATE SET protected_until = excluded.protected_until',
    guildId, userId, until);