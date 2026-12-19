import readline from 'node:readline';
import { ChannelType, Client, Events, GatewayIntentBits, type Guild, type Message, type TextChannel } from 'discord.js';
import { requireEnv } from './env.ts';
import { describeError } from './utils/helpers.ts';

const HISTORY_DEFAULT = 10;
const HISTORY_MAX = 50;
const HELP = 'Commands: /channels  /join <number|name>  /history [n]  /all  /say <text>  /quit';
const JOIN_HINT = 'Join a channel first: /join <number|name>';
const CONTROL_CHARACTERS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

interface ConsoleState {
  guild: Guild | null;
  channel: TextChannel | null;
  showAll: boolean;
}

const state: ConsoleState = { guild: null, channel: null, showAll: false };
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});
const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });

const sanitize = (text: string) => text.replace(CONTROL_CHARACTERS, '');

function print(text: string): void {
  readline.clearLine(process.stdout, 0);
  readline.cursorTo(process.stdout, 0);
  console.log(text);
  terminal.prompt(true);
}

const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function formatMessage(message: Message<true>): string {
  const extras = [
    message.attachments.size ? `[${message.attachments.size} file(s)]` : '',
    message.embeds.length || message.components.length ? '[embed]' : '',
  ].filter(Boolean).join(' ');
  const location = state.showAll ? `#${message.channel.name} ` : '';
  const author = message.member?.displayName ?? message.author.username;
  return sanitize(`${formatTime(message.createdAt)} ${location}${author}: ${message.content} ${extras}`.trimEnd());
}

function textChannels(): TextChannel[] {
  if (!state.guild) return [];
  return [...state.guild.channels.cache
    .filter((channel): channel is TextChannel => channel.type === ChannelType.GuildText)
    .values()]
    .sort((a, b) => a.name.localeCompare(b.name));
}

function listChannels(): void {
  print(textChannels().map((channel, index) => `${index + 1}. #${channel.name}`).join('\n'));
}

async function showHistory(count: number): Promise<void> {
  const { channel } = state;
  if (!channel) return print(JOIN_HINT);
  try {
    const messages = await channel.messages.fetch({ limit: Math.min(count, HISTORY_MAX) });
    print(`--- #${channel.name} ---`);
    [...messages.values()].reverse().forEach(message => print(formatMessage(message)));
  } catch (err) {
    print(`Could not read messages: ${describeError(err)}`);
  }
}

async function joinChannel(query: string): Promise<void> {
  const channels = textChannels();
  const name = query.replace(/^#/, '');
  const found = channels[Number(query) - 1] ?? channels.find(channel => channel.id === query || channel.name === name);
  if (!found) return print('No such channel. Type /channels');
  state.channel = found;
  terminal.setPrompt(`#${found.name} > `);
  await showHistory(HISTORY_DEFAULT);
}

function toggleShowAll(): void {
  state.showAll = !state.showAll;
  print(`Showing ${state.showAll ? 'all channels' : 'current channel only'}`);
}

async function sendText(content: string): Promise<void> {
  if (!state.channel) return print(JOIN_HINT);
  await state.channel.send({ content, allowedMentions: { parse: ['users'] } });
}

async function shutdown(): Promise<never> {
  await client.destroy();
  process.exit(0);
}

async function handleLine(text: string): Promise<void> {
  const [command, ...args] = text.split(/\s+/);
  switch (command) {
    case '/channels': return listChannels();
    case '/join': return joinChannel(args.join(' '));
    case '/history': return showHistory(Number(args[0]) || HISTORY_DEFAULT);
    case '/all': return toggleShowAll();
    case '/quit': return shutdown();
    case '/say': return sendText(text.slice('/say '.length));
  }
  if (!state.channel) return print(JOIN_HINT);
  if (text.startsWith('/')) return print('Unknown command. To send text starting with /, use /say <text>');
  await sendText(text);
}

client.once(Events.ClientReady, async readyClient => {
  state.guild = await readyClient.guilds.fetch(requireEnv('GUILD_ID'));
  await state.guild.channels.fetch();
  console.log(`Logged in as ${readyClient.user.tag} in ${state.guild.name}.`);
  console.log(HELP);
  terminal.prompt();
});

client.on(Events.MessageCreate, message => {
  if (!message.inGuild() || message.guildId !== state.guild?.id) return;
  if (state.showAll || message.channelId === state.channel?.id) print(formatMessage(message));
});

terminal.setPrompt('> ');
terminal.on('line', async line => {
  const text = line.trim();
  if (!text) return terminal.prompt();
  try {
    await handleLine(text);
  } catch (err) {
    print(`Error: ${describeError(err)}`);
  }
  terminal.prompt(true);
});
terminal.on('close', shutdown);

client.login(requireEnv('DISCORD_TOKEN')).catch(err => {
  console.error(describeError(err));
  process.exit(1);
});
