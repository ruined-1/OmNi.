import { get, run } from './connection.ts';

export interface GuildConfig {
  guild: string;
  prefix: string;
  log_channel: string | null;
  manager_role: string | null;
  tester_role: string | null;
  helper_role: string | null;
}

export type ConfigColumn = Exclude<keyof GuildConfig, 'guild'>;
export type RoleColumn = 'manager_role' | 'tester_role' | 'helper_role';

export function getGuildConfig(guildId: string): GuildConfig {
  run('INSERT OR IGNORE INTO config (guild) VALUES (?)', guildId);
  return get<GuildConfig>('SELECT * FROM config WHERE guild = ?', guildId)!;
}

export function updateGuildConfig(guildId: string, column: ConfigColumn, value: string): void {
  getGuildConfig(guildId);
  run(`UPDATE config SET ${column} = ? WHERE guild = ?`, value, guildId);
}
