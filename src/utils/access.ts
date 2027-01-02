import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, type RoleSetting } from '../database/config.ts';
import type { Access, CommandContext } from '../types.ts';
import { replyEphemeral } from './replies.ts';

const ACCESS_RULES: Record<Access, { role: RoleSetting; label: string; denied: string }> = {
  manager: { role: 'managerRole', label: 'Tester Managers', denied: 'Tester managers only.' },
  helper: { role: 'helperRole', label: 'Helpers', denied: 'Helper staff only.' },
};

export const accessLabel = (access: Access) => `${ACCESS_RULES[access].label} or Server Manager`;

export type AccessTarget = Pick<CommandContext, 'guildId' | 'member' | 'memberPermissions' | 'reply'>;

export async function hasAccess(target: AccessTarget, access: Access): Promise<boolean> {
  if (target.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const roleId = (await getGuildConfig(target.guildId))[ACCESS_RULES[access].role];
  return roleId !== null && target.member.roles.cache.has(roleId);
}

export const denyAccess = (target: AccessTarget, access: Access) => replyEphemeral(target, ACCESS_RULES[access].denied);
