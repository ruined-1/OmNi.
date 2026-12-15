import { SlashCommandBuilder, PermissionFlagsBits as P, ContainerBuilder,
  TextDisplayBuilder, MessageFlags } from 'discord.js';
import { all, run } from './db.js';
import { reply, log, addRecord } from './util.js';

run(`CREATE TABLE IF NOT EXISTS automod (guild TEXT, word TEXT, severity TEXT,
  PRIMARY KEY (guild, word))`);

const LEVELS = ['warn', 'mute', 'ban'];
const MUTE_MINUTES = 10;
const wordOption = o => o.setName('word').setDescription('Word or phrase')
  .setRequired(true).setMaxLength(60);

// "bad" matches the whole word; "*bad*" also matches inside longer words
function pattern(word) {
  const core = word.replace(/^\*+|\*+$/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = word.startsWith('*') ? '' : '(?<![\\p{L}\\p{N}])';
  const end = word.endsWith('*') ? '' : '(?![\\p{L}\\p{N}])';
  return new RegExp(start + core + end, 'iu');
}

export async function checkMessage(msg) {
  if (msg.author?.bot || !msg.inGuild()) return false;
  const member = msg.member ?? await msg.guild.members.fetch(msg.author.id).catch(() => null);
  if (!member || member.permissions.has(P.ManageGuild)) return false;

  const hits = all('SELECT word, severity FROM automod WHERE guild=?', msg.guildId)
    .filter(r => pattern(r.word).test(msg.content));
  if (!hits.length) return false;

  const action = LEVELS[Math.max(...hits.map(h => LEVELS.indexOf(h.severity)))];
  const words = hits.map(h => h.word.replace(/\*/g, ''));
  const reason = `Automod: ${words.join(', ')}`.slice(0, 400);
  await msg.delete().catch(console.error);

    const past = { warn: 'warned', mute: 'muted', ban: 'banned' }[action];
  const notice = [
    '__**You were automodded.**__',
    `OmNi. has automodded and ${past} you due to usage of blacklisted word ||${words.join(', ').replace(/\|/g, '')}||.`,
    '',
    '-# **Think this was a mistake — Let the Staff Team know.**',
  ].join('\n');

  const dm = () => member.send({
    components: [new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(notice))],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  }).catch(() => {});
  let punished = true;
  try {
    if (action === 'ban') { await dm(); await member.ban({ reason }); }
    else {
      if (action === 'mute') await member.timeout(MUTE_MINUTES * 60_000, reason);
      await dm();
    }
    addRecord(msg.guildId, member.id, action, reason, msg.client.user.id);
  } catch (err) {
    console.error(err);
    punished = false;
  }

  const taken = punished ? action[0].toUpperCase() + action.slice(1) : 'None';
  const text = [
    `**Automod Triggered by ${msg.author}**`,
    `Automodded: ||${words.join(', ').replace(/\|/g, '')}||`,
    `Punished: ${punished ? 'Yes' : 'No'}`,
    `Action Taken: ${taken}`,
  ].join('\n').slice(0, 4000);

  await msg.channel.send({
    components: [new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  });
  await log(msg.guild, 'Automod', { User: msg.author, Action: taken, Reason: `||${reason}||` });
  return true;
}

export default [{
  data: new SlashCommandBuilder()
    .setName('automod').setDescription('Manage blocked words')
    .setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('add').setDescription('Block a word')
      .addStringOption(wordOption)
      .addStringOption(o => o.setName('severity').setDescription('Punishment').setRequired(true)
         .addChoices(...LEVELS.map(l => ({ name: l, value: l })))))
    .addSubcommand(s => s.setName('remove').setDescription('Unblock a word').addStringOption(wordOption))
    .addSubcommand(s => s.setName('list').setDescription('Show blocked words')),

  run(i) {
    const sub = i.options.getSubcommand();
    if (sub === 'list') {
      const rows = all('SELECT word, severity FROM automod WHERE guild=?', i.guildId);
      return reply(i, rows.map(r => `${r.word} (${r.severity})`).join('\n').slice(0, 2000)
        || 'No blocked words.');
    }
    const word = i.options.getString('word').trim().toLowerCase();
    if (!word.replace(/\*/g, '')) return reply(i, 'Enter a word.');
    if (sub === 'remove') {
      const { changes } = run('DELETE FROM automod WHERE guild=? AND word=?', i.guildId, word);
      return reply(i, changes ? 'Removed.' : 'That word is not on the list.');
    }
    run('INSERT OR REPLACE INTO automod VALUES (?,?,?)',
      i.guildId, word, i.options.getString('severity'));
    return reply(i, 'Saved.');
  },
}];