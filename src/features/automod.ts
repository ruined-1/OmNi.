import { PermissionFlagsBits, type Message } from 'discord.js';
import { SEVERITIES, listBlockedWords, type BlockedWord, type Severity } from '../database/automod.ts';
import { authorMember } from '../utils/helpers.ts';
import { enforce } from './enforcement.ts';

export const WILDCARD = '*';
const LETTER_OR_DIGIT = '[\\p{L}\\p{N}]';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildWordPattern(word: string): RegExp {
  const core = escapeRegExp(word.replace(/^\*+|\*+$/g, ''));
  const before = word.startsWith(WILDCARD) ? '' : `(?<!${LETTER_OR_DIGIT})`;
  const after = word.endsWith(WILDCARD) ? '' : `(?!${LETTER_OR_DIGIT})`;
  return new RegExp(before + core + after, 'iu');
}

function harshestSeverity(hits: BlockedWord[]): Severity {
  return SEVERITIES[Math.max(...hits.map(hit => SEVERITIES.indexOf(hit.severity)))] ?? 'warn';
}

export async function checkMessage(message: Message<true>): Promise<boolean> {
  const member = await authorMember(message);
  if (!member || member.permissions.has(PermissionFlagsBits.ManageGuild)) return false;

  const blocked = await listBlockedWords(message.guildId);
  const hits = blocked.filter(entry => buildWordPattern(entry.word).test(message.content));
  if (!hits.length) return false;

  const words = hits.map(hit => hit.word.replaceAll(WILDCARD, '')).join(', ');
  const spoilerSafeWords = words.replaceAll('|', '');
  await message.delete().catch(console.error);
  return enforce(message, member, {
    label: 'Automod',
    severity: harshestSeverity(hits),
    cause: `usage of blacklisted word ||${spoilerSafeWords}||`,
    detail: words,
    shown: `||${spoilerSafeWords}||`,
  });
}
