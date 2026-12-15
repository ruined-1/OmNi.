import { SlashCommandBuilder, ContainerBuilder, TextDisplayBuilder, MessageFlags } from 'discord.js';
import { get } from './db.js';
import { reply, hasRole, log, addRecord } from './util.js';

// A container with no accent color has no sidebar
const card = content => ({
  components: [new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(content))],
  flags: MessageFlags.IsComponentsV2,
  allowedMentions: { parse: [] },
});

export default {
  data: new SlashCommandBuilder()
    .setName('tester').setDescription('Tester actions')
    .addSubcommand(s => s.setName('infract').setDescription('Tester Infract')
      .addUserOption(o => o.setName('user').setDescription('Tester').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason')
        .setRequired(true).setMaxLength(500))),

  async run(i) {
    if (!hasRole(i, 'manager_role')) return reply(i, 'Tester managers only.');
    const user = i.options.getUser('user');
    if (!get('SELECT 1 FROM testers WHERE guild=? AND user=?', i.guildId, user.id))
      return reply(i, 'That user is not a registered tester.');

    const reason = i.options.getString('reason');
    addRecord(i.guildId, user.id, 'infraction', reason, i.user.id);
    const { total } = get(
      "SELECT COUNT(*) AS total FROM records WHERE guild=? AND user=? AND type='infraction' AND active=1",
      i.guildId, user.id);

    const lines = [
      `## Tester Infracted • ${user}`,
      '',
      `* **Date of Infraction:** <t:${Math.floor(Date.now() / 1000)}:f>`,
      '* **Strike Added:** +1',
      `* **Reason of Infraction**: ${reason}`,
      `* **Strikes Total:** ${total}/3`,
    ];

        const header = total >= 3 ? ['# __THRESHOLD REACHED__'] : [];
    await i.reply(card([...header, ...lines, `* **Infracted By:** ${i.user}`].join('\n')));

    try {
      await user.send(card(lines.join('\n')));
    } catch {
      await i.followUp({ content: `Could not DM ${user}.`, flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] } });
    }
    await log(i.guild, 'Tester infraction', { Tester: user, Reason: reason, Active: total, By: i.user });
  },
};