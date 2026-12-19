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
