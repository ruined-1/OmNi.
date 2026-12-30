import { Client, Events, GatewayIntentBits } from 'discord.js';
import { restoreDatabaseFromBackup } from './backup/restore.ts';
import { createDatabaseBackups } from './backup/scheduler.ts';
import { onInteraction, onMessage, onMessageEdit, registerCommands } from './bot/events.ts';
import { startHealthServer } from './bot/healthServer.ts';
import { startSessionTimer } from './features/testerPrograms.ts';
import { onMessageDelete } from './bot/events.ts';
import { startAnnouncementTimer } from './features/announcements.ts';
import { env } from './env.ts';

async function main(): Promise<void> {
  const restoreOutcome = await restoreDatabaseFromBackup();
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });
  const backups = createDatabaseBackups(client, restoreOutcome);

  client.once(Events.ClientReady, async readyClient => {
    await registerCommands(readyClient);
    backups.start();
    startSessionTimer(readyClient);
    startAnnouncementTimer(readyClient);
  });
  client.on(Events.InteractionCreate, onInteraction);
  client.on(Events.MessageCreate, onMessage);
  client.on(Events.MessageUpdate, onMessageEdit);
  client.on(Events.MessageDelete, onMessageDelete);

  startHealthServer(client);
  process.once('SIGTERM', async () => {
    await backups.backupNow();
    await client.destroy();
    process.exit(0);
  });

  await client.login(env.discordToken);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
