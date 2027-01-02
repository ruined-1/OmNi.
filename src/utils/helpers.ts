import type { GuildMember, Message } from 'discord.js';

export const describeError = (err: unknown) => (err instanceof Error ? err.message : String(err));
export const ignore = () => {};

export async function authorMember(message: Message<true>): Promise<GuildMember | null> {
  return message.member ?? message.guild.members.fetch(message.author.id).catch(() => null);
}
