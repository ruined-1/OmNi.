import type { Filter } from 'mongodb';
import { STARTING_BALANCE } from '../utils/economy.ts';
import { collection } from './connection.ts';

export interface Account {
  balance: number;
  lastDaily: number;
  lastWork: number;
  streak: number;
}

export interface StoredAccount extends Account {
  guildId: string;
  userId: string;
}

export interface RobState {
  lastRob: number;
  protectedUntil: number;
}

interface StoredRobState extends RobState {
  guildId: string;
  userId: string;
}

interface BalanceUpdate {
  $inc: { balance: number };
  $set?: Partial<Account>;
}

const NEW_ACCOUNT: Account = { balance: STARTING_BALANCE, lastDaily: 0, lastWork: 0, streak: 0 };
const NO_ROBBERIES: RobState = { lastRob: 0, protectedUntil: 0 };
const ACCOUNT_FIELDS = { projection: { _id: 0, balance: 1, lastDaily: 1, lastWork: 1, streak: 1 } } as const;

const accounts = () => collection<StoredAccount>('economy');
const robStates = () => collection<StoredRobState>('robState');

export async function getAccount(guildId: string, userId: string): Promise<Account> {
  const account = await accounts().findOneAndUpdate(
    { guildId, userId }, { $setOnInsert: NEW_ACCOUNT }, { upsert: true, returnDocument: 'after', ...ACCOUNT_FIELDS });
  return account ?? { ...NEW_ACCOUNT };
}

async function updateBalance(guildId: string, userId: string, condition: Filter<StoredAccount>, update: BalanceUpdate) {
  await getAccount(guildId, userId);
  const account = await accounts().findOneAndUpdate(
    { guildId, userId, ...condition }, update, { returnDocument: 'after', ...ACCOUNT_FIELDS });
  return account?.balance ?? null;
}

export const claimDaily = (guildId: string, userId: string, previous: number, reward: number, streak: number, now: number) =>
  updateBalance(guildId, userId, { lastDaily: previous }, { $inc: { balance: reward }, $set: { streak, lastDaily: now } });

export const claimWork = (guildId: string, userId: string, previous: number, pay: number, now: number) =>
  updateBalance(guildId, userId, { lastWork: previous }, { $inc: { balance: pay }, $set: { lastWork: now } });

export const settleBet = (guildId: string, userId: string, bet: number, returned: number) =>
  updateBalance(guildId, userId, { balance: { $gte: bet } }, { $inc: { balance: returned - bet } });

export const takeBet = async (guildId: string, userId: string, bet: number) =>
  await settleBet(guildId, userId, bet, 0) !== null;

export async function payout(guildId: string, userId: string, amount: number): Promise<number> {
  return await updateBalance(guildId, userId, {}, { $inc: { balance: amount } }) ?? amount;
}

export async function transfer(guildId: string, fromId: string, toId: string, amount: number): Promise<number | null> {
  await getAccount(guildId, toId);
  const remaining = await settleBet(guildId, fromId, amount, 0);
  if (remaining !== null) await accounts().updateOne({ guildId, userId: toId }, { $inc: { balance: amount } });
  return remaining;
}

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

export const rankOf = async (guildId: string, balance: number) =>
  await accounts().countDocuments({ guildId, balance: { $gt: balance } }) + 1;

export const topBalances = (guildId: string, limit = 10) =>
  accounts().find({ guildId }, { projection: { _id: 0, userId: 1, balance: 1 } }).sort({ balance: -1 }).limit(limit).toArray();

export async function economyStats(guildId: string): Promise<{ accounts: number; total: number }> {
  const [stats] = await accounts().aggregate<{ accounts: number; total: number }>([
    { $match: { guildId } },
    { $group: { _id: null, accounts: { $sum: 1 }, total: { $sum: '$balance' } } },
    { $project: { _id: 0, accounts: 1, total: 1 } },
  ]).toArray();
  return stats ?? { accounts: 0, total: 0 };
}

export async function getRobState(guildId: string, userId: string): Promise<RobState> {
  const state = await robStates().findOne({ guildId, userId }, { projection: { _id: 0, lastRob: 1, protectedUntil: 1 } });
  return { ...NO_ROBBERIES, ...state };
}

export async function claimRobAttempt(guildId: string, userId: string, previous: number, now: number): Promise<boolean> {
  await robStates().updateOne({ guildId, userId }, { $setOnInsert: NO_ROBBERIES }, { upsert: true });
  const { modifiedCount } = await robStates().updateOne({ guildId, userId, lastRob: previous }, { $set: { lastRob: now } });
  return modifiedCount > 0;
}

export async function protectUser(guildId: string, userId: string, until: number): Promise<void> {
  await robStates().updateOne(
    { guildId, userId }, { $set: { protectedUntil: until }, $setOnInsert: { lastRob: 0 } }, { upsert: true });
}

export async function clearCooldowns(guildId: string, userId: string): Promise<void> {
  await getAccount(guildId, userId);
  await accounts().updateOne({ guildId, userId }, { $set: { lastDaily: 0, lastWork: 0 } });
  await robStates().updateOne({ guildId, userId }, { $set: { lastRob: 0, protectedUntil: 0 } });
}
