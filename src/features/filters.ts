import { PermissionFlagsBits, type Message } from 'discord.js';
import { getFilterSettings } from '../database/filters.ts';
import { authorMember } from '../utils/helpers.ts';
import { MINUTE, SECOND } from '../utils/time.ts';
import { enforce } from './enforcement.ts';

const LINK_PATTERN = /(?:https?:\/\/|www\.)[^\s<>]+|\b(?:discord\.gg|discord(?:app)?\.com\/invite)\/[^\s<>]+/gi;
const TRAILING_PUNCTUATION = /[)\].,!?;:'"*_~|]+$/;
const SPAM_MEMORY = MINUTE;

interface Sent { at: number; id: string; channelId: string }
const recentMessages = new Map<string, Sent[]>();

setInterval(() => {
  const cutoff = Date.now() - SPAM_MEMORY;
  for (const [key, list] of recentMessages) if ((list.at(-1)?.at ?? 0) < cutoff) recentMessages.delete(key);
}, SPAM_MEMORY).unref();

const spamKey = (message: Message<true>) => `${message.guildId}:${message.author.id}`;

function hostOf(link: string): string | null {
  const cleaned = link.replace(TRAILING_PUNCTUATION, '');
  try {
    return new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function blockedHosts(content: string, allowed: string[]): string[] {
  const links = content.match(LINK_PATTERN);
  if (!links) return [];
  const hosts = links.map(hostOf).filter((host): host is string => host !== null);
  const isAllowed = (host: string) => allowed.some(domain => host === domain || host.endsWith(`.${domain}`));
  return [...new Set(hosts.filter(host => !isAllowed(host)))];
}

function trackSpam(message: Message<true>, windowMs: number): Sent[] {
  const now = Date.now();
  const list = (recentMessages.get(spamKey(message)) ?? []).filter(sent => now - sent.at < windowMs);
  list.push({ at: now, id: message.id, channelId: message.channelId });
  recentMessages.set(spamKey(message), list);
  return list;
}

export async function checkFilters(message: Message<true>, edited = false): Promise<boolean> {
  const settings = await getFilterSettings(message.guildId);
  if (!settings.spamEnabled && !settings.linksEnabled) return false;

  const member = await authorMember(message);
  if (!member || member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  if (settings.linksEnabled) {
    const hosts = blockedHosts(message.content, settings.allowedDomains).join(', ');
    if (hosts) {
      await message.delete().catch(console.error);
      return enforce(message, member, {
        label: 'Link Filter',
        severity: settings.linksAction,
        cause: 'posting a link that is not allowed',
        detail: hosts,
        shown: `||${hosts}||`,
      });
    }
  }

  if (settings.spamEnabled && !edited) {
    const burst = trackSpam(message, settings.spamSeconds * SECOND);
    if (burst.length >= settings.spamLimit) {
      recentMessages.delete(spamKey(message));
      const here = burst.filter(sent => sent.channelId === message.channelId).map(sent => sent.id);
      await message.channel.bulkDelete(here, true).catch(console.error);
      const detail = `${burst.length} messages in ${settings.spamSeconds}s`;
      return enforce(message, member, {
        label: 'Anti-Spam', severity: settings.spamAction, cause: 'spamming', detail, shown: detail,
      });
    }
  }
  return false;
}
