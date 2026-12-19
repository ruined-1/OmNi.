import { all, changed, get, run } from './connection.ts';

export interface Tester {
  user: string;
  joined: number | null;
}

export const findTester = (guildId: string, userId: string) =>
  get<Tester>('SELECT user, joined FROM testers WHERE guild = ? AND user = ?', guildId, userId);

export const listTesters = (guildId: string) =>
  all<Tester>('SELECT user, joined FROM testers WHERE guild = ? ORDER BY joined', guildId);

export function addTester(guildId: string, userId: string): void {
  run('INSERT INTO testers (guild, user, joined) VALUES (?, ?, ?)', guildId, userId, Date.now());
}

export const removeTester = (guildId: string, userId: string) =>
  changed('DELETE FROM testers WHERE guild = ? AND user = ?', guildId, userId);
