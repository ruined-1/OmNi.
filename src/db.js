import { DatabaseSync } from 'node:sqlite';

export const db = new DatabaseSync(process.env.DB_PATH || 'bot.db');
db.exec(`
CREATE TABLE IF NOT EXISTS config (guild TEXT PRIMARY KEY, prefix TEXT DEFAULT '?',
  log_channel TEXT, manager_role TEXT, tester_role TEXT, helper_role TEXT);
CREATE TABLE IF NOT EXISTS testers (guild TEXT, user TEXT, ign TEXT, game TEXT,
  joined INTEGER, PRIMARY KEY (guild, user));
CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, guild TEXT, user TEXT,
  type TEXT, reason TEXT, mod TEXT, at INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS tags (guild TEXT, keyword TEXT, data TEXT,
  PRIMARY KEY (guild, keyword));
`);

export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);
export const config = (guild) => {
  run('INSERT OR IGNORE INTO config (guild) VALUES (?)', guild);
  return get('SELECT * FROM config WHERE guild = ?', guild);
};
