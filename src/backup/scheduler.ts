import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client, SendableChannels } from 'discord.js';
import { snapshotDatabase } from '../database/connection.ts';
import { env } from '../env.ts';
import { describeError, ignore } from '../utils/helpers.ts';
import { BACKUP_FILE_NAME, MESSAGES_SEARCHED } from './backupFile.ts';
import type { RestoreOutcome } from './restore.ts';

const SNAPSHOT_PATH = join(tmpdir(), 'omni-backup-snapshot.db');
const BACKUPS_KEPT = 5;
const INTERVAL_MINUTES = 5;

export interface DatabaseBackups {
  backupNow(): Promise<void>;
  start(): void;
}

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function takeSnapshot(): Buffer {
  rmSync(SNAPSHOT_PATH, { force: true });
  try {
    snapshotDatabase(SNAPSHOT_PATH);
    return readFileSync(SNAPSHOT_PATH);
  } finally {
    rmSync(SNAPSHOT_PATH, { force: true });
  }
}

async function pruneOldBackups(client: Client, channel: SendableChannels): Promise<void> {
  const messages = await channel.messages.fetch({ limit: MESSAGES_SEARCHED });
  const backups = [...messages.values()].filter(message =>
    message.author.id === client.user?.id && message.attachments.some(file => file.name === BACKUP_FILE_NAME));
  for (const outdated of backups.slice(BACKUPS_KEPT)) await outdated.delete().catch(ignore);
}

export function createDatabaseBackups(client: Client, restoreOutcome: RestoreOutcome): DatabaseBackups {
  const enabled = restoreOutcome !== 'failed';
  let lastUploadedHash: string | undefined;

  async function backupNow(): Promise<void> {
    const channelId = env.backupChannelId;
    if (!channelId || !enabled) return;
    try {
      const data = takeSnapshot();
      const hash = sha256(data);
      if (hash === lastUploadedHash) return;

      const channel = await client.channels.fetch(channelId);
      if (!channel?.isSendable()) throw new Error('Backup channel is not a text channel');
      await channel.send({ content: new Date().toISOString(), files: [{ attachment: data, name: BACKUP_FILE_NAME }] });
      lastUploadedHash = hash;
      await pruneOldBackups(client, channel);
    } catch (err) {
      console.error('Backup failed:', describeError(err));
    }
  }

  return {
    backupNow,
    start: () => void setInterval(backupNow, INTERVAL_MINUTES * 60_000).unref(),
  };
}
