import { EmbedBuilder, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { config, run } from './db.js';

export const reply = (i, content) =>
  i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// Server managers always pass; otherwise the configured role is required.
export const hasRole = (i, key) =>
  i.memberPermissions.has(P.ManageGuild) || i.member.roles.cache.has(config(i.guildId)[key]);

export async function log(guild, title, fields) {
  const id = config(guild.id).log_channel;
  if (!id) return;
  const channel = await guild.channels.fetch(id).catch(() => null);
  const embed = new EmbedBuilder().setTitle(title).setTimestamp()
    .setDescription(Object.entries(fields).map(([k, v]) => `**${k}:** ${v}`).join('\n').slice(0, 4000));
  await channel?.send({ embeds: [embed] }).catch(console.error);
}

export const addRecord = (guild, user, type, reason, mod) =>
  run('INSERT INTO records (guild, user, type, reason, mod, at) VALUES (?,?,?,?,?,?)',
    guild, user, type, reason, mod, Date.now()).lastInsertRowid;
