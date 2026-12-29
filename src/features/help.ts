import { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MessageFlags, type Message } from 'discord.js';

const sections: string[][] = [
  ['# Bot Commands'],
  [
    '## Tester Management',
    '*Tester Managers and Server Managers*',
    '',
    '| Slash Command | Text Command | Description |',
    '|---|---|---|',
    '| `/tester-register user` | `.tester register @user` | Registers a tester |',
    '| `/tester infract user reason` | `.tester infract @user reason` | Adds a strike |',
    '| `/tester-pardon id` | `.tester pardon ID` | Voids an infraction |',
    '| `/tester-info user` | `.tester info @user` | Shows details and infraction IDs |',
    '| `/tester-list` | `.tester list` | Lists testers |',
    '| `/tester-remove user` | `.tester remove @user` | Removes a tester |',
  ],
  [
    '## Moderation',
    '*Staff Members*',
    '',
    '| Command | Description |',
    '|---|---|',
    '| `/kick user [reason]` | Kicks a member |',
    '| `/ban user [reason]` | Bans a user |',
    '| `/unban user_id` | Unbans by ID |',
    '| `/timeout user minutes [reason]` | Times out a member |',
    '| `/untimeout user [reason]` | Ends a timeout |',
    '| `/warn user [reason]` | Warns a member |',
    '| `/history user` | Shows their moderation record |',
    '| `/purge count` | Deletes up to 100 recent messages (under 14 days old) |',
  ],
  [
    '## Automod',
    '',
    '*Server Managers*',
    '| Command | Description |',
    '|---|---|',
    '| `/automod add word severity` | Blocks a word with warn, mute or ban |',
    '| `/automod remove word` | Unblocks a word |',
    '| `/automod list` | Shows blocked words |',
  ],
  [
    '## Helping Hand',
    '*Helper+*',
    '',
    '| Command | Permission | Description |',
    '|---|---|---|',
    '| `/tag-set keyword` | Helper - Staff | Creates or edits an embed |',
    '| `/tag-delete keyword` | Helper - Staff | Deletes an embed |',
    '| `/tag-list` | Everyone | Lists keywords |',
    '| `?keyword` | Everyone | Posts the embed - [CAN BE USED BY ANYONE] |',
  ],
  [
    '## Settings',
    '*Server Managers*',
    '',
    '`/setup [prefix] [log_channel] [manager_role] [tester_role] [helper_role]`',
  ],
];

export async function sendHelp(msg: Message) {
  const container = new ContainerBuilder(); // no accent color = no sidebar
  sections.forEach((lines, i) => {
    if (i) container.addSeparatorComponents(new SeparatorBuilder());
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
  });
  await msg.reply({
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false },
  });
}