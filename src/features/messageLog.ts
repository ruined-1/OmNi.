import { EmbedBuilder, type Message, type PartialMessage } from 'discord.js';
import { getFilterSettings } from '../database/filters.ts';

const FIELD_LIMIT = 1000;
const clip = (text: string | null | undefined) => text?.slice(0, FIELD_LIMIT) || '*empty*';

async function send(message: Message | PartialMessage, embed: EmbedBuilder): Promise<void> {
  const { guild } = message;
  if (!guild) return;
  const { messageLog: channelId } = await getFilterSettings(guild.id);
  if (!channelId || channelId === message.channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (channel?.isSendable()) await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(console.error);
}

export async function logDelete(message: Message | PartialMessage): Promise<void> {
  if (message.author?.bot) return;
  const files = message.attachments?.size ? `\n[${message.attachments.size} attachment(s)]` : '';
  await send(message, new EmbedBuilder().setTitle('Message deleted').setTimestamp()
    .setDescription(`**Author:** ${message.author ?? 'Unknown'}\n**Channel:** <#${message.channelId}>\n\n${clip(message.content)}${files}`));
}

export async function logEdit(before: Message | PartialMessage, after: Message | PartialMessage): Promise<void> {
  if (after.author?.bot || before.content === after.content) return;
  await send(after, new EmbedBuilder().setTitle('Message edited').setTimestamp()
    .setDescription(`**Author:** ${after.author ?? 'Unknown'}\n**Channel:** <#${after.channelId}> • [Jump](${after.url})`)
    .addFields({ name: 'Before', value: clip(before.content) }, { name: 'After', value: clip(after.content) }));
}