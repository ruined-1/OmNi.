import type {
  ChatInputCommandInteraction, Client, ContainerBuilder, Guild, GuildMember, MessageFlags,
  MessageMentionOptions, PermissionsBitField, RESTPostAPIChatInputApplicationCommandsJSONBody, User,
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
export type CommandCategory = 'Tester Management' | 'Moderation' | 'Keyword Embeds' | 'Automod' | 'Announcements' | 'Economy' | 'Settings' | 'Gambling' | 'Admin';

export interface SlashCommand<Ctx = SlashInteraction> {
  data: { readonly name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  category: CommandCategory;
  access?: Access;
  textCommand?: string;
  hidden?: boolean;
  run(ctx: Ctx): unknown;
}

export type TesterCommand = SlashCommand<CommandContext>;