import { collection } from './connection.ts';
import { nextId } from './counters.ts';

export type RigMode = 'win' | 'lose';

export interface Rig {
  userId: string;
  mode: RigMode;
  rounds: number;
}

export interface AdminLog {
  id: number;
  adminId: string;
  action: string;
  targetId: string | null;
  detail: string | null;
  createdAt: Date;
}

type StoredRig = Rig & { guildId: string };
type StoredAdminLog = AdminLog & { guildId: string };

const RIG_FIELDS = { projection: { _id: 0, userId: 1, mode: 1, rounds: 1 } } as const;

const rigs = () => collection<StoredRig>('rigs');
const adminLogs = () => collection<StoredAdminLog>('adminLog');

export async function setRig(guildId: string, userId: string, mode: RigMode, rounds: number): Promise<void> {
  await rigs().replaceOne({ guildId, userId }, { guildId, userId, mode, rounds }, { upsert: true });
}

export async function clearRig(guildId: string, userId: string): Promise<boolean> {
  const { deletedCount } = await rigs().deleteOne({ guildId, userId });
  return deletedCount > 0;
}

export const getRig = (guildId: string, userId: string): Promise<Rig | null> =>
  rigs().findOne({ guildId, userId }, RIG_FIELDS);

export const listRigs = (guildId: string): Promise<Rig[]> =>
  rigs().find({ guildId }, RIG_FIELDS).sort({ userId: 1 }).toArray();

export async function consumeRig(guildId: string, userId: string): Promise<RigMode | null> {
  const rig = await rigs().findOneAndUpdate(
    { guildId, userId, rounds: { $gt: 0 } }, { $inc: { rounds: -1 } }, { returnDocument: 'before' });
  if (!rig) return null;
  if (rig.rounds <= 1) await rigs().deleteOne({ guildId, userId, rounds: { $lte: 0 } });
  return rig.mode;
}

export async function logAdmin(guildId: string, adminId: string, action: string, targetId: string | null, detail: string | null): Promise<void> {
  await adminLogs().insertOne({ id: await nextId('adminLog'), guildId, adminId, action, targetId, detail, createdAt: new Date() });
}

export const recentAdminLogs = (guildId: string, limit = 15): Promise<AdminLog[]> =>
  adminLogs().find({ guildId }, { projection: { _id: 0, guildId: 0 } }).sort({ id: -1 }).limit(limit).toArray();
