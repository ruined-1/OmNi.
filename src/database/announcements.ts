import { all, changed, get, run } from './connection.ts';

export interface Announcement {
  id: number;
  guild: string;
  channel: string;
  title: string;
  body: string;
  next_at: number;
  repeat_ms: number;
  ping_role: string | null;
}

export const MAX_ANNOUNCEMENTS = 25;

export function addAnnouncement(a: Omit<Announcement, 'id'>): number {
  const { lastInsertRowid } = run(
    'INSERT INTO announcements (guild, channel, title, body, next_at, repeat_ms, ping_role) VALUES (?, ?, ?, ?, ?, ?, ?)',
    a.guild, a.channel, a.title, a.body, a.next_at, a.repeat_ms, a.ping_role);
  return Number(lastInsertRowid);
}

export const countAnnouncements = (guildId: string) =>
  get<{ total: number }>('SELECT COUNT(*) AS total FROM announcements WHERE guild = ?', guildId)?.total ?? 0;
export const listAnnouncements = (guildId: string) =>
  all<Announcement>('SELECT * FROM announcements WHERE guild = ? ORDER BY next_at', guildId);
export const deleteAnnouncement = (guildId: string, id: number) =>
  changed('DELETE FROM announcements WHERE guild = ? AND id = ?', guildId, id);
export const dueAnnouncements = () =>
  all<Announcement>('SELECT * FROM announcements WHERE next_at <= ?', Date.now());
export const rescheduleAnnouncement = (id: number, nextAt: number) =>
  run('UPDATE announcements SET next_at = ? WHERE id = ?', nextAt, id);
export const removeAnnouncement = (id: number) => run('DELETE FROM announcements WHERE id = ?', id);