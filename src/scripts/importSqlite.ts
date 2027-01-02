import { DatabaseSync } from 'node:sqlite';
import type { AnyBulkWriteOperation, Document } from 'mongodb';
import type { AdminLog, Rig, RigMode } from '../database/admin.ts';
import type { Announcement } from '../database/announcements.ts';
import type { Severity, StoredBlockedWord } from '../database/automod.ts';
import type { GuildConfig } from '../database/config.ts';
import { closeDatabase, collection, connectDatabase, type CollectionName } from '../database/connection.ts';
import { raiseCounter, type Sequence } from '../database/counters.ts';
import type { RobState, StoredAccount } from '../database/economy.ts';
import type { FilterSettings } from '../database/filters.ts';
import type { ApplicationStatus, Session } from '../database/programs.ts';
import type { StoredRecord } from '../database/records.ts';
import type { StoredTag, TagData } from '../database/tags.ts';
import type { Tester } from '../database/testers.ts';

type Value = string | number | null | undefined;
type Row = Record<string, Value>;

type Sequenced = CollectionName & Sequence;

const sqlitePath = process.argv[2] ?? 'bot.db';
const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });

function rows(table: string): Row[] {
  const exists = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  return exists ? sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all() as Row[] : [];
}

const text = (value: Value) => (value == null ? null : String(value));
const number = (value: Value) => Number(value ?? 0);
const date = (value: Value) => new Date(number(value));
const groupBy = (list: Row[], ...columns: string[]) => Map.groupBy(list, row => columns.map(column => row[column]).join(':'));

async function upsertAll<T extends Document>(name: CollectionName, documents: T[], keyOf: (document: T) => Partial<T>): Promise<void> {
  const operations = documents.map(document => ({
    replaceOne: { filter: keyOf(document), replacement: document, upsert: true },
  })) as AnyBulkWriteOperation<T>[];
  if (operations.length) await collection<T>(name).bulkWrite(operations);
  console.log(`${name}: ${documents.length}`);
}

async function upsertNumbered<T extends Document & { id: number }>(name: Sequenced, documents: T[]): Promise<void> {
  await upsertAll(name, documents, ({ id }) => ({ id }) as Partial<T>);
  await raiseCounter(name, Math.max(0, ...documents.map(document => document.id)));
}

const byGuild = <T extends { guildId: string }>({ guildId }: T) => ({ guildId }) as Partial<T>;
const byGuildUser = <T extends { guildId: string; userId: string }>({ guildId, userId }: T) => ({ guildId, userId }) as Partial<T>;

