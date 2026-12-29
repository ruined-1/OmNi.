import { all, changed, get, run } from './connection.ts';

export interface Application { id: number; user: string; game: string; experience: string }
export interface Session { id: number; guild: string; channel: string; game: string; starts: number; host: string; notified: number }

export function addApplication(guildId: string, userId: string, game: string, experience: string): number {
  const { lastInsertRowid } = run(
    'INSERT INTO applications (guild, user, game, experience, at) VALUES (?, ?, ?, ?, ?)',
    guildId, userId, game, experience, Date.now());
  return Number(lastInsertRowid);
}
export const hasPendingApplication = (guildId: string, userId: string) =>
  get('SELECT 1 FROM applications WHERE guild = ? AND user = ? AND status = ?', guildId, userId, 'pending') !== undefined;
export const findApplication = (guildId: string, id: number) =>
  get<Application>('SELECT id, user, game, experience FROM applications WHERE guild = ? AND id = ?', guildId, id);
export const resolveApplication = (guildId: string, id: number, status: 'approved' | 'denied') =>
  changed("UPDATE applications SET status = ? WHERE guild = ? AND id = ? AND status = 'pending'", status, guildId, id);

export function addSession(guildId: string, channelId: string, game: string, starts: number, host: string): number {
  const { lastInsertRowid } = run(
    'INSERT INTO sessions (guild, channel, game, starts, host) VALUES (?, ?, ?, ?, ?)',
    guildId, channelId, game, starts, host);
  return Number(lastInsertRowid);
}
export const findSession = (guildId: string, id: number) =>
  get<Session>('SELECT * FROM sessions WHERE guild = ? AND id = ?', guildId, id);
export const sessionSignups = (id: number) =>
  all<{ user: string }>('SELECT user FROM session_signups WHERE session = ?', id).map(row => row.user);
export function toggleSignup(id: number, userId: string): boolean {
  if (changed('DELETE FROM session_signups WHERE session = ? AND user = ?', id, userId)) return false;
  run('INSERT INTO session_signups (session, user) VALUES (?, ?)', id, userId);
  return true;
}
export const dueSessions = () => all<Session>('SELECT * FROM sessions WHERE notified = 0 AND starts <= ?', Date.now());
export const markStarted = (id: number) => run('UPDATE sessions SET notified = 1 WHERE id = ?', id);

export function recordAttendance(guildId: string, users: string[]): void {
  for (const user of users)
    run('INSERT INTO activity (guild, user, sessions) VALUES (?, ?, 1) ON CONFLICT(guild, user) DO UPDATE SET sessions = sessions + 1', guildId, user);
}
export const sessionsAttended = (guildId: string, userId: string) =>
  get<{ sessions: number }>('SELECT sessions FROM activity WHERE guild = ? AND user = ?', guildId, userId)?.sessions ?? 0;