import { MongoClient, type Db, type Document, type IndexDescription } from 'mongodb';
import { env } from '../env.ts';

export type CollectionName =
  | 'config' | 'testers' | 'records' | 'tags' | 'automod' | 'counters' | 'applications' | 'sessions'
  | 'activity' | 'filters' | 'announcements' | 'economy' | 'robState' | 'rigs' | 'adminLog';

const byGuildUser = { key: { guildId: 1, userId: 1 }, unique: true };
const byId = { key: { id: 1 }, unique: true };

const INDEXES: Record<CollectionName, IndexDescription[]> = {
  config: [{ key: { guildId: 1 }, unique: true }],
  testers: [byGuildUser],
  records: [byId, { key: { guildId: 1, userId: 1, type: 1 } }],
  tags: [{ key: { guildId: 1, keyword: 1 }, unique: true }, { key: { guildId: 1, aliases: 1 } }],
  automod: [{ key: { guildId: 1, word: 1 }, unique: true }],
  counters: [],
  applications: [byId, { key: { guildId: 1, userId: 1, status: 1 } }],
  sessions: [byId, { key: { started: 1, startsAt: 1 } }],
  activity: [byGuildUser],
  filters: [{ key: { guildId: 1 }, unique: true }],
  announcements: [byId, { key: { nextAt: 1 } }, { key: { guildId: 1 } }],
  economy: [byGuildUser, { key: { guildId: 1, balance: -1 } }],
  robState: [byGuildUser],
  rigs: [byGuildUser],
  adminLog: [byId, { key: { guildId: 1, id: -1 } }],
};

let client: MongoClient | undefined;
let database: Db | undefined;

export async function connectDatabase(): Promise<void> {
  client = await MongoClient.connect(env.mongoUri);
  const db = client.db(env.mongoDatabase);
  await Promise.all(Object.entries(INDEXES)
    .filter(([, indexes]) => indexes.length)
    .map(([name, indexes]) => db.collection(name).createIndexes(indexes)));
  database = db;
}

export async function closeDatabase(): Promise<void> {
  await client?.close();
  client = database = undefined;
}

export function collection<T extends Document>(name: CollectionName) {
  if (!database) throw new Error('Database is not connected');
  return database.collection<T>(name);
}
