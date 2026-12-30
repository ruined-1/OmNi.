import { all, changed, get, run } from './connection.ts';

export interface ModRecord {
  id: number;
  type: string;
  reason: string;
}

const STRIKE_EXPIRY_DAYS = 30;
const ACTIVE_INFRACTIONS = "FROM records WHERE guild = ? AND user = ? AND type = 'infraction' AND active = 1 AND at > ?";
const expiryCutoff = () => Date.now() - STRIKE_EXPIRY_DAYS * 86_400_000;


export function addRecord(guildId: string, userId: string, type: string, reason: string, modId: string): number {
  const { lastInsertRowid } = run(
    'INSERT INTO records (guild, user, type, reason, mod, at) VALUES (?, ?, ?, ?, ?, ?)',
    guildId, userId, type, reason, modId, Date.now());
  return Number(lastInsertRowid);
}

export const activeInfractions = (guildId: string, userId: string) =>
  all<ModRecord>(`SELECT id, type, reason ${ACTIVE_INFRACTIONS} ORDER BY id DESC`, guildId, userId, expiryCutoff());

export const countActiveInfractions = (guildId: string, userId: string) =>
  get<{ total: number }>(`SELECT COUNT(*) AS total ${ACTIVE_INFRACTIONS}`, guildId, userId, expiryCutoff())?.total ?? 0;

export const pardonInfraction = (guildId: string, id: number) =>
  changed("UPDATE records SET active = 0 WHERE id = ? AND guild = ? AND type = 'infraction' AND active = 1", id, guildId);

export const moderationHistory = (guildId: string, userId: string, limit = 15) =>
  all<ModRecord>(
    "SELECT id, type, reason FROM records WHERE guild = ? AND user = ? AND type != 'infraction' ORDER BY id DESC LIMIT ?",
    guildId, userId, limit);
export interface CaseRecord extends ModRecord {
  user: string;
  mod: string;
  at: number;
  active: number;
}
export const findCase = (guildId: string, id: number) =>
  get<CaseRecord>('SELECT id, type, reason, user, mod, at, active FROM records WHERE guild = ? AND id = ?', guildId, id);
