import type { SlashInteraction } from '../types.ts';

export type SubcommandHandler = (interaction: SlashInteraction) => Promise<unknown>;

export const routeSubcommands = (handlers: Record<string, SubcommandHandler>) =>
  (interaction: SlashInteraction) => handlers[interaction.options.getSubcommand()]?.(interaction);
