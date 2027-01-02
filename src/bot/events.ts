import type {
  AutocompleteInteraction, Client, Interaction, Message, MessageComponentInteraction, ModalSubmitInteraction,
  PartialMessage, RepliableInteraction,
} from 'discord.js';
import { adminPanelHandler } from '../commands/admin.ts';
import { blackjackButtons } from '../commands/gambling/blackjack.ts';
import { commands, commandsByName, runCommand } from '../commands/index.ts';
import { env } from '../env.ts';
import { announcementModalHandler } from '../features/announcements.ts';
import { checkMessage } from '../features/automod.ts';
import { checkFilters } from '../features/filters.ts';
import { handleHelpTrigger, helpMenuHandler } from '../features/help.ts';
import { logDelete, logEdit } from '../features/messageLog.ts';
import { handleTagTrigger, tagModalHandler } from '../features/tags.ts';
import { handleTesterPrefix } from '../features/testerPrefix.ts';
import { applicationHandler, sessionHandler } from '../features/testerPrograms.ts';
import type { ComponentHandler } from '../types.ts';
import { describeError, ignore } from '../utils/helpers.ts';
import { replyEphemeral } from '../utils/replies.ts';

type MessageHandler = (message: Message<true>) => Promise<boolean>;

const MESSAGE_HANDLERS: readonly MessageHandler[] = [
  checkMessage,
  checkFilters,
  handleTesterPrefix,
  handleHelpTrigger,
  handleTagTrigger,
];

const componentHandlers = new Map([
  tagModalHandler,
  helpMenuHandler,
  applicationHandler,
  sessionHandler,
  announcementModalHandler,
  blackjackButtons,
  adminPanelHandler,
].map((handler: ComponentHandler) => [handler.scope, handler]));

const isUserMessage = (message: Message): message is Message<true> => !message.author.bot && message.inGuild();

async function runSafely(interaction: RepliableInteraction, task: () => unknown): Promise<void> {
  try {
    await task();
  } catch (err) {
    console.error(err);
    if (!interaction.replied && !interaction.deferred)
      await replyEphemeral(interaction, 'Something went wrong. Check the console.').catch(ignore);
  }
}

function dispatchComponent(
  handler: ComponentHandler, interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>, args: string[],
): Promise<unknown> | undefined {
  if (interaction.isButton()) return handler.button?.(interaction, args);
  if (interaction.isModalSubmit()) return handler.modal?.(interaction, args);
  if (interaction.isStringSelectMenu()) return handler.stringSelect?.(interaction, args);
  if (interaction.isUserSelectMenu()) return handler.userSelect?.(interaction, args);
  return undefined;
}

async function autocomplete(interaction: AutocompleteInteraction<'cached'>): Promise<void> {
  await commandsByName.get(interaction.commandName)?.autocomplete?.(interaction).catch(console.error);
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
  if (interaction.isAutocomplete()) return autocomplete(interaction);

  if (interaction.isChatInputCommand()) {
    const command = commandsByName.get(interaction.commandName);
    if (command) await runSafely(interaction, () => runCommand(command, interaction));
    return;
  }

  if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
    const [scope = '', ...args] = interaction.customId.split(':');
    const handler = componentHandlers.get(scope);
    if (handler) await runSafely(interaction, () => dispatchComponent(handler, interaction, args));
  }
}

export async function onMessage(message: Message): Promise<void> {
  if (!isUserMessage(message)) return;
  try {
    for (const handle of MESSAGE_HANDLERS) if (await handle(message)) return;
  } catch (err) {
    console.error(err);
  }
}

export function onMessageEdit(previous: Message | PartialMessage, current: Message): void {
  if (previous.content === current.content) return;
  logEdit(previous, current).catch(console.error);
  if (!isUserMessage(current)) return;
  checkMessage(current)
    .then(handled => handled || checkFilters(current, true))
    .catch(console.error);
}

export function onMessageDelete(message: Message | PartialMessage): void {
  logDelete(message).catch(console.error);
}
