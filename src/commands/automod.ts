import { PermissionFlagsBits, SlashCommandBuilder, type SlashCommandStringOption } from 'discord.js';
import { SEVERITIES, blockWord, listBlockedWords, unblockWord, type Severity } from '../database/automod.ts';
import { WILDCARD } from '../features/automod.ts';
import type { SlashCommand, SlashInteraction } from '../types.ts';
import { MESSAGE_LIMIT, replyEphemeral } from '../utils/replies.ts';

const MAX_WORD_LENGTH = 60;

const wordOption = (option: SlashCommandStringOption) =>
  option.setName('word').setDescription('Word or Phrase').setRequired(true).setMaxLength(MAX_WORD_LENGTH);

const severityOption = (option: SlashCommandStringOption) =>
  option.setName('severity').setDescription('Punishment').setRequired(true)
    .addChoices(...SEVERITIES.map(level => ({ name: level, value: level })));

function wordFrom(interaction: SlashInteraction): string | null {
  const word = interaction.options.getString('word', true).trim().toLowerCase();
  return word.replaceAll(WILDCARD, '') ? word : null;
}

const SUBCOMMANDS: Record<string, (interaction: SlashInteraction) => unknown> = {
  add(interaction) {
    const word = wordFrom(interaction);
    if (!word) return replyEphemeral(interaction, 'Enter a word.');
    blockWord(interaction.guildId, word, interaction.options.getString('severity', true) as Severity);
    return replyEphemeral(interaction, 'Saved.');
  },
  remove(interaction) {
    const word = wordFrom(interaction);
    if (!word) return replyEphemeral(interaction, 'Enter a word.');
    return replyEphemeral(interaction, unblockWord(interaction.guildId, word) ? 'Removed.' : 'That word is not on the list.');
  },
  list(interaction) {
    const lines = listBlockedWords(interaction.guildId).map(entry => `${entry.word} (${entry.severity})`);
    return replyEphemeral(interaction, lines.join('\n').slice(0, MESSAGE_LIMIT) || 'No blocked words.');
  },
};

export const automod: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('automod').setDescription('Manage blocked words')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub => sub.setName('add').setDescription('Block a word').addStringOption(wordOption).addStringOption(severityOption))
    .addSubcommand(sub => sub.setName('remove').setDescription('Unblock a word').addStringOption(wordOption))
    .addSubcommand(sub => sub.setName('list').setDescription('Show blocked words')),
  category: 'Automod',
  run: interaction => SUBCOMMANDS[interaction.options.getSubcommand()]?.(interaction),
};
