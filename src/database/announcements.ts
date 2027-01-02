import { collection } from './connection.ts';
import { nextId } from './counters.ts';

export interface Announcement {
  id: number;
  guildId: string;
  channelId: string;
  title: string;
  body: string;
  nextAt: number;
  repeatMs: number;
  pingRole: string | null;
}

export const MAX_ANNOUNCEMENTS = 25;

const announcements = () => collection<Announcement>('announcements');

export async function addAnnouncement(announcement: Omit<Announcement, 'id'>): Promise<number> {
  const id = await nextId('announcements');
  await announcements().insertOne({ id, ...announcement });
  return id;
}

export const countAnnouncements = (guildId: string) => announcements().countDocuments({ guildId });

export const listAnnouncements = (guildId: string) => announcements().find({ guildId }).sort({ nextAt: 1 }).toArray();

export async function deleteAnnouncement(guildId: string, id: number): Promise<boolean> {
  const { deletedCount } = await announcements().deleteOne({ guildId, id });
  return deletedCount > 0;
}

export const dueAnnouncements = () => announcements().find({ nextAt: { $lte: Date.now() } }).toArray();

export async function advanceAnnouncement({ id, nextAt }: Announcement, followingAt: number | null): Promise<boolean> {
  const claim = { id, nextAt };
  if (followingAt === null) return (await announcements().deleteOne(claim)).deletedCount > 0;
  return (await announcements().updateOne(claim, { $set: { nextAt: followingAt } })).modifiedCount > 0;
}
