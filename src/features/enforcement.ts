import type { GuildMember, Message } from 'discord.js';
import type { Severity } from '../database/automod.ts';
import { addRecord } from '../database/records.ts';
import { ignore } from '../utils/helpers.ts';
import { logToModChannel } from '../utils/modLog.ts';
import { TEXT_DISPLAY_LIMIT, card } from '../utils/replies.ts';
import { MINUTE } from '../utils/time.ts';

const MUTE_DURATION = 10 * MINUTE;
const REASON_LIMIT = 400;
const PAST_TENSE: Record<Severity, string> = { warn: 'warned', mute: 'muted', ban: 'banned' };

export interface Violation {
  label: string;
  severity: Severity;
  cause: string;
  detail: string;
  shown: string;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function userNotice(severity: Severity, cause: string) {
  return card([
    '__**You were automodded.**__',
    `OmNi. has automodded and ${PAST_TENSE[severity]} you due to ${cause}.`,
    '',
    '-# **Think this was a mistake — Let the Staff Team know.**',
  ].join('\n'));
}

async function punish(member: GuildMember, { severity, cause }: Violation, reason: string): Promise<boolean> {
  const notify = () => member.send(userNotice(severity, cause)).catch(ignore);
  try {
    if (severity === 'ban') {
      await notify();
      await member.ban({ reason });
    } else {
      if (severity === 'mute') await member.timeout(MUTE_DURATION, reason);
      await notify();
    }
    await addRecord(member.guild.id, member.id, severity, reason, member.client.user.id);
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

export async function enforce(message: Message<true>, member: GuildMember, violation: Violation): Promise<true> {
  const reason = `${violation.label}: ${violation.detail}`.slice(0, REASON_LIMIT);
  const punished = await punish(member, violation, reason);
  const action = punished ? capitalize(violation.severity) : 'None';
  const summary = [
    `**${violation.label} Triggered by ${message.author}**`,
    `Detected: ${violation.shown}`,
    `Punished: ${punished ? 'Yes' : 'No'}`,
    `Action Taken: ${action}`,
  ].join('\n').slice(0, TEXT_DISPLAY_LIMIT);

  await message.channel.send(card(summary));
  await logToModChannel(message.guild, violation.label, { User: message.author, Action: action, Detected: violation.shown });
  return true;
}
