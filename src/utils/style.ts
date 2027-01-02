import {
  ContainerBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder,
  ThumbnailBuilder, type User,
} from 'discord.js';
import type { Replyable } from '../types.ts';
import { NO_MENTIONS } from './replies.ts';
import { timestamp } from './time.ts';

export const USE_ACCENT = true;

export const COLORS = {
  gold: 0xf1c40f, loss: 0xb03a48, push: 0x95a5a6, mint: 0x2ecc71,
  pink: 0xff7eb6, sky: 0x5dade2, purple: 0x9b59b6, felt: 0x1e8449,
} as const;

export interface RichCard {
  user?: User;
  icon: string;
  title: string;
  headline?: string;
  body?: string;
  stats?: readonly (readonly [emoji: string, label: string, value: unknown])[];
  color?: number;
}

const text = (content: string, max = 1500) => new TextDisplayBuilder().setContent(content.slice(0, max));
const divider = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

export function richContainer(card: RichCard): ContainerBuilder {
  const header = [`## ${card.icon} ✦ ${card.title.toUpperCase()} ✦ ${card.icon}`, ...(card.headline ? [`### ${card.headline}`] : [])]
    .join('\n');
  const container = new ContainerBuilder();
  if (USE_ACCENT && card.color !== undefined) container.setAccentColor(card.color);

  if (card.user) {
    container.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(text(header))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(card.user.displayAvatarURL({ extension: 'png', size: 128 }))));
  } else {
    container.addTextDisplayComponents(text(header));
  }

  if (card.body) container.addSeparatorComponents(divider()).addTextDisplayComponents(text(card.body, 1800));

  const rows = (card.stats ?? [])
    .filter(([, , value]) => value !== undefined && value !== null && value !== '')
    .map(([emoji, label, value]) => `${emoji} **${label}** › ${value}`);
  if (rows.length) container.addSeparatorComponents(divider()).addTextDisplayComponents(text(rows.join('\n')));

  return container.addTextDisplayComponents(text(`-# ${timestamp(Date.now(), 'f')}`));
}

export function richCard(card: RichCard) {
  return {
    components: [richContainer(card)],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: NO_MENTIONS,
  };
}

export const richReply = (target: Replyable, card: RichCard) => target.reply(richCard(card));