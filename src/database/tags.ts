import { all, changed, get, run } from './connection.ts';

export interface TagData {
  title: string;
  description: string;
  color: string;
  image: string;
  footer: string;
}

export function findTag(guildId: string, keyword: string): TagData | undefined {
  const row = get<{ data: string }>('SELECT data FROM tags WHERE guild = ? AND keyword = ?', guildId, keyword);
  return row && JSON.parse(row.data) as TagData;
}

export function saveTag(guildId: string, keyword: string, data: TagData): void {
  run('INSERT OR REPLACE INTO tags (guild, keyword, data) VALUES (?, ?, ?)', guildId, keyword, JSON.stringify(data));
}

export function deleteTag(guildId: string, keyword: string): boolean {
  run('DELETE FROM tag_aliases WHERE guild = ? AND keyword = ?', guildId, keyword);
  run('DELETE FROM tag_buttons WHERE guild = ? AND keyword = ?', guildId, keyword);
  return changed('DELETE FROM tags WHERE guild = ? AND keyword = ?', guildId, keyword);
}

export const listTagKeywords = (guildId: string) =>
  all<{ keyword: string }>('SELECT keyword FROM tags WHERE guild = ? ORDER BY keyword', guildId).map(row => row.keyword);

export interface TagButton { label: string; url: string }
export const MAX_TAG_BUTTONS = 5;

export const findAlias = (guildId: string, alias: string) =>
  get<{ keyword: string }>('SELECT keyword FROM tag_aliases WHERE guild = ? AND alias = ?', guildId, alias)?.keyword;
export const addAlias = (guildId: string, alias: string, keyword: string) =>
  run('INSERT INTO tag_aliases (guild, alias, keyword) VALUES (?, ?, ?)', guildId, alias, keyword);
export const removeAlias = (guildId: string, alias: string) =>
  changed('DELETE FROM tag_aliases WHERE guild = ? AND alias = ?', guildId, alias);
export const listAliases = (guildId: string) =>
  all<{ alias: string; keyword: string }>('SELECT alias, keyword FROM tag_aliases WHERE guild = ? ORDER BY alias', guildId);

// A real keyword always wins over an alias with the same name.
export const resolveKeyword = (guildId: string, keyword: string) =>
  findTag(guildId, keyword) ? keyword : findAlias(guildId, keyword) ?? keyword;

export const listTagButtons = (guildId: string, keyword: string) =>
  all<TagButton>('SELECT label, url FROM tag_buttons WHERE guild = ? AND keyword = ? ORDER BY rowid', guildId, keyword);
export const addTagButton = (guildId: string, keyword: string, label: string, url: string) =>
  run('INSERT OR REPLACE INTO tag_buttons (guild, keyword, label, url) VALUES (?, ?, ?, ?)', guildId, keyword, label, url);
export const removeTagButton = (guildId: string, keyword: string, label: string) =>
  changed('DELETE FROM tag_buttons WHERE guild = ? AND keyword = ? AND label = ?', guildId, keyword, label);
