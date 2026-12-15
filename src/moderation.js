import { SlashCommandBuilder as S, PermissionFlagsBits as P } from 'discord.js';
import { all } from './db.js';
import { reply, log, addRecord } from './util.js';

const base = (name, perm) => new S().setName(name).setDescription(`${name} command`)
  .setDefaultMemberPermissions(perm);
const target = (name, perm) => base(name, perm)
  .addUserOption(o => o.setName('user').setDescription('Target').setRequired(true));
const reason = o => o.setName('reason').setDescription('Reason').setMaxLength(400);

// action: verb; check: GuildMember property saying the bot can act on the target.
function action(data, verb, check, fn, needsMember = true) {
  return {
    data,
    async run(i) {
      const user = i.options.getUser('user');
      const why = i.options.getString('reason') ?? 'No reason given';
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      if (needsMember && !member) return reply(i, 'That user is not in this server.');
      if (user.id === i.user.id || user.id === i.client.user.id) return reply(i, 'Invalid target.');
      if (member && i.user.id !== i.guild.ownerId &&
          i.member.roles.highest.comparePositionTo(member.roles.highest) <= 0)
        return reply(i, 'Their role is equal to or above yours.');
      if (member && check && !member[check]) return reply(i, 'My role or permissions are too low for that.');
      await fn({ i, user, member, why });
      const id = addRecord(i.guildId, user.id, verb, why, i.user.id);
      await log(i.guild, `${verb} #${id}`, { User: `${user} (${user.id})`, Reason: why, By: i.user });
      return reply(i, `Done: ${verb} ${user}.`);
    },
  };
}

export default [
  action(target('kick', P.KickMembers).addStringOption(reason), 'kick', 'kickable',
    ({ member, why }) => member.kick(why)),
  action(target('ban', P.BanMembers).addStringOption(reason), 'ban', 'bannable',
    ({ i, user, why }) => i.guild.members.ban(user, { reason: why }), false),
  action(target('timeout', P.ModerateMembers)
    .addIntegerOption(o => o.setName('minutes').setDescription('Duration').setRequired(true)
      .setMinValue(1).setMaxValue(40320))
    .addStringOption(reason), 'timeout', 'moderatable',
    ({ i, member, why }) => member.timeout(i.options.getInteger('minutes') * 60_000, why)),
  action(target('untimeout', P.ModerateMembers).addStringOption(reason), 'untimeout', 'moderatable',
    ({ member, why }) => member.timeout(null, why)),
  action(target('warn', P.ModerateMembers).addStringOption(reason), 'warn', null,
    ({ i, user, why }) => user.send(`Warning in ${i.guild.name}: ${why}`).catch(() => {})),
  {
    data: base('unban', P.BanMembers)
      .addStringOption(o => o.setName('user_id').setDescription('User ID').setRequired(true)),
    async run(i) {
      const id = i.options.getString('user_id');
      if (!/^\d{17,20}$/.test(id)) return reply(i, 'That is not a user ID.');
      await i.guild.members.unban(id);
      await log(i.guild, 'unban', { User: id, By: i.user });
      return reply(i, 'Unbanned.');
    },
  },
  {
    data: target('history', P.ModerateMembers),
    run(i) {
      const rows = all("SELECT * FROM records WHERE guild=? AND user=? AND type!='infraction' ORDER BY id DESC LIMIT 15",
        i.guildId, i.options.getUser('user').id);
      return reply(i, rows.map(r => `#${r.id} ${r.type}: ${r.reason.slice(0, 90)}`).join('\n') || 'Clean record.');
    },
  },
  {
    data: base('purge', P.ManageMessages).addIntegerOption(o => o.setName('count')
      .setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100)),
    async run(i) {
      const done = await i.channel.bulkDelete(i.options.getInteger('count'), true);
      await log(i.guild, 'purge', { Channel: i.channel, Count: done.size, By: i.user });
      return reply(i, `Deleted ${done.size} messages.`);
    },
  },
];
