import { PermissionFlagsBits, type GuildMember, type Message } from 'discord.js';
import type { Severity } from '../database/automod.ts';
import { getFilterSettings, listDomains } from '../database/filters.ts';
import { addRecord } from '../database/records.ts';
import { ignore } from '../utils/helpers.ts';
import { logToModChannel } from '../utils/modLog.ts';
import { TEXT_DISPLAY_LIMIT, card } from '../utils/replies.ts';

const MUTE_MINUTES = 10;
const REASON_LIMIT = 400;
const LINK_PATTERN = /(?:https?:\/\/|www\.)[^\s<>]+|\b(?:discord\.gg|discord(?:app)?\.com\/invite)\/[^\s<>]+/gi;
const TRAILING_PUNCTUATION = /[)\].,!?;:'"*_~|]+$/;
const PAST_TENSE: Record<Severity, string> = { warn: 'warned', mute: 'muted', ban: 'banned' };

interface Sent { at: number; id: string; channelId: string }
const recent = new Map<string, Sent[]>();

setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [key, list] of recent) if ((list.at(-1)?.at ?? 0) < cutoff) recent.delete(key);
}, 60_000).unref();

function hostOf(link: string): string | null {
  const cleaned = link.replace(TRAILING_PUNCTUATION, '');
  try {
    return new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function blockedHosts(content: string, guildId: string): string[] {
  const links = content.match(LINK_PATTERN);
  if (!links) return [];
  const allowed = listDomains(guildId);
  const hosts = links.map(hostOf).filter((host): host is string => host !== null);
  return [...new Set(hosts.filter(host => !allowed.some(domain => host === domain || host.endsWith(`.${domain}`))))];
}

function trackSpam(message: Message<true>, windowMs: number): Sent[] {
  const key = `${message.guildId}:${message.author.id}`;
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter(sent => now - sent.at < windowMs);
  list.push({ at: now, id: message.id, channelId: message.channelId });
  recent.set(key, list);
  return list;
}

async function punish(member: GuildMember, severity: Severity, reason: string, cause: string): Promise<boolean> {
  const notice = card([
    '__**You were automodded.**__',
    `OmNi. has automodded and ${PAST_TENSE[severity]} you due to ${cause}.`,
    '',
    '-# **Think this was a mistake — Let the Staff Team know.**',
  ].join('\n'));
  try {
    if (severity === 'ban') {
      await member.send(notice).catch(ignore);
      await member.ban({ reason });
    } else {
      if (severity === 'mute') await member.timeout(MUTE_MINUTES * 60_000, reason);
      await member.send(notice).catch(ignore);
    }
    addRecord(member.guild.id, member.id, severity, reason, member.client.user.id);
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

async function trigger(
  message: Message<true>, member: GuildMember, severity: Severity,
  label: string, cause: string, detail: string, shown = detail,
): Promise<boolean> {
  const punished = await punish(member, severity, `${label}: ${detail}`.slice(0, REASON_LIMIT), cause);
  const action = punished ? severity.charAt(0).toUpperCase() + severity.slice(1) : 'None';
  const summary = [
    `**${label} Triggered by ${message.author}**`,
    `Detected: ${shown}`,
    `Punished: ${punished ? 'Yes' : 'No'}`,
    `Action Taken: ${action}`,
  ].join('\n').slice(0, TEXT_DISPLAY_LIMIT);

  await message.channel.send(card(summary));
  await logToModChannel(message.guild, label, { User: message.author, Action: action, Detected: shown });
  return true;
}

export async function checkFilters(message: Message, edited = false): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const settings = getFilterSettings(message.guildId);
  if (!settings.spam_on && !settings.links_on) return false;

  const member = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member || member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  if (settings.links_on) {
    const hosts = blockedHosts(message.content, message.guildId);
    if (hosts.length) {
      await message.delete().catch(console.error);
      return trigger(message, member, settings.links_action, 'Link Filter', 'posting a link that is not allowed',
        hosts.join(', '), `||${hosts.join(', ')}||`);
    }
  }

  if (settings.spam_on && !edited) {
    const burst = trackSpam(message, settings.spam_seconds * 1000);
    if (burst.length >= settings.spam_limit) {
      recent.delete(`${message.guildId}:${message.author.id}`);
      const here = burst.filter(sent => sent.channelId === message.channelId).map(sent => sent.id);
      await message.channel.bulkDelete(here, true).catch(console.error);
      return trigger(message, member, settings.spam_action, 'Anti-Spam', 'spamming',
        `${burst.length} messages in ${settings.spam_seconds}s`);
    }
  }
  return false;
}