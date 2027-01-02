import { collection } from './connection.ts';
import { nextId } from './counters.ts';

export type ApplicationStatus = 'pending' | 'approved' | 'denied';

export interface Application {
  id: number;
  userId: string;
  game: string;
  experience: string;
}

interface StoredApplication extends Application {
  guildId: string;
  status: ApplicationStatus;
  createdAt: Date;
}

export interface Session {
  id: number;
  guildId: string;
  channelId: string;
  game: string;
  startsAt: number;
  hostId: string;
  started: boolean;
  signups: string[];
}

interface Activity {
  guildId: string;
  userId: string;
  sessionsAttended: number;
}

const applications = () => collection<StoredApplication>('applications');
const sessions = () => collection<Session>('sessions');
const activity = () => collection<Activity>('activity');

export async function addApplication(guildId: string, userId: string, game: string, experience: string): Promise<number> {
  const id = await nextId('applications');
  await applications().insertOne({ id, guildId, userId, game, experience, status: 'pending', createdAt: new Date() });
  return id;
}

export const hasPendingApplication = async (guildId: string, userId: string) =>
  await applications().countDocuments({ guildId, userId, status: 'pending' }, { limit: 1 }) > 0;

export const findApplication = (guildId: string, id: number): Promise<Application | null> =>
  applications().findOne({ guildId, id }, { projection: { _id: 0, id: 1, userId: 1, game: 1, experience: 1 } });

export async function resolveApplication(guildId: string, id: number, status: Exclude<ApplicationStatus, 'pending'>): Promise<boolean> {
  const { modifiedCount } = await applications().updateOne({ guildId, id, status: 'pending' }, { $set: { status } });
  return modifiedCount > 0;
}

export async function addSession(guildId: string, channelId: string, game: string, startsAt: number, hostId: string): Promise<Session> {
  const session: Session = { id: await nextId('sessions'), guildId, channelId, game, startsAt, hostId, started: false, signups: [] };
  await sessions().insertOne({ ...session });
  return session;
}

export const findSession = (guildId: string, id: number) => sessions().findOne({ guildId, id });

export async function toggleSignup(guildId: string, id: number, userId: string): Promise<Session | null> {
  const left = await sessions().findOneAndUpdate(
    { guildId, id, signups: userId }, { $pull: { signups: userId } }, { returnDocument: 'after' });
  return left ?? sessions().findOneAndUpdate({ guildId, id }, { $addToSet: { signups: userId } }, { returnDocument: 'after' });
}

export const claimDueSession = () => sessions().findOneAndUpdate(
  { started: false, startsAt: { $lte: Date.now() } }, { $set: { started: true } }, { returnDocument: 'after' });

export async function recordAttendance(guildId: string, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  await activity().bulkWrite(userIds.map(userId => ({
    updateOne: { filter: { guildId, userId }, update: { $inc: { sessionsAttended: 1 } }, upsert: true },
  })));
}

export async function sessionsAttended(guildId: string, userId: string): Promise<number> {
  const record = await activity().findOne({ guildId, userId });
  return record?.sessionsAttended ?? 0;
}
