import {
  ActionRowBuilder, EmbedBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
  type ColorResolvable, type Message, type ModalSubmitInteraction,
} from 'discord.js';
import { getGuildConfig } from '../database/config.ts';
import { resolveTag, saveTag, type TagData } from '../database/tags.ts';
import type { CommandCategory, ComponentHandler } from '../types.ts';
import { denyAccess, hasAccess } from '../utils/access.ts';
import { replyEphemeral, respond } from '../utils/replies.ts';

const MODAL_SCOPE = 'tag';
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

export async function readKeyword(message: Message<true>): Promise<{ prefix: string; keyword: string } | null> {
  const { prefix } = await getGuildConfig(message.guildId);
  if (!message.content.startsWith(prefix)) return null;
  return { prefix, keyword: normalizeKeyword(message.content.slice(prefix.length)) };
}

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
    .setCustomId(`${MODAL_SCOPE}:${keyword}`)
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

async function saveTagFromModal(interaction: ModalSubmitInteraction<'cached'>, keyword: string): Promise<unknown> {
  if (!await hasAccess(interaction, 'helper')) return denyAccess(interaction, 'helper');

  const tag = Object.fromEntries(
    FIELDS.map(field => [field.id, interaction.fields.getTextInputValue(field.id).trim()]),
  ) as unknown as TagData;
  const problem = validationProblem(tag);
  if (problem) return replyEphemeral(interaction, problem);

  await saveTag(interaction.guildId, keyword, tag);

  const { prefix } = await getGuildConfig(interaction.guildId);
  return respond(interaction, 'Keyword Saved', {
    Keyword: `\`${keyword}\``, Trigger: `\`${prefix}${keyword}\``, 'Saved By': interaction.user,
  });
}

export const tagModalHandler: ComponentHandler = {
  scope: MODAL_SCOPE,
  modal: (interaction, [keyword = '']) => saveTagFromModal(interaction, keyword),
};

export async function handleTagTrigger(message: Message<true>): Promise<boolean> {
  const trigger = await readKeyword(message);
  const tag = trigger && await resolveTag(message.guildId, trigger.keyword);
  if (!tag) return false;

  const buttons = (tag.buttons ?? []).map(button =>
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(button.label).setURL(button.url));
  await message.channel.send({
    embeds: [buildEmbed(tag.embed)],
    components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [],
  });
  return true;
}