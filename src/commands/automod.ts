import { PermissionFlagsBits, SlashCommandBuilder, type SlashCommandStringOption } from 'discord.js';
import { SEVERITIES, blockWord, listBlockedWords, unblockWord, type Severity } from '../database/automod.ts';
import { WILDCARD } from '../features/automod.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';
import { routeSubcommands } from '../utils/subcommands.ts';

const MAX_WORD_LENGTH = 60;

const wordOption = (option: SlashCommandStringOption) =>
  option.setName('word').setDescription('Word or Phrase').setRequired(true).setMaxLength(MAX_WORD_LENGTH);

const severityOption = (option: SlashCommandStringOption) =>
  option.setName('severity').setDescription('Punishment').setRequired(true)
    .addChoices(...SEVERITIES.map(level => ({ name: level, value: level })));

const spoiler = (text: string) => `||${text.replaceAll('|', '')}||`;

function wordFrom(interaction: SlashInteraction): string | null {
  const word = interaction.options.getString('word', true).trim().toLowerCase();
  return word.replaceAll(WILDCARD, '') ? word : null;
}

const runSubcommand = routeSubcommands({
  async add(interaction) {
    const word = wordFrom(interaction);
    if (!word) return replyEphemeral(interaction, 'Enter a word.');
    const severity = interaction.options.getString('severity', true) as Severity;
    await blockWord(interaction.guildId, word, severity);
    return respond(interaction, 'Blocked Word Added', {
      Word: spoiler(word), Punishment: severity, 'Added By': interaction.user,
    });
  },
  async remove(interaction) {
    const word = wordFrom(interaction);
    if (!word) return replyEphemeral(interaction, 'Enter a word.');
    if (!await unblockWord(interaction.guildId, word)) return replyEphemeral(interaction, 'That word is not on the list.');
    return respond(interaction, 'Blocked Word Removed', {
      Word: spoiler(word), 'Removed By': interaction.user,
    });
  },
  async list(interaction) {
    const words = await listBlockedWords(interaction.guildId);
    return respond(interaction, `Blocked Words (${words.length})`, {},
      words.map(entry => `- ${spoiler(entry.word)} (${entry.severity})`).join('\n') || 'No blocked words.');
  },
});

export const automod: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('automod').setDescription('Manage blocked words')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub => sub.setName('add').setDescription('Block a word').addStringOption(wordOption).addStringOption(severityOption))
    .addSubcommand(sub => sub.setName('remove').setDescription('Unblock a word').addStringOption(wordOption))
    .addSubcommand(sub => sub.setName('list').setDescription('Show blocked words')),
  category: 'Automod',
  run: runSubcommand,
};
