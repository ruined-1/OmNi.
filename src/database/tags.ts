import { collection } from './connection.ts';

export interface TagData {
  title: string;
  description: string;
  color: string;
  image: string;
  footer: string;
}

export interface TagButton {
  label: string;
  url: string;
}

export interface StoredTag {
  guildId: string;
  keyword: string;
  embed: TagData;
  aliases?: string[];
  buttons?: TagButton[];
}

export const MAX_TAG_BUTTONS = 5;

const tags = () => collection<StoredTag>('tags');

export async function findTag(guildId: string, keyword: string): Promise<TagData | undefined> {
  const tag = await tags().findOne({ guildId, keyword });
  return tag?.embed;
}

export async function saveTag(guildId: string, keyword: string, embed: TagData): Promise<void> {
  await tags().updateOne({ guildId, keyword }, { $set: { embed } }, { upsert: true });
}

export async function deleteTag(guildId: string, keyword: string): Promise<boolean> {
  const { deletedCount } = await tags().deleteOne({ guildId, keyword });
  return deletedCount > 0;
}

export async function listTagKeywords(guildId: string): Promise<string[]> {
  const found = await tags().find({ guildId }, { projection: { _id: 0, keyword: 1 } }).sort({ keyword: 1 }).toArray();
  return found.map(tag => tag.keyword);
}

export async function resolveTag(guildId: string, name: string) {
  return await tags().findOne({ guildId, keyword: name }) ?? tags().findOne({ guildId, aliases: name });
}

export async function findAlias(guildId: string, alias: string): Promise<string | undefined> {
  const tag = await tags().findOne({ guildId, aliases: alias }, { projection: { _id: 0, keyword: 1 } });
  return tag?.keyword;
}

export async function addAlias(guildId: string, alias: string, keyword: string): Promise<void> {
  await tags().updateOne({ guildId, keyword }, { $addToSet: { aliases: alias } });
}

export async function removeAlias(guildId: string, alias: string): Promise<boolean> {
  const { modifiedCount } = await tags().updateOne({ guildId, aliases: alias }, { $pull: { aliases: alias } });
  return modifiedCount > 0;
}

export async function listAliases(guildId: string): Promise<{ alias: string; keyword: string }[]> {
  const found = await tags().find({ guildId, 'aliases.0': { $exists: true } }, { projection: { _id: 0, keyword: 1, aliases: 1 } }).toArray();
  return found
    .flatMap(tag => (tag.aliases ?? []).map(alias => ({ alias, keyword: tag.keyword })))
    .sort((a, b) => a.alias.localeCompare(b.alias));
}

export async function listTagButtons(guildId: string, keyword: string): Promise<TagButton[]> {
  const tag = await tags().findOne({ guildId, keyword }, { projection: { _id: 0, buttons: 1 } });
  return tag?.buttons ?? [];
}

export async function addTagButton(guildId: string, keyword: string, label: string, url: string): Promise<void> {
  const { matchedCount } = await tags().updateOne(
    { guildId, keyword, 'buttons.label': label }, { $set: { 'buttons.$.url': url } });
  if (!matchedCount) await tags().updateOne({ guildId, keyword }, { $push: { buttons: { label, url } } });
}

export async function removeTagButton(guildId: string, keyword: string, label: string): Promise<boolean> {
  const { modifiedCount } = await tags().updateOne({ guildId, keyword }, { $pull: { buttons: { label } } });
  return modifiedCount > 0;
}
