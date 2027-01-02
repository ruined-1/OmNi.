import { collection } from './connection.ts';

export interface GuildConfig {
  prefix: string;
  logChannel: string | null;
  managerRole: string | null;
  testerRole: string | null;
  helperRole: string | null;
}

export type RoleSetting = 'managerRole' | 'testerRole' | 'helperRole';

type StoredConfig = Partial<GuildConfig> & { guildId: string };

const DEFAULT_CONFIG: GuildConfig = {
  prefix: '?',
  logChannel: null,
  managerRole: null,
  testerRole: null,
  helperRole: null,
};

const configs = () => collection<StoredConfig>('config');
const cache = new Map<string, GuildConfig>();

export async function getGuildConfig(guildId: string): Promise<GuildConfig> {
  const cached = cache.get(guildId);
  if (cached) return cached;

  const stored = await configs().findOne({ guildId }, { projection: { _id: 0, guildId: 0 } });
  const config: GuildConfig = { ...DEFAULT_CONFIG, ...stored };
  cache.set(guildId, config);
  return config;
}

export async function updateGuildConfig(guildId: string, changes: Partial<GuildConfig>): Promise<void> {
  const updates: Partial<GuildConfig> = Object.fromEntries(Object.entries(changes).filter(([, value]) => value));
  if (!Object.keys(updates).length) return;

  await configs().updateOne({ guildId }, { $set: updates }, { upsert: true });
  cache.delete(guildId);
}
