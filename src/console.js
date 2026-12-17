import { Client, Events, GatewayIntentBits as G, ChannelType } from 'discord.js';
import readline from 'node:readline';

const client = new Client({ intents: [G.Guilds, G.GuildMessages, G.MessageContent] });
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let guild, channel, showAll = false;

// Strip terminal control characters so a message can't mess with your terminal
const clean = s => s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '');

// Print above the line you're typing without breaking it
const out = text => {
  readline.clearLine(process.stdout, 0);
  readline.cursorTo(process.stdout, 0);
  console.log(text);
  rl.prompt(true);
};

const time = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmt = m => {
  const extra = [
    m.attachments.size && `[${m.attachments.size} file(s)]`,
    (m.embeds.length || m.components.length) && '[embed]',
  ].filter(Boolean).join(' ');
  const where = showAll ? `#${m.channel.name} ` : '';
  return clean(`${time(m.createdAt)} ${where}${m.member?.displayName ?? m.author.username}: ${m.content} ${extra}`.trimEnd());
};

const textChannels = () => [...guild.channels.cache
  .filter(c => c.type === ChannelType.GuildText).values()]
  .sort((a, b) => a.name.localeCompare(b.name));

async function history(n) {
  if (!channel) return out('Join a channel first: /join <number|name>');
  const msgs = await channel.messages.fetch({ limit: Math.min(n, 50) })
    .catch(e => out(`Could not read messages: ${e.message}`));
  if (!msgs) return;
  out(`--- #${channel.name} ---`);
  [...msgs.values()].reverse().forEach(m => out(fmt(m)));
}

async function join(arg) {
  const list = textChannels();
  const found = list[Number(arg) - 1] ?? list.find(c => c.id === arg || c.name === arg.replace(/^#/, ''));
  if (!found) return out('No such channel. Type /channels');
  channel = found;
  rl.setPrompt(`#${found.name} > `);
  await history(10);
}

client.once(Events.ClientReady, async c => {
  guild = await c.guilds.fetch(process.env.GUILD_ID);
  await guild.channels.fetch();
  console.log(`Logged in as ${c.user.tag} in ${guild.name}.`);
  console.log('Commands: /channels  /join <number|name>  /history [n]  /all  /say <text>  /quit');
  rl.prompt();
});

client.on(Events.MessageCreate, m => {
  if (m.guildId !== guild?.id) return;
  if (m.channelId === channel?.id || showAll) out(fmt(m));
});

rl.setPrompt('> ');
rl.on('line', async line => {
  const text = line.trim();
  if (!text) return rl.prompt();
  const [cmd, ...args] = text.split(/\s+/);
  try {
    if (cmd === '/channels') out(textChannels().map((c, i) => `${i + 1}. #${c.name}`).join('\n'));
    else if (cmd === '/join') await join(args.join(' '));
    else if (cmd === '/history') await history(Number(args[0]) || 10);
    else if (cmd === '/all') { showAll = !showAll; out(`Showing ${showAll ? 'all channels' : 'current channel only'}`); }
    else if (cmd === '/quit') { await client.destroy(); process.exit(0); }
        else if (cmd === '/dm') {
      const body = text.slice(3).trim();
      if (!process.env.DM_USER_ID) out('Set DM_USER_ID in your .env first.');
      else if (!body) out('Usage: /dm <text>');
      else {
        const user = await client.users.fetch(process.env.DM_USER_ID);
        await user.send({ content: body, allowedMentions: { parse: [] } });
        out(clean(`${time(new Date())} [DM -> ${user.username}]: ${body}`));
      }
    }
    else if (!channel) out('Join a channel first: /join <number|name>');
    else if (text.startsWith('/') && cmd !== '/say') out('Unknown command. To send text starting with /, use /say <text>');
    else await channel.send({
      content: cmd === '/say' ? text.slice(5) : text,
      allowedMentions: { parse: ['users'] },
    });
  } catch (err) {
    out(`Error: ${err.message}`);
  }
  rl.prompt(true);
});
rl.on('close', async () => { await client.destroy(); process.exit(0); });

client.login(process.env.DISCORD_TOKEN).catch(err => { console.error(err.message); process.exit(1); });