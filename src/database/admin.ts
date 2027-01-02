import { collection } from './connection.ts';
import { nextId } from './counters.ts';
import { accounts, getAccount, robStates } from './economy.ts';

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

const rigs = () => collection<StoredRig>('rigs');
const adminLogs = () => collection<StoredAdminLog>('adminLog');
const RIG_FIELDS = { projection: { _id: 0, userId: 1, mode: 1, rounds: 1 } } as const;

export async function adjustBalance(guildId: string, userId: string, delta: number): Promise<number> {
  await getAccount(guildId, userId);
  const account = await accounts().findOneAndUpdate(
    { guildId, userId },
    [{ $set: { balance: { $max: [0, { $add: ['$balance', delta] }] } } }],
    { returnDocument: 'after' });
  return account?.balance ?? 0;
}

export async function setBalance(guildId: string, userId: string, amount: number): Promise<number> {
  await getAccount(guildId, userId);
  await accounts().updateOne({ guildId, userId }, { $set: { balance: amount } });
  return amount;
}

export async function clearCooldowns(guildId: string, userId: string): Promise<void> {
  await getAccount(guildId, userId);
  await accounts().updateOne({ guildId, userId }, { $set: { lastDaily: 0, lastWork: 0 } });
  await robStates().updateOne({ guildId, userId }, { $set: { lastRob: 0, protectedUntil: 0 } });
}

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

export async function economyStats(guildId: string): Promise<{ accounts: number; total: number }> {
  const [stats] = await accounts().aggregate<{ accounts: number; total: number }>([
    { $match: { guildId } },
    { $group: { _id: null, accounts: { $sum: 1 }, total: { $sum: '$balance' } } },
    { $project: { _id: 0, accounts: 1, total: 1 } },
  ]).toArray();
  return stats ?? { accounts: 0, total: 0 };
}

export async function logAdmin(guildId: string, adminId: string, action: string, targetId: string | null, detail: string | null): Promise<void> {
  await adminLogs().insertOne({ id: await nextId('adminLog'), guildId, adminId, action, targetId, detail, createdAt: new Date() });
}

export const recentAdminLogs = (guildId: string, limit = 15): Promise<AdminLog[]> =>
  adminLogs().find({ guildId }, { projection: { _id: 0, guildId: 0 } }).sort({ id: -1 }).limit(limit).toArray();
