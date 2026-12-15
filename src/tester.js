import { SlashCommandBuilder as S } from 'discord.js';
import { config, get, all, run } from './db.js';
import { reply, hasRole, log, addRecord } from './util.js';

const STRIKE_LIMIT = 3;
const cmd = (name, desc, user = true) => {
  const c = new S().setName(`tester-${name}`).setDescription(desc);
  if (user) c.addUserOption(o => o.setName('user').setDescription('Tester').setRequired(true));
  return c;
};
const text = (name, max) => o => o.setName(name).setDescription(name).setRequired(true).setMaxLength(max);
const find = (i, id) => get('SELECT * FROM testers WHERE guild=? AND user=?', i.guildId, id);
const strikes = (i, id) => all(
  "SELECT * FROM records WHERE guild=? AND user=? AND type='infraction' AND active=1 ORDER BY id DESC",
  i.guildId, id);

async function setRole(i, id, add) {
  const role = config(i.guildId).tester_role;
  if (!role) return '';
  try {
    const m = await i.guild.members.fetch(id);
    await m.roles[add ? 'add' : 'remove'](role);
    return '';
  } catch { return ' (I could not update the tester role; check my role position.)'; }
}

const manager = fn => i => hasRole(i, 'manager_role') ? fn(i) : reply(i, 'Tester managers only.');

export default [
  {
    data: cmd('register', 'Register a tester')
      .addStringOption(text('ign', 64)).addStringOption(text('game', 64)),
    run: manager(async i => {
      const u = i.options.getUser('user');
      if (find(i, u.id)) return reply(i, 'Already registered.');
      run('INSERT INTO testers VALUES (?,?,?,?,?)', i.guildId, u.id,
        i.options.getString('ign'), i.options.getString('game'), Date.now());
      const note = await setRole(i, u.id, true);
      await log(i.guild, 'Tester registered', { Tester: u, By: i.user });
      return reply(i, `Registered ${u}.${note}`);
    }),
  },
  {
    data: cmd('infract', 'Give a tester an infraction').addStringOption(text('reason', 500)),
    run: manager(async i => {
      const u = i.options.getUser('user');
      if (!find(i, u.id)) return reply(i, 'That user is not a registered tester.');
      const reason = i.options.getString('reason');
      const id = addRecord(i.guildId, u.id, 'infraction', reason, i.user.id);
      const n = strikes(i, u.id).length;
      await log(i.guild, `Tester infraction #${id}`, { Tester: u, Reason: reason, Active: n, By: i.user });
      await u.send(`You received a tester infraction in ${i.guild.name}: ${reason}`).catch(() => {});
      return reply(i, `Infraction #${id} added (${n}/${STRIKE_LIMIT}).` +
        (n >= STRIKE_LIMIT ? ' Limit reached: review this tester.' : ''));
    }),
  },
  {
    data: cmd('pardon', 'Void a tester infraction', false)
      .addIntegerOption(o => o.setName('id').setDescription('Infraction ID').setRequired(true)),
    run: manager(async i => {
      const id = i.options.getInteger('id');
      const r = run("UPDATE records SET active=0 WHERE id=? AND guild=? AND type='infraction' AND active=1",
        id, i.guildId);
      if (r.changes) await log(i.guild, `Infraction #${id} pardoned`, { By: i.user });
      return reply(i, r.changes ? 'Pardoned.' : 'No active infraction with that ID.');
    }),
  },
  {
    data: cmd('info', 'View a tester'),
    run: manager(i => {
      const u = i.options.getUser('user');
      const t = find(i, u.id);
      if (!t) return reply(i, 'Not registered.');
      const list = strikes(i, u.id);
      return reply(i, (`${u} | IGN: ${t.ign} | Game: ${t.game} | Joined <t:${Math.floor(t.joined / 1000)}:D>\n` +
        `Active infractions: ${list.length}\n` +
        list.slice(0, 10).map(r => `#${r.id}: ${r.reason.slice(0, 120)}`).join('\n')).slice(0, 2000));
    }),
  },
  {
    data: cmd('list', 'List testers', false),
    run: manager(i => {
      const rows = all('SELECT * FROM testers WHERE guild=? ORDER BY joined', i.guildId);
      const out = rows.map(t => `<@${t.user}>: ${t.ign} (${t.game})`).join('\n');
      return reply(i, `**${rows.length} testers**\n${out}`.slice(0, 2000));
    }),
  },
  {
    data: cmd('remove', 'Remove a tester (history is kept)'),
    run: manager(async i => {
      const u = i.options.getUser('user');
      const r = run('DELETE FROM testers WHERE guild=? AND user=?', i.guildId, u.id);
      if (!r.changes) return reply(i, 'Not registered.');
      const note = await setRole(i, u.id, false);
      await log(i.guild, 'Tester removed', { Tester: u, By: i.user });
      return reply(i, `Removed ${u}.${note}`);
    }),
  },
];
