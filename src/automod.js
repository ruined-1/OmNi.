import { SlashCommandBuilder, PermissionFlagsBits, AutoModerationRuleEventType,
  AutoModerationRuleTriggerType, AutoModerationActionType } from 'discord.js';
import { config } from './db.js';
import { reply } from './util.js';

const RULE = 'Bot word filter';
const wordOption = o => o.setName('word').setDescription('Word or phrase')
  .setRequired(true).setMaxLength(60);

export default [{
  data: new SlashCommandBuilder()
    .setName('automod').setDescription('Manage blocked words')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName('add').setDescription('Block a word').addStringOption(wordOption))
    .addSubcommand(s => s.setName('remove').setDescription('Unblock a word').addStringOption(wordOption))
    .addSubcommand(s => s.setName('list').setDescription('Show blocked words')),

  async run(i) {
    const action = i.options.getSubcommand();
    const rules = await i.guild.autoModerationRules.fetch();
    const rule = rules.find(r => r.name === RULE && r.creatorId === i.client.user.id);
    const words = rule?.triggerMetadata.keywordFilter ?? [];

    if (action === 'list') return reply(i, words.join(', ').slice(0, 2000) || 'No blocked words.');

    const word = i.options.getString('word').trim().toLowerCase();
    if (!word) return reply(i, 'Enter a word.');
    if (action === 'remove' && !words.includes(word)) return reply(i, 'That word is not on the list.');

    const next = action === 'add'
      ? [...new Set([...words, word])]
      : words.filter(w => w !== word);

    if (!next.length) await rule.delete();
    else if (rule) await rule.edit({ triggerMetadata: { keywordFilter: next } });
    else {
      const logChannel = config(i.guildId).log_channel;
      await i.guild.autoModerationRules.create({
        name: RULE,
        enabled: true,
        eventType: AutoModerationRuleEventType.MessageSend,
        triggerType: AutoModerationRuleTriggerType.Keyword,
        triggerMetadata: { keywordFilter: next },
        actions: [
          { type: AutoModerationActionType.BlockMessage },
          ...(logChannel ? [{ type: AutoModerationActionType.SendAlertMessage,
            metadata: { channel: logChannel } }] : []),
        ],
      });
    }
    return reply(i, 'Blocked word list updated.');
  },
}];