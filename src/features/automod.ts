import { PermissionFlagsBits, type GuildMember, type Message } from 'discord.js';
import { SEVERITIES, listBlockedWords, type BlockedWord, type Severity } from '../database/automod.ts';
import { addRecord } from '../database/records.ts';
import { ignore } from '../utils/helpers.ts';
import { logToModChannel } from '../utils/modLog.ts';
import { TEXT_DISPLAY_LIMIT, card } from '../utils/replies.ts';

export const WILDCARD = '*';
const MUTE_MINUTES = 10;
const REASON_LIMIT = 400;
const LETTER_OR_DIGIT = '[\\p{L}\\p{N}]';
const PAST_TENSE: Record<Severity, string> = { warn: 'warned', mute: 'muted', ban: 'banned' };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function buildWordPattern(word: string): RegExp {
  const core = escapeRegExp(word.replace(/^\*+|\*+$/g, ''));
  const before = word.startsWith(WILDCARD) ? '' : `(?<!${LETTER_OR_DIGIT})`;
  const after = word.endsWith(WILDCARD) ? '' : `(?!${LETTER_OR_DIGIT})`;
  return new RegExp(before + core + after, 'iu');
}

function harshestSeverity(hits: BlockedWord[]): Severity {
  return SEVERITIES[Math.max(...hits.map(hit => SEVERITIES.indexOf(hit.severity)))] ?? 'warn';
}

function userNotice(severity: Severity, wordList: string): string {
  return [
    '__**You were automodded.**__',
    `OmNi. has automodded and ${PAST_TENSE[severity]} you due to usage of blacklisted word ||${wordList}||.`,
    '',
    '-# **Think this was a mistake — Let the Staff Team know.**',
  ].join('\n');
}

async function punish(member: GuildMember, severity: Severity, reason: string, notice: string): Promise<void> {
  const notify = () => member.send(card(notice)).catch(ignore);
  if (severity === 'ban') {
    await notify();
    await member.ban({ reason });
    return;
  }
  if (severity === 'mute') await member.timeout(MUTE_MINUTES * 60_000, reason);
  await notify();
}

export async function checkMessage(message: Message): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const member = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member || member.permissions.has(PermissionFlagsBits.ManageGuild)) return false;

  const hits = (await listBlockedWords(message.guildId)).filter(entry => buildWordPattern(entry.word).test(message.content));
  if (!hits.length) return false;

  const severity = harshestSeverity(hits);
  const words = hits.map(hit => hit.word.replaceAll(WILDCARD, '')).join(', ');
  const spoilerSafeWords = words.replaceAll('|', '');
  const reason = `Automod: ${words}`.slice(0, REASON_LIMIT);
  await message.delete().catch(console.error);

  let punished = true;
  try {
    await punish(member, severity, reason, userNotice(severity, spoilerSafeWords));
    await addRecord(message.guildId, member.id, severity, reason, message.client.user.id);
  } catch (err) {
    console.error(err);
    punished = false;
  }

  const actionTaken = punished ? capitalize(severity) : 'None';
  const summary = [
    `**Automod Triggered by ${message.author}**`,
    `Automodded: ||${spoilerSafeWords}||`,
    `Punished: ${punished ? 'Yes' : 'No'}`,
    `Action Taken: ${actionTaken}`,
  ].join('\n').slice(0, TEXT_DISPLAY_LIMIT);

  await message.channel.send(card(summary));
  await logToModChannel(message.guild, 'Automod', { User: message.author, Action: actionTaken, Reason: `||${reason}||` });
  return true;
}
