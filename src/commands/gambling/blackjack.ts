import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type ButtonInteraction } from 'discord.js';
import { consumeRig, type RigMode } from '../../database/admin.ts';
import { getAccount, payout, takeBet } from '../../database/economy.ts';
import type { ComponentHandler, SlashInteraction } from '../../types.ts';
import { money, randomInt } from '../../utils/economy.ts';
import { ignore } from '../../utils/helpers.ts';
import { NO_MENTIONS, replyEphemeral } from '../../utils/replies.ts';
import { COLORS, richContainer } from '../../utils/style.ts';
import { MINUTE } from '../../utils/time.ts';
import { cantAfford, gamblingGame, resultColor, resultHeadline, resultStats } from './bets.ts';

const BUTTON_SCOPE = 'bj';
const TURN_LIMIT = 2 * MINUTE;
const BLACKJACK = 21;
const DEALER_STANDS_AT = 17;
const NATURAL_PAYOUT = 2.5;
const NOT_YOUR_GAME = 'This is not your game, or it has already ended.';

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const TEN_VALUE_RANKS = ['10', 'J', 'Q', 'K'];

interface Card {
  rank: string;
  suit: string;
}

interface BlackjackGame {
  id: number;
  guildId: string;
  userId: string;
  bet: number;
  deck: Card[];
  player: Card[];
  dealer: Card[];
  interaction: SlashInteraction;
  timer?: NodeJS.Timeout;
}

interface Result {
  note: string;
  returned: number;
  balance: number;
}

const games = new Map<string, BlackjackGame>();
const starting = new Set<string>();
let nextGameId = 1;

const gameKey = (guildId: string, userId: string) => `${guildId}:${userId}`;
const keyOf = (game: BlackjackGame) => gameKey(game.guildId, game.userId);
const isActive = (game: BlackjackGame) => games.get(keyOf(game)) === game;

function newDeck(): Card[] {
  const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

function handValue(hand: Card[]): number {
  let sum = 0;
  let aces = 0;
  for (const { rank } of hand) {
    if (rank === 'A') {
      aces++;
      sum += 11;
    } else {
      sum += TEN_VALUE_RANKS.includes(rank) ? 10 : Number(rank);
    }
  }
  while (sum > BLACKJACK && aces > 0) {
    sum -= 10;
    aces--;
  }
  return sum;
}

const show = (hand: Card[]) => hand.map(card => `\`${card.rank}${card.suit}\``).join(' ');
const drawInto = (game: BlackjackGame, hand: Card[]) => hand.push(game.deck.pop()!);

const button = (action: string, id: number, label: string, style: ButtonStyle, disabled = false) =>
  new ButtonBuilder().setCustomId(`${BUTTON_SCOPE}:${action}:${id}`).setLabel(label).setStyle(style).setDisabled(disabled);

function view(game: BlackjackGame, result?: Result) {
  const dealer = result ? `${show(game.dealer)} (${handValue(game.dealer)})` : `${show([game.dealer[0]!])} \`??\``;
  const hands = `🎩 **Dealer** ${dealer}\n\n🧑 **You** ${show(game.player)} (${handValue(game.player)})`;
  const container = richContainer({
    user: game.interaction.user, icon: '🃏', title: 'Blackjack Table',
    headline: result ? resultHeadline(game.bet, result.returned) : '🎩 Your move',
    body: result ? `${hands}\n\n${result.note}` : hands,
    stats: result ? resultStats(game.bet, result.returned, result.balance) : [['💰', 'Bet', money(game.bet)]],
    color: result ? resultColor(game.bet, result.returned) : COLORS.felt,
  });
  if (!result) {
    container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('hit', game.id, 'Hit', ButtonStyle.Primary),
      button('stand', game.id, 'Stand', ButtonStyle.Secondary),
      button('double', game.id, 'Double Down', ButtonStyle.Success, game.player.length !== 2)));
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: NO_MENTIONS };
}

function outcome(game: BlackjackGame, natural: boolean): { returned: number; note: string } {
  const player = handValue(game.player);
  const dealer = handValue(game.dealer);
  if (natural) {
    return dealer === BLACKJACK
      ? { returned: game.bet, note: 'Both have blackjack. Push.' }
      : { returned: Math.floor(game.bet * NATURAL_PAYOUT), note: '✨ **Blackjack!** Pays 3:2 ✨' };
  }
  if (player > BLACKJACK) return { returned: 0, note: 'You busted.' };
  if (dealer > BLACKJACK) return { returned: game.bet * 2, note: 'The dealer busted. You win!' };
  if (player > dealer) return { returned: game.bet * 2, note: 'You beat the dealer!' };
  if (player === dealer) return { returned: game.bet, note: 'Push.' };
  return { returned: 0, note: 'The dealer wins.' };
}

