import { ContainerBuilder, MessageFlags, TextDisplayBuilder, type MessageMentionOptions } from 'discord.js';
import type { ReplyPayload, Replyable } from '../types.ts';
import { timestamp } from './time.ts';

export const MESSAGE_LIMIT = 2000;
export const TEXT_DISPLAY_LIMIT = 4000;
export const NO_MENTIONS: MessageMentionOptions = { parse: [] };

export function replyEphemeral(target: Replyable, content: string): Promise<unknown> {
  return target.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: NO_MENTIONS });
}

export function card(content: string) {
  return {
    components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(content))],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: NO_MENTIONS,
  } as const satisfies ReplyPayload;
}

export function infoCard(title: string, fields: Record<string, unknown> = {}, body?: string) {
  const rows = Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => `* **${label}:** ${value}`);
  const text = [`## ${title}`, '', ...rows, ...(body ? ['', body] : [])].join('\n');
  const stamp = `\n\n-# ${timestamp(Date.now(), 'f')}`;
  return card(text.slice(0, TEXT_DISPLAY_LIMIT - stamp.length) + stamp);
}

export const respond = (target: Replyable, title: string, fields: Record<string, unknown> = {}, body?: string) =>
  target.reply(infoCard(title, fields, body));