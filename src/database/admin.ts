import { all, changed, get, run } from './connection.ts';
import { getAccount } from './economy.ts';

export type RigMode = 'win' | 'lose';
export interface Rig { user: string; mode: RigMode; rounds: number }
export interface AdminLog { id: number; admin: string; action: string; target: string | null; detail: string | null; at: number }

export function adjustBalance(guildId: string, userId: string, delta: number): number {
  getAccount(guildId, userId);
  run('UPDATE economy SET balance = MAX(0, balance + ?) WHERE guild = ? AND user = ?', delta, guildId, userId);
  return getAccount(guildId, userId).balance;
}

export function setBalance(guildId: string, userId: string, amount: number): number {
  getAccount(guildId, userId);
  run('UPDATE economy SET balance = ? WHERE guild = ? AND user = ?', amount, guildId, userId);
  return amount;
}

export function clearCooldowns(guildId: string, userId: string): void {
  getAccount(guildId, userId);
  run('UPDATE economy SET last_daily = 0, last_work = 0 WHERE guild = ? AND user = ?', guildId, userId);
  run('UPDATE rob_state SET last_rob = 0, protected_until = 0 WHERE guild = ? AND user = ?', guildId, userId);
}

export const setRig = (guildId: string, userId: string, mode: RigMode, rounds: number) =>
  run('INSERT OR REPLACE INTO rigs (guild, user, mode, rounds) VALUES (?, ?, ?, ?)', guildId, userId, mode, rounds);
export const clearRig = (guildId: string, userId: string) =>
  changed('DELETE FROM rigs WHERE guild = ? AND user = ?', guildId, userId);
export const getRig = (guildId: string, userId: string) =>
  get<Rig>('SELECT user, mode, rounds FROM rigs WHERE guild = ? AND user = ?', guildId, userId);
export const listRigs = (guildId: string) => all<Rig>('SELECT user, mode, rounds FROM rigs WHERE guild = ? ORDER BY user', guildId);

/** Uses up one rigged round and returns its mode, or null when the player has no rig. */
export function consumeRig(guildId: string, userId: string): RigMode | null {
  const rig = getRig(guildId, userId);
  if (!rig) return null;
  if (rig.rounds <= 1) clearRig(guildId, userId);
  else run('UPDATE rigs SET rounds = rounds - 1 WHERE guild = ? AND user = ?', guildId, userId);
  return rig.mode;
}

export const economyStats = (guildId: string) =>
  get<{ accounts: number; total: number }>(
    'SELECT COUNT(*) AS accounts, COALESCE(SUM(balance), 0) AS total FROM economy WHERE guild = ?', guildId)!;

export const logAdmin = (guildId: string, adminId: string, action: string, targetId: string | null, detail: string | null) =>
  run('INSERT INTO admin_log (guild, admin, action, target, detail, at) VALUES (?, ?, ?, ?, ?, ?)',
    guildId, adminId, action, targetId, detail, Date.now());
export const recentAdminLogs = (guildId: string, limit = 15) =>
  all<AdminLog>('SELECT id, admin, action, target, detail, at FROM admin_log WHERE guild = ? ORDER BY id DESC LIMIT ?', guildId, limit);