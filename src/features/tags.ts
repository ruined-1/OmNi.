import {
  ActionRowBuilder, EmbedBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
  type ColorResolvable, type Message, type ModalSubmitInteraction,
} from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import { findTag, listTagButtons, resolveKeyword, saveTag, type TagData } from '../database/tags.ts';
import type { CommandCategory } from '../types.ts';
import { denyAccess, hasAccess } from '../utils/access.ts';
import { replyEphemeral, respond} from '../utils/replies.ts';


const MODAL_PREFIX = 'tag:';
const MODAL_TITLE_LIMIT = 45;
const DEFAULT_COLOR = '#5865F2';
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

const FIELDS: readonly { id: keyof TagData; label: string; maxLength: number; required: boolean }[] = [
  { id: 'title', label: 'Title', maxLength: 256, required: false },
  { id: 'description', label: 'Description', maxLength: 4000, required: true },
  { id: 'color', label: 'Hex color, e.g. #5865F2', maxLength: 7, required: false },
  { id: 'image', label: 'Image URL (https)', maxLength: 500, required: false },
  { id: 'footer', label: 'Footer', maxLength: 200, required: false },
];

export const tagTrigger = {
  category: 'Keyword Embeds' satisfies CommandCategory,
  usage: '<keyword>',
  description: 'Post a keyword embed in chat',
};

export const normalizeKeyword = (keyword: string) => keyword.trim().toLowerCase();
export const isTagModal = (customId: string) => customId.startsWith(MODAL_PREFIX);

export function buildTagModal(keyword: string, existing?: TagData): ModalBuilder {
  const rows = FIELDS.map(field => {
    const input = new TextInputBuilder()
      .setCustomId(field.id)
      .setLabel(field.label)
      .setMaxLength(field.maxLength)
      .setRequired(field.required)
      .setStyle(field.id === 'description' ? TextInputStyle.Paragraph : TextInputStyle.Short);
    const value = existing?.[field.id];
    if (value) input.setValue(value);
    return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
  });
  return new ModalBuilder()
    .setCustomId(`${MODAL_PREFIX}${keyword}`)
    .setTitle(`Embed: ${keyword}`.slice(0, MODAL_TITLE_LIMIT))
    .addComponents(rows);
}

function validationProblem(tag: TagData): string | null {
  if (!tag.description) return 'Description cannot be blank.';
  if (tag.color && !HEX_COLOR_PATTERN.test(tag.color)) return 'Color must look like #5865F2.';
  if (tag.image && !(tag.image.startsWith('https://') && URL.canParse(tag.image))) return 'Image must be a valid https URL.';
  return null;
}

function buildEmbed(tag: TagData): EmbedBuilder {
  const embed = new EmbedBuilder().setDescription(tag.description).setColor((tag.color || DEFAULT_COLOR) as ColorResolvable);
  if (tag.title) embed.setTitle(tag.title);
  if (tag.image) embed.setImage(tag.image);
  if (tag.footer) embed.setFooter({ text: tag.footer });
  return embed;
}

export async function handleTagModal(interaction: ModalSubmitInteraction<'cached'>): Promise<unknown> {
  if (!hasAccess(interaction, 'helper')) return denyAccess(interaction, 'helper');

  const keyword = interaction.customId.slice(MODAL_PREFIX.length);
  const tag = Object.fromEntries(
    FIELDS.map(field => [field.id, interaction.fields.getTextInputValue(field.id).trim()]),
  ) as unknown as TagData;
  const problem = validationProblem(tag);
  if (problem) return replyEphemeral(interaction, problem);

  saveTag(interaction.guildId, keyword, tag);

  const { prefix } = getGuildConfig(interaction.guildId);
  return respond(interaction, 'Keyword Saved', {
    Keyword: `\`${keyword}\``, Trigger: `\`${prefix}${keyword}\``, 'Saved By': interaction.user,
  });
}

export async function handleTagTrigger(message: Message): Promise<void> {
  if (message.author.bot || !message.inGuild()) return;
  const { prefix } = getGuildConfig(message.guildId);
  if (!message.content.startsWith(prefix)) return;

    const keyword = resolveKeyword(message.guildId, normalizeKeyword(message.content.slice(prefix.length)));
  const tag = findTag(message.guildId, keyword);
  if (!tag) return;

  const buttons = listTagButtons(message.guildId, keyword).map(button =>
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(button.label).setURL(button.url));
  await message.channel.send({
    embeds: [buildEmbed(tag)],
    components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [],
  });
}