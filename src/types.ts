import type {
  AutocompleteInteraction, ButtonInteraction, ChatInputCommandInteraction, Client, ContainerBuilder, Guild, GuildMember,
  MessageFlags, MessageMentionOptions, ModalSubmitInteraction, PermissionsBitField,
  RESTPostAPIChatInputApplicationCommandsJSONBody, StringSelectMenuInteraction, User, UserSelectMenuInteraction,
} from 'discord.js';

export interface ReplyPayload {
  content?: string;
  components?: ContainerBuilder[];
  flags?: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2;
  allowedMentions?: MessageMentionOptions;
}

export interface Replyable {
  reply(payload: ReplyPayload): Promise<unknown>;
}

export interface CommandContext extends Replyable {
  guild: Guild;
  guildId: string;
  client: Client<true>;
  user: User;
  member: GuildMember;
  memberPermissions: Readonly<PermissionsBitField>;
  options: {
    getUser(name: string, required: true): User;
    getString(name: string, required: true): string;
    getInteger(name: string, required: true): number;
  };
  followUp(payload: ReplyPayload): Promise<unknown>;
}

export type SlashInteraction = ChatInputCommandInteraction<'cached'>;
export type Access = 'manager' | 'helper';

export type CommandCategory =
  | 'Tester Management' | 'Moderation' | 'Keyword Embeds' | 'Automod' | 'Announcements'
  | 'Economy' | 'Gambling' | 'Settings' | 'Admin';

export interface SlashCommand<Ctx = SlashInteraction> {
  data: { readonly name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  category: CommandCategory;
  access?: Access;
  textCommand?: string;
  hidden?: boolean;
  run(ctx: Ctx): unknown;
  autocomplete?(interaction: AutocompleteInteraction<'cached'>): Promise<unknown>;
}

export type TesterCommand = SlashCommand<CommandContext>;

type ComponentMethod<Interaction> = (interaction: Interaction, args: string[]) => Promise<unknown>;

export interface ComponentHandler {
  scope: string;
  button?: ComponentMethod<ButtonInteraction<'cached'>>;
  modal?: ComponentMethod<ModalSubmitInteraction<'cached'>>;
  stringSelect?: ComponentMethod<StringSelectMenuInteraction<'cached'>>;
  userSelect?: ComponentMethod<UserSelectMenuInteraction<'cached'>>;
}
