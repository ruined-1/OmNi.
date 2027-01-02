import { EmbedBuilder, type Guild } from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import { TEXT_DISPLAY_LIMIT } from './replies.ts';

export async function logToModChannel(guild: Guild, title: string, fields: Record<string, { toString(): string }>): Promise<void> {
  const { logChannel: channelId } = await getGuildConfig(guild.id);
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) return;

  const description = Object.entries(fields)
    .map(([name, value]) => `**${name}:** ${value}`)
    .join('\n')
    .slice(0, TEXT_DISPLAY_LIMIT);
  await channel.send({ embeds: [new EmbedBuilder().setTitle(title).setTimestamp().setDescription(description)] })
    .catch(console.error);
}
