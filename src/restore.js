import { existsSync, writeFileSync } from 'node:fs';
import { REST, Routes } from 'discord.js';

export const NAME = 'bot-backup.db';
export let restoreOk = true;

const path = process.env.DB_PATH || 'bot.db';
const channel = process.env.BACKUP_CHANNEL_ID;

// Runs before the database opens, and only when there is no database file yet
if (channel && !existsSync(path)) {
  try {
    const rest = new REST().setToken(process.env.DISCORD_TOKEN);
    const msgs = await rest.get(Routes.channelMessages(channel),
      { query: new URLSearchParams({ limit: '50' }) });
    const file = msgs.flatMap(m => m.attachments).find(a => a.filename === NAME);
    if (file) {
      const res = await fetch(file.url);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const data = Buffer.from(await res.arrayBuffer());
      if (data.subarray(0, 15).toString() !== 'SQLite format 3') throw new Error('Backup is not a database');
      writeFileSync(path, data);
      console.log('Restored database from backup.');
    } else console.log('No backup found, starting fresh.');
  } catch (err) {
    restoreOk = false;
    console.error('Restore failed, backups disabled:', err.message);
  }
}