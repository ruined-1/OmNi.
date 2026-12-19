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

export const deleteTag = (guildId: string, keyword: string) =>
  changed('DELETE FROM tags WHERE guild = ? AND keyword = ?', guildId, keyword);

export const listTagKeywords = (guildId: string) =>
  all<{ keyword: string }>('SELECT keyword FROM tags WHERE guild = ? ORDER BY keyword', guildId).map(row => row.keyword);
