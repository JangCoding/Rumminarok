import { hasAnyValidMeld } from './rules';
import { Card, CardLocation, Suit, TableGroup } from './types';

export const STANDARD_SUITS: Exclude<Suit, 'JOKER'>[] = ['S', 'H', 'D', 'C'];

export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
  JOKER: '★',
};

export function rankLabel(rank: number): string {
  if (rank === 0) return 'JK';
  if (rank === 1 || rank === 14) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of STANDARD_SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ id: `${suit}_${rank}`, suit, rank, isJoker: false });
    }
  }
  deck.push({ id: 'JK_1', suit: 'JOKER', rank: 0, isJoker: true });
  deck.push({ id: 'JK_2', suit: 'JOKER', rank: 0, isJoker: true });
  return deck;
}

export function shuffleDeck(cards: Card[], rng: () => number = Math.random): Card[] {
  const arr = cards.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export interface DrawResult {
  drawn: Card[];
  drawPile: Card[];
  discardPile: Card[];
  reshuffled: boolean;
}

/**
 * Draws `count` cards from drawPile, reshuffling discardPile into drawPile when exhausted.
 */
export function drawFromDeck(
  drawPile: Card[],
  discardPile: Card[],
  count: number,
  rng: () => number = Math.random
): DrawResult {
  let nextDraw = drawPile.slice();
  let nextDiscard = discardPile.slice();
  const drawn: Card[] = [];
  let reshuffled = false;

  for (let i = 0; i < count; i++) {
    if (nextDraw.length === 0) {
      if (nextDiscard.length === 0) break;
      nextDraw = shuffleDeck(nextDiscard, rng);
      nextDiscard = [];
      reshuffled = true;
    }
    const card = nextDraw.pop();
    if (card) drawn.push(card);
  }

  return { drawn, drawPile: nextDraw, discardPile: nextDiscard, reshuffled };
}

/**
 * Draws an opening hand guaranteed to contain at least one valid meld when possible.
 */
export function drawGuaranteedStartHand(
  drawPile: Card[],
  discardPile: Card[],
  count: number,
  rng: () => number = Math.random
): DrawResult {
  const pool = [...drawPile, ...discardPile];
  let last: DrawResult = drawFromDeck(pool, [], count, rng);

  for (let attempt = 0; attempt < 24; attempt++) {
    const shuffled = shuffleDeck(pool, rng);
    const candidate = drawFromDeck(shuffled, [], count, rng);
    last = candidate;
    if (hasAnyValidMeld(candidate.drawn)) {
      return candidate;
    }
  }

  return last;
}

export function getCardLocations(
  drawPile: Card[],
  discardPile: Card[],
  hand: Card[],
  tableGroups: TableGroup[]
): Record<string, CardLocation> {
  const locations: Record<string, CardLocation> = {};
  for (const c of drawPile) locations[c.id] = 'deck';
  for (const c of discardPile) locations[c.id] = 'discard';
  for (const c of hand) locations[c.id] = 'hand';
  for (const g of tableGroups) {
    for (const c of g.cards) locations[c.id] = 'table';
  }
  return locations;
}
