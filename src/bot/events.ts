import type { Client, Interaction, Message, PartialMessage, RepliableInteraction } from 'discord.js';
import { commands, commandsByName, runCommand } from '../commands/index.ts';
import { env } from '../env.ts';
import { checkMessage } from '../features/automod.ts';
import { handleHelpInteraction, handleHelpTrigger } from '../features/help.ts';
import { handleTagModal, handleTagTrigger, isTagModal } from '../features/tags.ts';
import { handleTesterPrefix } from '../features/testerPrefix.ts';
import { handleProgramInteraction } from '../features/testerPrograms.ts';
import { describeError, ignore } from '../utils/helpers.ts';
import { replyEphemeral } from '../utils/replies.ts';
import { checkFilters } from '../features/filters.ts';
import { logDelete, logEdit } from '../features/messageLog.ts';
import { handleAnnouncementInteraction } from '../features/announcements.ts';
import { handleBetAutocomplete, handleGamblingInteraction } from '../commands/gambling.ts';
import { handleAdminInteraction } from '../commands/admin.ts';

async function runSafely(interaction: RepliableInteraction, task: () => unknown): Promise<void> {
  try {
    await task();
  } catch (err) {
    console.error(err);
    if (!interaction.replied) await replyEphemeral(interaction, 'Something went wrong. Check the console.').catch(ignore);
  }
}

export async function registerCommands(client: Client<true>): Promise<void> {
  const payload = commands.map(command => command.data.toJSON());
  const { guildId } = env;
  try {
    await (guildId ? client.application.commands.set(payload, guildId) : client.application.commands.set(payload));
    console.log(`Ready as ${client.user.tag}`);
  } catch (err) {
    console.error('Could not register commands:', describeError(err));
  }
}

export async function onInteraction(interaction: Interaction): Promise<void> {
  if (!interaction.inCachedGuild()) return;
  if (await handleBetAutocomplete(interaction)) return;
  if (await handleProgramInteraction(interaction)) return;
  if (await handleHelpInteraction(interaction)) return;
  if (await handleAnnouncementInteraction(interaction)) return;
  if (await handleGamblingInteraction(interaction)) return;
  if (await handleAdminInteraction(interaction)) return;
  if (interaction.isChatInputCommand()) {
    const command = commandsByName.get(interaction.commandName);
    if (command) await runSafely(interaction, () => runCommand(command, interaction));
  } else if (interaction.isModalSubmit() && isTagModal(interaction.customId)) {
    await runSafely(interaction, () => handleTagModal(interaction));
  }
}

export async function onMessage(message: Message): Promise<void> {
  try {
    if (await checkMessage(message)) return;
    if (await checkFilters(message)) return;
    if (await handleTesterPrefix(message)) return;
    if (await handleHelpTrigger(message)) return;
    await handleTagTrigger(message);
  } catch (err) {
    console.error(err);
  }
}

export function onMessageEdit(previous: Message | PartialMessage, current: Message): void {
  if (previous.content === current.content) return;
  logEdit(previous, current).catch(console.error);
  checkMessage(current)
    .then(handled => handled || checkFilters(current, true))
    .catch(console.error);
}

export function onMessageDelete(message: Message | PartialMessage): void {
  logDelete(message).catch(console.error);
}
