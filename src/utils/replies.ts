import { ContainerBuilder, MessageFlags, TextDisplayBuilder, type MessageMentionOptions } from 'discord.js';
import type { ReplyPayload, Replyable } from '../types.ts';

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
