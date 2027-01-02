import type { Severity } from './automod.ts';
import { collection } from './connection.ts';

export interface FilterSettings {
  spamEnabled: boolean;
  spamLimit: number;
  spamSeconds: number;
  spamAction: Severity;
  linksEnabled: boolean;
  linksAction: Severity;
  messageLog: string | null;
  allowedDomains: string[];
}

export type FilterChanges = Partial<Omit<FilterSettings, 'allowedDomains'>>;

type StoredFilters = Partial<FilterSettings> & { guildId: string };

const DEFAULT_SETTINGS: FilterSettings = {
  spamEnabled: false,
  spamLimit: 10,
  spamSeconds: 3,
  spamAction: 'mute',
  linksEnabled: false,
  linksAction: 'warn',
  messageLog: null,
  allowedDomains: [],
};

const filters = () => collection<StoredFilters>('filters');
const cache = new Map<string, FilterSettings>();

export async function getFilterSettings(guildId: string): Promise<FilterSettings> {
  const cached = cache.get(guildId);
  if (cached) return cached;

  const stored = await filters().findOne({ guildId }, { projection: { _id: 0, guildId: 0 } });
  const settings: FilterSettings = { ...DEFAULT_SETTINGS, ...stored };
  settings.allowedDomains = [...settings.allowedDomains].sort();
  cache.set(guildId, settings);
  return settings;
}

async function updateFilters(guildId: string, update: object): Promise<number> {
  const { modifiedCount, upsertedCount } = await filters().updateOne({ guildId }, update, { upsert: true });
  cache.delete(guildId);
  return modifiedCount + upsertedCount;
}

export async function updateFilterSettings(guildId: string, changes: FilterChanges): Promise<void> {
  const updates = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  if (Object.keys(updates).length) await updateFilters(guildId, { $set: updates });
}

export const listDomains = async (guildId: string) => (await getFilterSettings(guildId)).allowedDomains;

export async function allowDomain(guildId: string, domain: string): Promise<void> {
  await updateFilters(guildId, { $addToSet: { allowedDomains: domain } });
}

export async function removeDomain(guildId: string, domain: string): Promise<boolean> {
  const { modifiedCount } = await filters().updateOne({ guildId }, { $pull: { allowedDomains: domain } });
  cache.delete(guildId);
  return modifiedCount > 0;
}
