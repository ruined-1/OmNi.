import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, type RoleColumn } from '../database/config.ts';
import type { Access, CommandContext } from '../types.ts';
import { replyEphemeral } from './replies.ts';

const ACCESS_RULES: Record<Access, { role: RoleColumn; label: string; denied: string }> = {
  manager: { role: 'manager_role', label: 'Tester Managers', denied: 'Tester managers only.' },
  helper: { role: 'helper_role', label: 'Helpers', denied: 'Helper staff only.' },
};

export const accessLabel = (access: Access) => `${ACCESS_RULES[access].label} or Server Manager`;

export type AccessTarget = Pick<CommandContext, 'guildId' | 'member' | 'memberPermissions' | 'reply'>;

export function hasAccess(target: AccessTarget, access: Access): boolean {
  if (target.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const roleId = getGuildConfig(target.guildId)[ACCESS_RULES[access].role];
  return roleId !== null && target.member.roles.cache.has(roleId);
}

export const denyAccess = (target: AccessTarget, access: Access) => replyEphemeral(target, ACCESS_RULES[access].denied);
