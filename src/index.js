import { Client, Events, GatewayIntentBits as G } from 'discord.js';
import tester from './tester.js';
import moderation from './moderation.js';
import helper, { saveTag, onMessage } from './helper.js';
import { reply } from './util.js';
import { startWeb } from './web.js';
import automod from './automod.js';

const commands = new Map([...tester, ...moderation, ...helper, ...automod].map(c => [c.data.name, c]));
const client = new Client({ intents: [G.Guilds, G.GuildMessages, G.MessageContent] });

client.once(Events.ClientReady, async c => {
  await c.application.commands.set([...commands.values()].map(x => x.data.toJSON()), process.env.GUILD_ID);
  console.log(`Ready as ${c.user.tag}`);
});

client.on(Events.InteractionCreate, async i => {
  if (!i.inCachedGuild()) return;
  try {
    if (i.isChatInputCommand()) await commands.get(i.commandName)?.run(i);
    else if (i.isModalSubmit() && i.customId.startsWith('tag:')) await saveTag(i);
  } catch (err) {
    console.error(err);
    if (!i.replied) await reply(i, 'Something went wrong. Check my permissions and the console.').catch(() => {});
  }
});

client.on(Events.MessageCreate, m => onMessage(m).catch(console.error));
startWeb(client);
process.once('SIGTERM', async () => { await client.destroy(); process.exit(0); });
client.login(process.env.DISCORD_TOKEN).catch(err => { console.error(err); process.exit(1); });
