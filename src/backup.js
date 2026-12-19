import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { db } from './db.js';
import { restoreOk, NAME } from './restore.js';

const TMP = 'backup-snapshot.db';
const KEEP = 5;
let lastHash;

export async function backup(client) {
  const id = process.env.BACKUP_CHANNEL_ID;
  if (!id || !restoreOk) return;
  try {
    rmSync(TMP, { force: true });
    db.exec(`VACUUM INTO '${TMP}'`);
    const data = readFileSync(TMP);
    const hash = createHash('sha256').update(data).digest('hex');
    if (hash === lastHash) return; // nothing changed

    const channel = await client.channels.fetch(id);
    await channel.send({ content: new Date().toISOString(), files: [{ attachment: data, name: NAME }] });
    lastHash = hash;

    const msgs = await channel.messages.fetch({ limit: 50 });
    const mine = [...msgs.values()].filter(m => m.author.id === client.user.id
      && m.attachments.some(a => a.name === NAME));
    for (const old of mine.slice(KEEP)) await old.delete().catch(() => {});
  } catch (err) {
    console.error('Backup failed:', err.message);
  } finally {
    rmSync(TMP, { force: true });
  }
}

export function startBackups(client, minutes = 5) {
  setInterval(() => backup(client), minutes * 60_000).unref();
}