// Plays out the dealer, pays the player and ends the game
async function finish(game: BlackjackGame, natural = false, prefix = ''): Promise<Result> {
  clearTimeout(game.timer);
  games.delete(keyOf(game));

  if (handValue(game.player) <= BLACKJACK && !natural) {
    while (handValue(game.dealer) < DEALER_STANDS_AT) drawInto(game, game.dealer);
  }
  const { returned, note } = outcome(game, natural);
  const balance = returned > 0
    ? await payout(game.guildId, game.userId, returned)
    : (await getAccount(game.guildId, game.userId)).balance;
  return { note: prefix + note, returned, balance };
}

function restartTurnTimer(game: BlackjackGame): void {
  clearTimeout(game.timer);
  game.timer = setTimeout(async () => {
    if (!isActive(game)) return;
    const result = await finish(game, false, '⏰ Out of time, so you stand.\n');
    await game.interaction.editReply(view(game, result)).catch(ignore);
  }, TURN_LIMIT);
  game.timer.unref();
}

function takeCard(deck: Card[], matches: (card: Card) => boolean): Card {
  const index = deck.findIndex(matches);
  return deck.splice(index === -1 ? deck.length - 1 : index, 1)[0]!;
}
const isTen = (card: Card) => TEN_VALUE_RANKS.includes(card.rank);
const ofRank = (rank: string) => (card: Card) => card.rank === rank;

function deal(rig: RigMode | null): Pick<BlackjackGame, 'deck' | 'player' | 'dealer'> {
  const deck = newDeck();
  if (!rig) return { deck, player: [deck.pop()!, deck.pop()!], dealer: [deck.pop()!, deck.pop()!] };
  const win = rig === 'win';
  const player = [takeCard(deck, isTen), takeCard(deck, win ? isTen : ofRank('6'))];
  const dealer = win
    ? [takeCard(deck, ofRank('6')), takeCard(deck, isTen)]
    : [takeCard(deck, isTen), takeCard(deck, ofRank('9'))];
  // The end of the deck is drawn first: stack it so hitting, standing or doubling all end the same way.
  deck.push(takeCard(deck, isTen), takeCard(deck, isTen));
  if (win) deck.push(takeCard(deck, ofRank('A')));
  return { deck, player, dealer };
}

async function startGame(interaction: SlashInteraction, bet: number): Promise<unknown> {
  const { guildId, user } = interaction;
  if (!await takeBet(guildId, user.id, bet)) return cantAfford(interaction, bet);

  const game: BlackjackGame = {
    id: nextGameId++, guildId, userId: user.id, bet, ...deal(await consumeRig(guildId, user.id)), interaction,
  };
  games.set(keyOf(game), game);
  if (handValue(game.player) === BLACKJACK) return interaction.reply(view(game, await finish(game, true)));
  restartTurnTimer(game);
  return interaction.reply(view(game));
}

const blackjack = gamblingGame({
  name: 'blackjack',
  description: 'Play a hand of blackjack',
  async play(interaction, bet) {
    const key = gameKey(interaction.guildId, interaction.user.id);
    if (games.has(key) || starting.has(key)) return replyEphemeral(interaction, 'You already have a blackjack game running.');
    starting.add(key);
    try {
      return await startGame(interaction, bet);
    } finally {
      starting.delete(key);
    }
  },
});

type Move = (interaction: ButtonInteraction<'cached'>, game: BlackjackGame) => Promise<unknown>;

const MOVES: Record<string, Move> = {
  async hit(interaction, game) {
    drawInto(game, game.player);
    if (handValue(game.player) >= BLACKJACK) return interaction.update(view(game, await finish(game)));
    restartTurnTimer(game);
    return interaction.update(view(game));
  },
  stand: async (interaction, game) => interaction.update(view(game, await finish(game))),
  async double(interaction, game) {
    if (game.player.length !== 2 || !await takeBet(game.guildId, game.userId, game.bet))
      return replyEphemeral(interaction, `You cannot double down (you need ${money(game.bet)} more).`);
    if (!isActive(game)) {
      await payout(game.guildId, game.userId, game.bet);
      return replyEphemeral(interaction, NOT_YOUR_GAME);
    }
    game.bet *= 2;
    drawInto(game, game.player);
    return interaction.update(view(game, await finish(game)));
  },
};

export const blackjackButtons: ComponentHandler = {
  scope: BUTTON_SCOPE,
  async button(interaction, [action = '', id]) {
    const game = games.get(gameKey(interaction.guildId, interaction.user.id));
    const move = MOVES[action];
    if (!game || String(game.id) !== id || !move) return replyEphemeral(interaction, NOT_YOUR_GAME);
    return move(interaction, game);
  },
};

export const blackjackCommands = [blackjack];
