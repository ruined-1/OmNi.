import { MessageFlags } from 'discord.js';

const PATTERN = /^\.tester[ -](register|infract|pardon|info|list|remove)(?:\s+([\s\S]*))?$/i;
const USAGE = {
  register: '.tester register @user IGN game',
  infract: '.tester infract @user reason',
  pardon: '.tester pardon ID',
  info: '.tester info @user',
  remove: '.tester remove @user',
};

export async function onTesterMessage(msg, commands) {
  if (msg.author.bot || !msg.inGuild()) return false;
  const match = msg.content.match(PATTERN);
  if (!match) return false;

  const sub = match[1].toLowerCase();
  let rest = (match[2] ?? '').trim();
  const values = {};
  const send = ({ flags = 0, ...options }) => msg.reply({
    allowedMentions: { parse: [] }, ...options, flags: flags & MessageFlags.IsComponentsV2,
  });
  const usage = async () => { await send({ content: `Usage: \`${USAGE[sub]}\`` }); return true; };

  if (['register', 'infract', 'info', 'remove'].includes(sub)) {
    const found = rest.match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))(?:\s+|$)/);
    if (!found) return usage();
    values.user = await msg.client.users.fetch(found[1] ?? found[2]).catch(() => null);
    if (!values.user) return usage();
    rest = rest.slice(found[0].length).trim();
  }
  if (sub === 'register') {
    const [ign, ...game] = rest.split(/\s+/);
    values.ign = ign;
    values.game = game.join(' ');
    if (!ign || !values.game || ign.length > 64 || values.game.length > 64) return usage();
  }
  if (sub === 'infract') {
    values.reason = rest;
    if (!rest || rest.length > 500) return usage();
  }
  if (sub === 'pardon') {
    if (!/^\d+$/.test(rest)) return usage();
    values.id = Number(rest);
  }

  const member = msg.member ?? await msg.guild.members.fetch(msg.author.id);
  const get = name => values[name];

  // Lets the slash command code handle text commands too
  await commands.get(sub === 'infract' ? 'tester' : `tester-${sub}`).run({
    guild: msg.guild, guildId: msg.guildId, client: msg.client,
    user: msg.author, member, memberPermissions: member.permissions,
    options: { getUser: get, getString: get, getInteger: get },
    reply: send,
    followUp: async options => {
      const sent = await send(options);
      setTimeout(() => sent.delete().catch(() => {}), 10_000);
    },
  });
  return true;
}