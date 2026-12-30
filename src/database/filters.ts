import type { SQLInputValue } from 'node:sqlite';
import type { Severity } from './automod.ts';
import { all, changed, get, run } from './connection.ts';

export interface FilterSettings {
  guild: string;
  spam_on: number;
  spam_limit: number;
  spam_seconds: number;
  spam_action: Severity;
  links_on: number;
  links_action: Severity;
  message_log: string | null;
}

const DEFAULTS: Omit<FilterSettings, 'guild'> = {
  spam_on: 0, spam_limit: 10, spam_seconds: 3, spam_action: 'mute',
  links_on: 0, links_action: 'warn', message_log: null,
};

export const getFilterSettings = (guildId: string): FilterSettings =>
  get<FilterSettings>('SELECT * FROM filter_settings WHERE guild = ?', guildId) ?? { guild: guildId, ...DEFAULTS };

export function updateFilterSettings(guildId: string, changes: Partial<Omit<FilterSettings, 'guild'>>): void {
  run('INSERT OR IGNORE INTO filter_settings (guild) VALUES (?)', guildId);
  for (const [column, value] of Object.entries(changes))
    if (value !== undefined) run(`UPDATE filter_settings SET ${column} = ? WHERE guild = ?`, value as SQLInputValue, guildId);
}

export const listDomains = (guildId: string) =>
  all<{ domain: string }>('SELECT domain FROM allowed_domains WHERE guild = ? ORDER BY domain', guildId).map(row => row.domain);

export const allowDomain = (guildId: string, domain: string) =>
  run('INSERT OR IGNORE INTO allowed_domains (guild, domain) VALUES (?, ?)', guildId, domain);

export const removeDomain = (guildId: string, domain: string) =>
  changed('DELETE FROM allowed_domains WHERE guild = ? AND domain = ?', guildId, domain);