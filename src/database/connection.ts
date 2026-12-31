import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { env } from '../env.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS config (guild TEXT PRIMARY KEY, prefix TEXT DEFAULT '?',
  log_channel TEXT, manager_role TEXT, tester_role TEXT, helper_role TEXT);
CREATE TABLE IF NOT EXISTS testers (guild TEXT, user TEXT, ign TEXT, game TEXT,
  joined INTEGER, PRIMARY KEY (guild, user));
CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, guild TEXT, user TEXT,
  type TEXT, reason TEXT, mod TEXT, at INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS tags (guild TEXT, keyword TEXT, data TEXT,
  PRIMARY KEY (guild, keyword));
CREATE TABLE IF NOT EXISTS automod (guild TEXT, word TEXT, severity TEXT,
  PRIMARY KEY (guild, word));
CREATE TABLE IF NOT EXISTS applications (id INTEGER PRIMARY KEY, guild TEXT, user TEXT, game TEXT,
  experience TEXT, status TEXT DEFAULT 'pending', at INTEGER);
CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY, guild TEXT, channel TEXT, game TEXT,
  starts INTEGER, host TEXT, notified INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS session_signups (session INTEGER, user TEXT, PRIMARY KEY (session, user));
CREATE TABLE IF NOT EXISTS activity (guild TEXT, user TEXT, sessions INTEGER DEFAULT 0, PRIMARY KEY (guild, user));
CREATE TABLE IF NOT EXISTS filter_settings (guild TEXT PRIMARY KEY, spam_on INTEGER DEFAULT 0,
  spam_limit INTEGER DEFAULT 5, spam_seconds INTEGER DEFAULT 5, spam_action TEXT DEFAULT 'mute',
  links_on INTEGER DEFAULT 0, links_action TEXT DEFAULT 'warn', message_log TEXT);
CREATE TABLE IF NOT EXISTS allowed_domains (guild TEXT, domain TEXT, PRIMARY KEY (guild, domain));
CREATE TABLE IF NOT EXISTS announcements (id INTEGER PRIMARY KEY, guild TEXT, channel TEXT, title TEXT,
  body TEXT, next_at INTEGER, repeat_ms INTEGER DEFAULT 0, ping_role TEXT);
CREATE TABLE IF NOT EXISTS tag_aliases (guild TEXT, alias TEXT, keyword TEXT, PRIMARY KEY (guild, alias));
CREATE TABLE IF NOT EXISTS tag_buttons (guild TEXT, keyword TEXT, label TEXT, url TEXT,
  PRIMARY KEY (guild, keyword, label));
CREATE TABLE IF NOT EXISTS economy (guild TEXT, user TEXT, balance INTEGER DEFAULT 0,
  last_daily INTEGER DEFAULT 0, last_work INTEGER DEFAULT 0, streak INTEGER DEFAULT 0,
  PRIMARY KEY (guild, user));
CREATE TABLE IF NOT EXISTS rob_state (guild TEXT, user TEXT, last_rob INTEGER DEFAULT 0,
  protected_until INTEGER DEFAULT 0, PRIMARY KEY (guild, user));
CREATE TABLE IF NOT EXISTS rigs (guild TEXT, user TEXT, mode TEXT, rounds INTEGER, PRIMARY KEY (guild, user));
CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY, guild TEXT, admin TEXT, action TEXT,
  target TEXT, detail TEXT, at INTEGER);
`;

let database: DatabaseSync | undefined;

function connection(): DatabaseSync {
  if (!database) {
    database = new DatabaseSync(env.dbPath);
    database.exec(SCHEMA);
  }
  return database;
}

export const get = <T>(sql: string, ...params: SQLInputValue[]) => connection().prepare(sql).get(...params) as T | undefined;
export const all = <T>(sql: string, ...params: SQLInputValue[]) => connection().prepare(sql).all(...params) as T[];
export const run = (sql: string, ...params: SQLInputValue[]) => connection().prepare(sql).run(...params);
export const changed = (sql: string, ...params: SQLInputValue[]) => run(sql, ...params).changes > 0;

export function snapshotDatabase(targetPath: string): void {
  run('VACUUM INTO ?', targetPath);
}