await connectDatabase();
try {
  await upsertAll<GuildConfig & { guildId: string }>('config', rows('config').map(row => ({
    guildId: String(row.guild),
    prefix: text(row.prefix) ?? '?',
    logChannel: text(row.log_channel),
    managerRole: text(row.manager_role),
    testerRole: text(row.tester_role),
    helperRole: text(row.helper_role),
  })), byGuild);

  await upsertAll<Tester>('testers', rows('testers').map(row => ({
    guildId: String(row.guild),
    userId: String(row.user),
    joinedAt: row.joined == null ? null : date(row.joined),
  })), byGuildUser);

  await upsertNumbered<StoredRecord>('records', rows('records').map(row => ({
    id: number(row.id),
    guildId: String(row.guild),
    userId: String(row.user),
    type: String(row.type),
    reason: String(row.reason),
    moderatorId: String(row.mod),
    createdAt: date(row.at),
    active: row.active === 1,
  })));

  const aliases = groupBy(rows('tag_aliases'), 'guild', 'keyword');
  const buttons = groupBy(rows('tag_buttons'), 'guild', 'keyword');
  await upsertAll<StoredTag>('tags', rows('tags').map(row => {
    const key = `${row.guild}:${row.keyword}`;
    return {
      guildId: String(row.guild),
      keyword: String(row.keyword),
      embed: JSON.parse(String(row.data)) as TagData,
      aliases: (aliases.get(key) ?? []).map(alias => String(alias.alias)),
      buttons: (buttons.get(key) ?? []).map(button => ({ label: String(button.label), url: String(button.url) })),
    };
  }), ({ guildId, keyword }) => ({ guildId, keyword }));

  await upsertAll<StoredBlockedWord>('automod', rows('automod').map(row => ({
    guildId: String(row.guild),
    word: String(row.word),
    severity: row.severity as Severity,
  })), ({ guildId, word }) => ({ guildId, word }));

  await upsertNumbered('applications', rows('applications').map(row => ({
    id: number(row.id),
    guildId: String(row.guild),
    userId: String(row.user),
    game: String(row.game),
    experience: String(row.experience),
    status: (text(row.status) ?? 'pending') as ApplicationStatus,
    createdAt: date(row.at),
  })));

  const signups = groupBy(rows('session_signups'), 'session');
  await upsertNumbered<Session>('sessions', rows('sessions').map(row => ({
    id: number(row.id),
    guildId: String(row.guild),
    channelId: String(row.channel),
    game: String(row.game),
    startsAt: number(row.starts),
    hostId: String(row.host),
    started: row.notified === 1,
    signups: (signups.get(String(row.id)) ?? []).map(signup => String(signup.user)),
  })));

  await upsertAll('activity', rows('activity').map(row => ({
    guildId: String(row.guild),
    userId: String(row.user),
    sessionsAttended: number(row.sessions),
  })), byGuildUser);

  const domains = groupBy(rows('allowed_domains'), 'guild');
  const settings = rows('filter_settings');
  const filterGuilds = new Set([...settings.map(row => String(row.guild)), ...domains.keys()]);
  await upsertAll<Partial<FilterSettings> & { guildId: string }>('filters', [...filterGuilds].map(guildId => {
    const row = settings.find(setting => String(setting.guild) === guildId);
    const allowedDomains = (domains.get(guildId) ?? []).map(domain => String(domain.domain));
    if (!row) return { guildId, allowedDomains };
    return {
      guildId,
      spamEnabled: row.spam_on === 1,
      spamLimit: number(row.spam_limit),
      spamSeconds: number(row.spam_seconds),
      spamAction: row.spam_action as Severity,
      linksEnabled: row.links_on === 1,
      linksAction: row.links_action as Severity,
      messageLog: text(row.message_log),
      allowedDomains,
    };
  }), byGuild);

  await upsertNumbered<Announcement>('announcements', rows('announcements').map(row => ({
    id: number(row.id),
    guildId: String(row.guild),
    channelId: String(row.channel),
    title: text(row.title) ?? '',
    body: String(row.body),
    nextAt: number(row.next_at),
    repeatMs: number(row.repeat_ms),
    pingRole: text(row.ping_role),
  })));

  await upsertAll<StoredAccount>('economy', rows('economy').map(row => ({
    guildId: String(row.guild),
    userId: String(row.user),
    balance: number(row.balance),
    lastDaily: number(row.last_daily),
    lastWork: number(row.last_work),
    streak: number(row.streak),
  })), byGuildUser);

  await upsertAll<RobState & { guildId: string; userId: string }>('robState', rows('rob_state').map(row => ({
    guildId: String(row.guild),
    userId: String(row.user),
    lastRob: number(row.last_rob),
    protectedUntil: number(row.protected_until),
  })), byGuildUser);

  await upsertAll<Rig & { guildId: string }>('rigs', rows('rigs').map(row => ({
    guildId: String(row.guild),
    userId: String(row.user),
    mode: row.mode as RigMode,
    rounds: number(row.rounds),
  })), byGuildUser);

  await upsertNumbered<AdminLog & { guildId: string }>('adminLog', rows('admin_log').map(row => ({
    id: number(row.id),
    guildId: String(row.guild),
    adminId: String(row.admin),
    action: String(row.action),
    targetId: text(row.target),
    detail: text(row.detail),
    createdAt: date(row.at),
  })));
} finally {
  await closeDatabase();
  sqlite.close();
}
