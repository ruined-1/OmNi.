import { existsSync, writeFileSync } from 'node:fs';
import { REST, Routes, type APIMessage } from 'discord.js';
import { env } from '../env.ts';
import { describeError } from '../utils/helpers.ts';
import { BACKUP_FILE_NAME, MESSAGES_SEARCHED, isSqliteDatabase } from './backupFile.ts';

export type RestoreOutcome = 'skipped' | 'restored' | 'fresh' | 'failed';

async function downloadLatestBackup(channelId: string): Promise<Buffer | null> {
  const rest = new REST().setToken(env.discordToken);
  const messages = await rest.get(Routes.channelMessages(channelId), {
    query: new URLSearchParams({ limit: String(MESSAGES_SEARCHED) }),
  }) as APIMessage[];
  const file = messages.flatMap(message => message.attachments).find(attachment => attachment.filename === BACKUP_FILE_NAME);
  if (!file) return null;

  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!isSqliteDatabase(data)) throw new Error('Backup is not a database');
  return data;
}

export async function restoreDatabaseFromBackup(): Promise<RestoreOutcome> {
  const { backupChannelId, dbPath } = env;
  if (!backupChannelId || dbPath === ':memory:' || existsSync(dbPath)) return 'skipped';

  try {
    const data = await downloadLatestBackup(backupChannelId);
    if (!data) {
      console.log('No backup found, starting fresh.');
      return 'fresh';
    }
    writeFileSync(dbPath, data);
    console.log('Restored database from backup.');
    return 'restored';
  } catch (err) {
    console.error('Restore failed, backups disabled:', describeError(err));
    return 'failed';
  }
}
