import { all, changed, run } from './connection.ts';

export const SEVERITIES = ['warn', 'mute', 'ban'] as const;
export type Severity = typeof SEVERITIES[number];

export interface BlockedWord {
  word: string;
  severity: Severity;
}

export const listBlockedWords = (guildId: string) =>
  all<BlockedWord>('SELECT word, severity FROM automod WHERE guild = ?', guildId);

export function blockWord(guildId: string, word: string, severity: Severity): void {
  run('INSERT OR REPLACE INTO automod (guild, word, severity) VALUES (?, ?, ?)', guildId, word, severity);
}

export const unblockWord = (guildId: string, word: string) =>
  changed('DELETE FROM automod WHERE guild = ? AND word = ?', guildId, word);
