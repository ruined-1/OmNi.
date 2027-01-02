import { SlashCommandBuilder, type SlashCommandStringOption } from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import {
  MAX_TAG_BUTTONS, addAlias, addTagButton, deleteTag, findAlias, findTag, listAliases, listTagButtons,
  listTagKeywords, removeAlias, removeTagButton,
} from '../database/tags.ts';
import { buildTagModal, normalizeKeyword } from '../features/tags.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';
import { routeSubcommands } from '../utils/subcommands.ts';

const MAX_KEYWORD_LENGTH = 32;
const KEYWORD_PATTERN = /^[a-z0-9_-]+$/;

const keywordOption = (option: SlashCommandStringOption) =>
  option.setName('keyword').setDescription('Keyword').setRequired(true).setMaxLength(MAX_KEYWORD_LENGTH);

const keywordFrom = (interaction: SlashInteraction) => normalizeKeyword(interaction.options.getString('keyword', true));
const aliasFrom = (interaction: SlashInteraction) => normalizeKeyword(interaction.options.getString('alias', true));
const labelFrom = (interaction: SlashInteraction) => interaction.options.getString('label', true).trim();
const code = (text: string) => `\`${text}\``;
const isHttpsUrl = (url: string) => url.startsWith('https://') && URL.canParse(url);

const tagSet: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-set').setDescription('Create or edit a keyword embed').addStringOption(keywordOption),
  category: 'Keyword Embeds',
  access: 'helper',
  async run(interaction) {
    const keyword = keywordFrom(interaction);
    if (!KEYWORD_PATTERN.test(keyword)) return replyEphemeral(interaction, 'Use letters, numbers, - or _ only.');
    return interaction.showModal(buildTagModal(keyword, await findTag(interaction.guildId, keyword)));
  },
};

const tagDelete: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-delete').setDescription('Delete a keyword embed').addStringOption(keywordOption),
  category: 'Keyword Embeds',
  access: 'helper',
  async run(interaction) {
    const keyword = keywordFrom(interaction);
    if (!await deleteTag(interaction.guildId, keyword)) return replyEphemeral(interaction, 'No such keyword.');
    return respond(interaction, 'Keyword Deleted', { Keyword: code(keyword), 'Deleted By': interaction.user });
  },
};

const tagList: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-list').setDescription('List available keywords'),
  category: 'Keyword Embeds',
  async run(interaction) {
    const { prefix } = await getGuildConfig(interaction.guildId);
    const keywords = (await listTagKeywords(interaction.guildId)).map(keyword => code(prefix + keyword));
    const aliases = (await listAliases(interaction.guildId)).map(({ alias, keyword }) => `- ${code(prefix + alias)} → ${code(prefix + keyword)}`);
    const body = [keywords.join(', ') || 'No keywords yet.', ...(aliases.length ? ['', '**Aliases**', ...aliases] : [])].join('\n');
    return respond(interaction, `Keyword Embeds (${keywords.length})`, { Prefix: code(prefix) }, body);
  },
};

const tagAlias: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-alias').setDescription('Manage keyword aliases')
    .addSubcommand(sub => sub.setName('add').setDescription('Let a second keyword open an existing embed')
      .addStringOption(option => option.setName('alias').setDescription('New keyword').setRequired(true).setMaxLength(MAX_KEYWORD_LENGTH))
      .addStringOption(keywordOption))
    .addSubcommand(sub => sub.setName('remove').setDescription('Remove an alias')
      .addStringOption(option => option.setName('alias').setDescription('Alias').setRequired(true).setMaxLength(MAX_KEYWORD_LENGTH))),
  category: 'Keyword Embeds',
  access: 'helper',
  run: routeSubcommands({
    async add(interaction) {
      const { guildId } = interaction;
      const alias = aliasFrom(interaction);
      const keyword = keywordFrom(interaction);
      if (!KEYWORD_PATTERN.test(alias) || alias === 'help') return replyEphemeral(interaction, 'Use letters, numbers, - or _ only, and not "help".');
      if (!await findTag(guildId, keyword)) return replyEphemeral(interaction, 'That keyword does not exist.');
      if (await findTag(guildId, alias) || await findAlias(guildId, alias)) return replyEphemeral(interaction, 'That name is already in use.');
      await addAlias(guildId, alias, keyword);
      const { prefix } = await getGuildConfig(guildId);
      return respond(interaction, 'Alias Added', {
        Alias: code(prefix + alias), Opens: code(prefix + keyword), 'Added By': interaction.user,
      });
    },
    async remove(interaction) {
      const alias = aliasFrom(interaction);
      if (!await removeAlias(interaction.guildId, alias)) return replyEphemeral(interaction, 'No such alias.');
      return respond(interaction, 'Alias Removed', { Alias: code(alias), 'Removed By': interaction.user });
    },
  }),
};

const tagButton: SlashCommand = {
  data: new SlashCommandBuilder().setName('tag-button').setDescription('Manage link buttons on a keyword embed')
    .addSubcommand(sub => sub.setName('add').setDescription('Add a link button').addStringOption(keywordOption)
      .addStringOption(option => option.setName('label').setDescription('Button text').setRequired(true).setMaxLength(80))
      .addStringOption(option => option.setName('url').setDescription('https link').setRequired(true).setMaxLength(500)))
    .addSubcommand(sub => sub.setName('remove').setDescription('Remove a button').addStringOption(keywordOption)
      .addStringOption(option => option.setName('label').setDescription('Button text').setRequired(true).setMaxLength(80))),
  category: 'Keyword Embeds',
  access: 'helper',
  run: routeSubcommands({
    async add(interaction) {
      const { guildId } = interaction;
      const keyword = keywordFrom(interaction);
      if (!await findTag(guildId, keyword)) return replyEphemeral(interaction, 'That keyword does not exist.');
      const label = labelFrom(interaction);
      const url = interaction.options.getString('url', true).trim();
      if (!label || !isHttpsUrl(url)) return replyEphemeral(interaction, 'Enter a label and a valid https link.');
      const buttons = await listTagButtons(guildId, keyword);
      if (buttons.length >= MAX_TAG_BUTTONS && !buttons.some(button => button.label === label))
        return replyEphemeral(interaction, `An embed can have up to ${MAX_TAG_BUTTONS} buttons.`);
      await addTagButton(guildId, keyword, label, url);
      return respond(interaction, 'Button Saved', { Keyword: code(keyword), Label: label, Link: url, 'Added By': interaction.user });
    },
    async remove(interaction) {
      const { guildId } = interaction;
      const keyword = keywordFrom(interaction);
      if (!await findTag(guildId, keyword)) return replyEphemeral(interaction, 'That keyword does not exist.');
      const label = labelFrom(interaction);
      if (!await removeTagButton(guildId, keyword, label)) return replyEphemeral(interaction, 'No button with that label.');
      return respond(interaction, 'Button Removed', { Keyword: code(keyword), Label: label, 'Removed By': interaction.user });
    },
  }),
};

export const tagCommands = [tagSet, tagDelete, tagList, tagAlias, tagButton];
