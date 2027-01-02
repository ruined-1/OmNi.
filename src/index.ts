import { Client, Events, GatewayIntentBits } from 'discord.js';
import { onInteraction, onMessage, onMessageDelete, onMessageEdit, registerCommands } from './bot/events.ts';
import { startHealthServer } from './bot/healthServer.ts';
import { closeDatabase, connectDatabase } from './database/connection.ts';
import { env } from './env.ts';
import { startAnnouncementTimer } from './features/announcements.ts';
import { startSessionTimer } from './features/testerPrograms.ts';

async function main(): Promise<void> {
  await connectDatabase();
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });

  client.once(Events.ClientReady, async readyClient => {
    await registerCommands(readyClient);
    startSessionTimer(readyClient);
    startAnnouncementTimer(readyClient);
  });
  client.on(Events.InteractionCreate, onInteraction);
  client.on(Events.MessageCreate, onMessage);
  client.on(Events.MessageUpdate, onMessageEdit);
  client.on(Events.MessageDelete, onMessageDelete);

  startHealthServer(client);
  process.once('SIGTERM', async () => {
    await client.destroy();
    await closeDatabase();
    process.exit(0);
  });

  await client.login(env.discordToken);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
