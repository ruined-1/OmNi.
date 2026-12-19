import { Client, Events, GatewayIntentBits as G } from 'discord.js';
import tester from './tester.js';
import moderation from './moderation.js';
import helper, { saveTag, onMessage } from './helper.js';
import automod, { checkMessage } from './automod.js';
import infract from './infract.js';
import { onTesterMessage } from './prefix.js';
import { reply } from './util.js';
import { startWeb } from './web.js';
import './restore.js';
import { backup, startBackups } from './backup.js';

const all = [...tester.filter(c => c.data.name !== 'tester-infract'), infract,
  ...moderation, ...helper, ...automod];
const commands = new Map(all.map(c => [c.data.name, c]));
const client = new Client({ intents: [G.Guilds, G.GuildMessages, G.MessageContent] });

client.once(Events.ClientReady, async c => {
  try {
    await c.application.commands.set(all.map(x => x.data.toJSON()), process.env.GUILD_ID);
    console.log(`Ready as ${c.user.tag}`);
    startBackups(c);
  } catch (err) {
    console.error('Could not register commands:', err.message);
  }
});

client.on(Events.InteractionCreate, async i => {
  if (!i.inCachedGuild()) return;
  try {
    if (i.isChatInputCommand()) await commands.get(i.commandName)?.run(i);
    else if (i.isModalSubmit() && i.customId.startsWith('tag:')) await saveTag(i);
  } catch (err) {
    console.error(err);
    if (!i.replied) await reply(i, 'Something went wrong. Check the console.').catch(() => {});
  }
});

client.on(Events.MessageCreate, async m => {
  try {
    if (await checkMessage(m)) return;
    if (!await onTesterMessage(m, commands)) await onMessage(m);
  } catch (err) {
    console.error(err);
  }
});

client.on(Events.MessageUpdate, (old, m) => {
  if (old.content !== m.content) checkMessage(m).catch(console.error);
});

startWeb(client);
process.once('SIGTERM', async () => { await backup(client); await client.destroy(); process.exit(0); });
client.login(process.env.DISCORD_TOKEN).catch(err => { console.error(err); process.exit(1); });