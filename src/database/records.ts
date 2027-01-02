import { DAY } from '../utils/time.ts';
import { collection } from './connection.ts';
import { nextId } from './counters.ts';

export interface ModRecord {
  id: number;
  type: string;
  reason: string;
}

export interface StoredRecord extends ModRecord {
  guildId: string;
  userId: string;
  moderatorId: string;
  createdAt: Date;
  active: boolean;
}

const INFRACTION = 'infraction';
const STRIKE_EXPIRY_DAYS = 30;
const SUMMARY = { projection: { _id: 0, id: 1, type: 1, reason: 1 } } as const;

const records = () => collection<StoredRecord>('records');

const activeInfractionFilter = (guildId: string, userId: string) => ({
  guildId,
  userId,
  type: INFRACTION,
  active: true,
  createdAt: { $gt: new Date(Date.now() - STRIKE_EXPIRY_DAYS * DAY) },
});

export async function addRecord(guildId: string, userId: string, type: string, reason: string, moderatorId: string): Promise<number> {
  const id = await nextId('records');
  await records().insertOne({ id, guildId, userId, type, reason, moderatorId, createdAt: new Date(), active: true });
  return id;
}

export const activeInfractions = (guildId: string, userId: string): Promise<ModRecord[]> =>
  records().find(activeInfractionFilter(guildId, userId), SUMMARY).sort({ id: -1 }).toArray();

export const countActiveInfractions = (guildId: string, userId: string) =>
  records().countDocuments(activeInfractionFilter(guildId, userId));

export async function pardonInfraction(guildId: string, id: number): Promise<boolean> {
  const { modifiedCount } = await records().updateOne(
    { id, guildId, type: INFRACTION, active: true }, { $set: { active: false } });
  return modifiedCount > 0;
}

export const moderationHistory = (guildId: string, userId: string, limit = 15): Promise<ModRecord[]> =>
  records().find({ guildId, userId, type: { $ne: INFRACTION } }, SUMMARY).sort({ id: -1 }).limit(limit).toArray();

export const findCase = (guildId: string, id: number) => records().findOne({ guildId, id });
