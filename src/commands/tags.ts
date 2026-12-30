import { SlashCommandBuilder, type SlashCommandStringOption } from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import { deleteTag, findTag, listTagKeywords } from '../database/tags.ts';
import { buildTagModal, normalizeKeyword } from '../features/tags.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { MESSAGE_LIMIT, replyEphemeral, respond } from '../utils/replies.ts';

const MAX_KEYWORD_LENGTH = 32;
const KEYWORD_PATTERN = /^[a-z0-9_-]+$/;

const keywordOption = (option: SlashCommandStringOption) =>
  option.setName('keyword').setDescription('Keyword').setRequired(true).setMaxLength(MAX_KEYWORD_LENGTH);

const keywordFrom = (interaction: SlashInteraction) => normalizeKeyword(interaction.options.getString('keyword', true));

const tagSet: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-set').setDescription('Create or edit a keyword embed').addStringOption(keywordOption),
  category: 'Keyword Embeds',
  access: 'helper',
  run(interaction) {
    const keyword = keywordFrom(interaction);
    if (!KEYWORD_PATTERN.test(keyword)) return replyEphemeral(interaction, 'Use letters, numbers, - or _ only.');
    return interaction.showModal(buildTagModal(keyword, findTag(interaction.guildId, keyword)));
  },
};

const tagDelete: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-delete').setDescription('Delete a keyword embed').addStringOption(keywordOption),
  category: 'Keyword Embeds',
  access: 'helper',
  run(interaction) {
    const keyword = keywordFrom(interaction);
    if (!deleteTag(interaction.guildId, keyword)) return replyEphemeral(interaction, 'No such keyword.');
    return respond(interaction, 'Keyword Deleted', { Keyword: `\`${keyword}\``, 'Deleted By': interaction.user });
  },
};

const tagList: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-list').setDescription('List available keywords'),
  category: 'Keyword Embeds',
  run(interaction) {
    const { prefix } = getGuildConfig(interaction.guildId);
    const keywords = listTagKeywords(interaction.guildId).map(keyword => `\`${prefix}${keyword}\``);
    return respond(interaction, `Keyword Embeds (${keywords.length})`, { Prefix: `\`${prefix}\`` },
      keywords.join(', ') || 'No keywords yet.');
  },
};

export const tagCommands = [tagSet, tagDelete, tagList];
