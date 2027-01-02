import { collection } from './connection.ts';

export const SEVERITIES = ['warn', 'mute', 'ban'] as const;
export type Severity = typeof SEVERITIES[number];

export interface BlockedWord {
  word: string;
  severity: Severity;
}

export interface StoredBlockedWord extends BlockedWord {
  guildId: string;
}

const blockedWords = () => collection<StoredBlockedWord>('automod');
const cache = new Map<string, BlockedWord[]>();

export async function listBlockedWords(guildId: string): Promise<BlockedWord[]> {
  const cached = cache.get(guildId);
  if (cached) return cached;

  const words = await blockedWords().find({ guildId }, { projection: { _id: 0, word: 1, severity: 1 } }).toArray();
  cache.set(guildId, words);
  return words;
}

export async function blockWord(guildId: string, word: string, severity: Severity): Promise<void> {
  await blockedWords().updateOne({ guildId, word }, { $set: { severity } }, { upsert: true });
  cache.delete(guildId);
}

export async function unblockWord(guildId: string, word: string): Promise<boolean> {
  const { deletedCount } = await blockedWords().deleteOne({ guildId, word });
  cache.delete(guildId);
  return deletedCount > 0;
}
