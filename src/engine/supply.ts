import { shuffleDeck } from './deck';
import { Card, RevealState, SupplyCardPreview, SupplyOptions, SupplyPack } from './types';

function rollReveal(rng: () => number): RevealState {
  const r = rng();
  // suit_only 40%, rank_only 40%, hidden 20%
  if (r < 0.4) return 'suit_only';
  if (r < 0.8) return 'rank_only';
  return 'hidden';
}

/**
 * Generates supply pack choices without mutating drawPile or discardPile.
 * Defaults to 1-card (78%) or 2-card (22%) packs with partial reveals.
 * Jokers are strictly restricted to `'hidden'` (all-random) slots so they never leak hints.
 */
export function generateSupplyChoices(
  drawPile: Card[],
  discardPile: Card[],
  rng: () => number = Math.random,
  options?: SupplyOptions
): SupplyPack[] {
  const choiceCount = options?.choiceCount ?? 3;
  const doubleChance = options?.doubleChance ?? 0.22;
  const extraDraw = options?.extraDraw ?? 0;

  const virtualPool = [...shuffleDeck(discardPile, rng), ...drawPile];
  const pool = virtualPool.slice();

  const pullCard = (reveal: RevealState, pickedIds: Set<string>): { card: Card; reveal: RevealState } | null => {
    const pickFrom = (src: Card[], allowJoker: boolean, removeFromSrc: boolean): Card | null => {
      for (let i = src.length - 1; i >= 0; i--) {
        const candidate = src[i];
        if (pickedIds.has(candidate.id)) continue;
        if (!allowJoker && candidate.isJoker) continue;
        if (removeFromSrc) src.splice(i, 1);
        return candidate;
      }
      return null;
    };

    if (reveal === 'hidden') {
      const fromPool = pickFrom(pool, true, true);
      if (fromPool) return { card: fromPool, reveal: 'hidden' };
      const fallback = shuffleDeck(virtualPool, rng).find((c) => !pickedIds.has(c.id)) ?? null;
      return fallback ? { card: fallback, reveal: 'hidden' } : null;
    }

    // suit_only / rank_only: prefer a non-Joker card so Jokers never leak!
    const nonJoker = pickFrom(pool, false, true);
    if (nonJoker) return { card: nonJoker, reveal };

    const fallbackNonJoker =
      shuffleDeck(virtualPool, rng).find((c) => !pickedIds.has(c.id) && !c.isJoker) ?? null;
    if (fallbackNonJoker) return { card: fallbackNonJoker, reveal };

    // Last resort (only Jokers left in entire deck): force hidden reveal
    const onlyJoker =
      pickFrom(pool, true, true) ??
      shuffleDeck(virtualPool, rng).find((c) => !pickedIds.has(c.id)) ??
      null;
    return onlyJoker ? { card: onlyJoker, reveal: 'hidden' } : null;
  };

  const packs: SupplyPack[] = [];
  for (let i = 0; i < choiceCount; i++) {
    const isDouble = rng() < doubleChance;
    const kind: SupplyPack['kind'] = isDouble ? 'pack_2' : 'pack_1';
    const count = (isDouble ? 2 : 1) + extraDraw;
    const pickedIds = new Set<string>();
    const cards: SupplyCardPreview[] = [];

    for (let j = 0; j < count; j++) {
      const desiredReveal = rollReveal(rng);
      const pulled = pullCard(desiredReveal, pickedIds);
      if (!pulled) break;
      pickedIds.add(pulled.card.id);
      cards.push(pulled);
    }

    packs.push({
      id: `pack_${i}_${Date.now()}_${Math.floor(rng() * 10000)}`,
      kind,
      cards,
    });
  }

  return packs;
}

/**
 * Removes the selected card IDs from drawPile/discardPile when a player claims a SupplyPack.
 */
export function claimSupplyPack(
  drawPile: Card[],
  discardPile: Card[],
  pack: SupplyPack
): { claimed: Card[]; drawPile: Card[]; discardPile: Card[] } {
  const claimedIds = new Set(pack.cards.map((p) => p.card.id));
  const nextDraw = drawPile.filter((c) => !claimedIds.has(c.id));
  const nextDiscard = discardPile.filter((c) => !claimedIds.has(c.id));
  const claimed = pack.cards.map((p) => p.card);
  return { claimed, drawPile: nextDraw, discardPile: nextDiscard };
}
