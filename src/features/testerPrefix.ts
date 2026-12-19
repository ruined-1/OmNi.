import { MessageFlags, type GuildMember, type Message, type User } from 'discord.js';
import type { CommandContext, ReplyPayload, TesterCommand } from '../types.ts';
import { ignore } from '../utils/helpers.ts';
import { NO_MENTIONS } from '../utils/replies.ts';
import { runCommand } from '../commands/index.ts';
import {
  MAX_REASON_LENGTH, testerInfo, testerInfract, testerList, testerPardon, testerRegister, testerRemove,
} from '../commands/tester.ts';

const PREFIX_PATTERN = /^\.tester[ -](register|infract|pardon|info|list|remove)(?:\s+([\s\S]*))?$/i;
const USER_ARGUMENT_PATTERN = /^(?:<@!?(\d{17,20})>|(\d{17,20}))(?:\s+|$)/;
const FOLLOW_UP_LIFETIME_MS = 10_000;

interface Subcommand {
  command: TesterCommand;
  usage?: string;
  takesUser?: boolean;
}

const SUBCOMMANDS: Record<string, Subcommand> = {
  register: { command: testerRegister, usage: '.tester register @user', takesUser: true },
  infract: { command: testerInfract, usage: '.tester infract @user reason', takesUser: true },
  pardon: { command: testerPardon, usage: '.tester pardon ID' },
  info: { command: testerInfo, usage: '.tester info @user', takesUser: true },
  list: { command: testerList },
  remove: { command: testerRemove, usage: '.tester remove @user', takesUser: true },
};

interface Arguments {
  user?: User;
  reason?: string;
  id?: number;
}

async function parseArguments(message: Message, name: string, { takesUser }: Subcommand, input: string): Promise<Arguments | null> {
  const args: Arguments = {};
  let rest = input;

  if (takesUser) {
    const match = rest.match(USER_ARGUMENT_PATTERN);
    const userId = match?.[1] ?? match?.[2];
    if (!match || !userId) return null;
    const user = await message.client.users.fetch(userId).catch(() => null);
    if (!user) return null;
    args.user = user;
    rest = rest.slice(match[0].length).trim();
  }

  if (name === 'infract') {
    if (!rest || rest.length > MAX_REASON_LENGTH) return null;
    args.reason = rest;
  }

  if (name === 'pardon') {
    if (!/^\d+$/.test(rest)) return null;
    args.id = Number(rest);
  }

  return args;
}

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`Missing option "${name}"`);
  return value;
}

function messageContext(message: Message<true>, member: GuildMember, args: Arguments): CommandContext {
  const send = ({ flags, ...payload }: ReplyPayload) => message.reply({
    allowedMentions: NO_MENTIONS,
    ...payload,
    flags: flags === MessageFlags.IsComponentsV2 ? flags : undefined,
  });

  return {
    guild: message.guild,
    guildId: message.guildId,
    client: message.client,
    user: message.author,
    member,
    memberPermissions: member.permissions,
    options: {
      getUser: name => required(args.user, name),
      getString: name => required(args.reason, name),
      getInteger: name => required(args.id, name),
    },
    reply: send,
    async followUp(payload) {
      const sent = await send(payload);
      setTimeout(() => sent.delete().catch(ignore), FOLLOW_UP_LIFETIME_MS);
    },
  };
}

export async function handleTesterPrefix(message: Message): Promise<boolean> {
  if (message.author.bot || !message.inGuild()) return false;
  const match = message.content.match(PREFIX_PATTERN);
  const name = match?.[1]?.toLowerCase();
  const subcommand = name && SUBCOMMANDS[name];
  if (!match || !name || !subcommand) return false;

  const args = await parseArguments(message, name, subcommand, (match[2] ?? '').trim());
  if (!args) {
    await message.reply({ content: `Usage: \`${subcommand.usage}\``, allowedMentions: NO_MENTIONS });
    return true;
  }

  const member = message.member ?? await message.guild.members.fetch(message.author.id);
  await runCommand(subcommand.command, messageContext(message, member, args));
  return true;
}
