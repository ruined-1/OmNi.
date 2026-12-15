import { SlashCommandBuilder as S, PermissionFlagsBits as P, ModalBuilder, TextInputBuilder,
  TextInputStyle, ActionRowBuilder, EmbedBuilder } from 'discord.js';
import { config, get, all, run } from './db.js';
import { reply, hasRole } from './util.js';

const find = (guild, key) => get('SELECT data FROM tags WHERE guild=? AND keyword=?', guild, key);
const keyOpt = o => o.setName('keyword').setDescription('Keyword').setRequired(true).setMaxLength(32);
const getKey = i => i.options.getString('keyword').trim().toLowerCase();
const helper = fn => i => hasRole(i, 'helper_role') ? fn(i) : reply(i, 'Helper staff only.');

const fields = [
  ['title', 'Title', 256, false], ['description', 'Description', 4000, true],
  ['color', 'Hex color, e.g. #5865F2', 7, false], ['image', 'Image URL (https)', 500, false],
  ['footer', 'Footer', 200, false],
];

function modal(key, old = {}) {
  return new ModalBuilder().setCustomId(`tag:${key}`).setTitle(`Embed: ${key}`.slice(0, 45))
    .addComponents(fields.map(([id, label, max, required]) => {
      const input = new TextInputBuilder().setCustomId(id).setLabel(label).setMaxLength(max)
        .setRequired(required)
        .setStyle(id === 'description' ? TextInputStyle.Paragraph : TextInputStyle.Short);
      if (old[id]) input.setValue(old[id]);
      return new ActionRowBuilder().addComponents(input);
    }));
}

export async function saveTag(i) {
  if (!hasRole(i, 'helper_role')) return reply(i, 'Helper staff only.');
  const key = i.customId.slice(4);
  const data = Object.fromEntries(fields.map(([id]) => [id, i.fields.getTextInputValue(id).trim()]));
  if (!data.description) return reply(i, 'Description cannot be blank.');
  if (data.color && !/^#[0-9a-f]{6}$/i.test(data.color)) return reply(i, 'Color must look like #5865F2.');
  if (data.image && !(data.image.startsWith('https://') && URL.canParse(data.image)))
    return reply(i, 'Image must be a valid https URL.');
  run('INSERT OR REPLACE INTO tags VALUES (?,?,?)', i.guildId, key, JSON.stringify(data));
  return reply(i, `Saved. Try \`${config(i.guildId).prefix}${key}\``);
}

export async function onMessage(msg) {
  if (msg.author.bot || !msg.guildId) return;
  const { prefix } = config(msg.guildId);
  if (!msg.content.startsWith(prefix)) return;
  const tag = find(msg.guildId, msg.content.slice(prefix.length).trim().toLowerCase());
  if (!tag) return;
  const d = JSON.parse(tag.data);
  const embed = new EmbedBuilder().setDescription(d.description).setColor(d.color || '#5865F2');
  if (d.title) embed.setTitle(d.title);
  if (d.image) embed.setImage(d.image);
  if (d.footer) embed.setFooter({ text: d.footer });
  await msg.channel.send({ embeds: [embed] });
}

export default [
  {
    data: new S().setName('tag-set').setDescription('Create or edit a keyword embed').addStringOption(keyOpt),
    run: helper(i => {
      const key = getKey(i);
      if (!/^[a-z0-9_-]+$/.test(key)) return reply(i, 'Use letters, numbers, - or _ only.');
      const old = find(i.guildId, key);
      return i.showModal(modal(key, old && JSON.parse(old.data)));
    }),
  },
  {
    data: new S().setName('tag-delete').setDescription('Delete a keyword').addStringOption(keyOpt),
    run: helper(i => reply(i,
      run('DELETE FROM tags WHERE guild=? AND keyword=?', i.guildId, getKey(i)).changes
        ? 'Deleted.' : 'No such keyword.')),
  },
  {
    data: new S().setName('tag-list').setDescription('List keywords'),
    run: i => reply(i, all('SELECT keyword FROM tags WHERE guild=? ORDER BY keyword', i.guildId)
      .map(r => `\`${config(i.guildId).prefix}${r.keyword}\``).join(', ').slice(0, 2000) || 'No keywords yet.'),
  },
  {
    data: new S().setName('setup').setDescription('Configure the bot')
      .setDefaultMemberPermissions(P.ManageGuild)
      .addStringOption(o => o.setName('prefix').setDescription('Keyword prefix').setMaxLength(5))
      .addChannelOption(o => o.setName('log_channel').setDescription('Log channel').addChannelTypes(0))
      .addRoleOption(o => o.setName('manager_role').setDescription('Tester managers'))
      .addRoleOption(o => o.setName('tester_role').setDescription('Given to testers'))
      .addRoleOption(o => o.setName('helper_role').setDescription('Can edit keywords')),
    run(i) {
      config(i.guildId);
      const values = {
        prefix: i.options.getString('prefix')?.trim(),
        log_channel: i.options.getChannel('log_channel')?.id,
        manager_role: i.options.getRole('manager_role')?.id,
        tester_role: i.options.getRole('tester_role')?.id,
        helper_role: i.options.getRole('helper_role')?.id,
      };
      for (const [column, value] of Object.entries(values))
        if (value) run(`UPDATE config SET ${column}=? WHERE guild=?`, value, i.guildId);
      return reply(i, 'Settings saved.');
    },
  },
];
