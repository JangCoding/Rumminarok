import { Card, HeroClassConfig, HeroClassId, MeldEval, MeldType, Suit } from './types';

export const HERO_CLASSES: Record<HeroClassId, HeroClassConfig> = {
  warrior: {
    id: 'warrior',
    name: '전사',
    summary: '모든 족보 +10%',
  },
  rogue: {
    id: 'rogue',
    name: '도적',
    summary: '소형(2~3장) +25%',
  },
  mage: {
    id: 'mage',
    name: '마법사',
    summary: '고티어(4장+) +35%',
  },
};

export const MELD_LABELS: Record<MeldType, string> = {
  two_card: '투카드',
  three_card: '쓰리카드',
  four_card: '포카드',
  short_straight: '숏스트',
  long_straight: '롱스트',
  flush: '플러시',
  full_house: '풀하우스',
  straight_flush: '스티플',
  royal_straight_flush: '로티플',
};

export const MELD_SHOUTS: Record<MeldType, string> = {
  two_card: '투카드!',
  three_card: '쓰리카드!',
  four_card: '포카드!!',
  short_straight: '숏 스트레이트!',
  long_straight: '롱 스트레이트!!',
  flush: '플러시!!',
  full_house: '풀하우스!!',
  straight_flush: '스트레이트 플러시!!!',
  royal_straight_flush: '로열 스트레이트 플러시!!!',
};

const SUIT_ORDER: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3, JOKER: 4 };

/**
 * Used only for sorting cards and picking the highest-value straight window.
 * Ace (rank 1 or 14) is highest; 2..13 keep face value.
 */
export function cardPointValue(rank: number): number {
  if (rank === 1 || rank === 14) return 14;
  return rank;
}

function normalizeCircularRank(rank: number): number {
  return ((rank - 1) % 13) + 1;
}

function invalidEval(): MeldEval {
  return {
    valid: false,
    type: null,
    label: '',
    basePower: 0,
    rankSum: 0,
    multiplier: 0,
    power: 0,
    orderedIds: null,
    jokerSubs: {},
  };
}

function computeClassPower(
  type: MeldType,
  cardCount: number,
  basePower: number,
  heroClass?: HeroClassId
): { multiplier: number; power: number } {
  if (!heroClass) {
    return { multiplier: 1, power: basePower };
  }
  if (heroClass === 'warrior') {
    return { multiplier: 1.1, power: Math.round(basePower * 1.1) };
  }
  if (heroClass === 'rogue') {
    const isSmall =
      type === 'two_card' ||
      type === 'three_card' ||
      (type === 'short_straight' && cardCount === 3);
    if (isSmall) {
      return { multiplier: 1.25, power: Math.round(basePower * 1.25) };
    }
    return { multiplier: 1, power: basePower };
  }
  // mage: high-tier / 4+ card bonus
  const isHighTier =
    type === 'four_card' ||
    type === 'full_house' ||
    type === 'flush' ||
    type === 'long_straight' ||
    type === 'straight_flush' ||
    type === 'royal_straight_flush' ||
    (type === 'short_straight' && cardCount >= 4);
  if (isHighTier) {
    return { multiplier: 1.35, power: Math.round(basePower * 1.35) };
  }
  return { multiplier: 1, power: basePower };
}

function makeEval(
  type: MeldType,
  cardCount: number,
  basePower: number,
  orderedIds: string[],
  jokerSubs: Record<string, number>,
  heroClass?: HeroClassId
): MeldEval {
  const { multiplier, power } = computeClassPower(type, cardCount, basePower, heroClass);
  return {
    valid: true,
    type,
    label: MELD_LABELS[type],
    basePower,
    rankSum: 0,
    multiplier,
    power,
    orderedIds,
    jokerSubs,
  };
}

function hasDuplicateRealCards(nonJokers: Card[]): boolean {
  const seen = new Set<string>();
  for (const c of nonJokers) {
    const key = `${c.suit}_${c.rank}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

interface StraightFit {
  rankSum: number;
  orderedIds: string[];
  jokerSubs: Record<string, number>;
}

/**
 * Checks if the EXACT current order of `cards` forms a circular ascending straight
 * (e.g. [JK, 5, 6] -> JK=4, [5, 6, JK] -> JK=7, [J, Q, K, A, 2]).
 */
function matchExactCircularStraight(cards: Card[]): StraightFit | null {
  const len = cards.length;
  if (len < 3 || len > 13) return null;

  for (let start = 1; start <= 13; start++) {
    let fits = true;
    let sum = 0;
    const jokerSubs: Record<string, number> = {};
    const seenRealRanks = new Set<number>();

    for (let i = 0; i < len; i++) {
      const expected = normalizeCircularRank(start + i);
      const card = cards[i];
      if (card.isJoker) {
        jokerSubs[card.id] = expected;
      } else {
        if (card.rank !== expected || seenRealRanks.has(card.rank)) {
          fits = false;
          break;
        }
        seenRealRanks.add(card.rank);
      }
      sum += cardPointValue(expected);
    }

    if (fits) {
      return {
        rankSum: sum,
        orderedIds: cards.map((c) => c.id),
        jokerSubs,
      };
    }
  }

  return null;
}

/**
 * Finds the best circular consecutive straight (start 1..13, allowing J-Q-K-A-2, etc.).
 * First respects the exact manual card order (so Joker position changes its substituted rank!).
 */
function bestCircularStraight(cards: Card[], nonJokers: Card[], jokers: Card[]): StraightFit | null {
  const len = cards.length;
  if (len < 3 || len > 13) return null;

  const rankMap = new Map<number, Card>();
  for (const c of nonJokers) {
    if (rankMap.has(c.rank)) return null;
    rankMap.set(c.rank, c);
  }

  const exact = matchExactCircularStraight(cards);
  if (exact) return exact;

  let best: StraightFit | null = null;
  for (let start = 1; start <= 13; start++) {
    const seq: number[] = [];
    const seqSet = new Set<number>();
    for (let i = 0; i < len; i++) {
      const r = normalizeCircularRank(start + i);
      seq.push(r);
      seqSet.add(r);
    }

    let fits = true;
    for (const c of nonJokers) {
      if (!seqSet.has(c.rank)) {
        fits = false;
        break;
      }
    }
    if (!fits) continue;

    if (len - nonJokers.length !== jokers.length) continue;

    let sum = 0;
    let jIdx = 0;
    const orderedIds: string[] = [];
    const jokerSubs: Record<string, number> = {};

    for (const r of seq) {
      const real = rankMap.get(r);
      if (real) {
        orderedIds.push(real.id);
      } else {
        const jk = jokers[jIdx++];
        orderedIds.push(jk.id);
        jokerSubs[jk.id] = r;
      }
      sum += cardPointValue(r);
    }

    if (!best || sum > best.rankSum) {
      best = { rankSum: sum, orderedIds, jokerSubs };
    }
  }

  return best;
}

function sameSuitOf(nonJokers: Card[]): Suit | null {
  if (nonJokers.length === 0) return null;
  const first = nonJokers[0].suit;
  for (let i = 1; i < nonJokers.length; i++) {
    if (nonJokers[i].suit !== first) return null;
  }
  return first;
}

function allSameRank(nonJokers: Card[]): number | null {
  if (nonJokers.length === 0) return null;
  const first = nonJokers[0].rank;
  for (let i = 1; i < nonJokers.length; i++) {
    if (nonJokers[i].rank !== first) return null;
  }
  return first;
}

function orderSameRankCards(nonJokers: Card[], jokers: Card[], rank: number) {
  const sortedReal = nonJokers.slice().sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]);
  const jokerSubs: Record<string, number> = {};
  for (const jk of jokers) jokerSubs[jk.id] = rank;
  return {
    orderedIds: [...sortedReal.map((c) => c.id), ...jokers.map((c) => c.id)],
    jokerSubs,
  };
}

function bestFullHouse(nonJokers: Card[], jokers: Card[]): StraightFit | null {
  const grouped: Record<number, Card[]> = {};
  for (const c of nonJokers) {
    if (!grouped[c.rank]) grouped[c.rank] = [];
    grouped[c.rank].push(c);
  }
  const presentRanks = Object.keys(grouped).map(Number);
  if (presentRanks.length > 2) return null;

  let best: StraightFit | null = null;
  const jokerCount = jokers.length;

  for (let r1 = 1; r1 <= 13; r1++) {
    for (let r2 = 1; r2 <= 13; r2++) {
      if (r1 === r2) continue;
      let validRanks = true;
      for (const pr of presentRanks) {
        if (pr !== r1 && pr !== r2) {
          validRanks = false;
          break;
        }
      }
      if (!validRanks) continue;

      const list1 = (grouped[r1] ?? []).slice().sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]);
      const list2 = (grouped[r2] ?? []).slice().sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]);
      if (list1.length > 3 || list2.length > 2) continue;

      const need1 = 3 - list1.length;
      const need2 = 2 - list2.length;
      if (need1 + need2 !== jokerCount) continue;

      const sum = cardPointValue(r1) * 3 + cardPointValue(r2) * 2;
      if (!best || sum > best.rankSum) {
        let jIdx = 0;
        const orderedIds: string[] = [];
        const jokerSubs: Record<string, number> = {};

        for (const c of list1) orderedIds.push(c.id);
        for (let i = 0; i < need1; i++) {
          const jk = jokers[jIdx++];
          orderedIds.push(jk.id);
          jokerSubs[jk.id] = r1;
        }
        for (const c of list2) orderedIds.push(c.id);
        for (let i = 0; i < need2; i++) {
          const jk = jokers[jIdx++];
          orderedIds.push(jk.id);
          jokerSubs[jk.id] = r2;
        }

        best = { rankSum: sum, orderedIds, jokerSubs };
      }
    }
  }

  return best;
}

function buildFlush(nonJokers: Card[], jokers: Card[]): StraightFit {
  const sortedReal = nonJokers.slice().sort((a, b) => cardPointValue(a.rank) - cardPointValue(b.rank));
  const used = new Set<number>();
  for (const c of sortedReal) {
    used.add(c.rank === 1 ? 14 : c.rank);
  }

  const jokerSubs: Record<string, number> = {};
  let jIdx = 0;
  for (let r = 14; r >= 2 && jIdx < jokers.length; r--) {
    if (!used.has(r)) {
      const jk = jokers[jIdx++];
      jokerSubs[jk.id] = r === 14 ? 1 : r;
      used.add(r);
    }
  }
  while (jIdx < jokers.length) {
    const jk = jokers[jIdx++];
    jokerSubs[jk.id] = 1;
  }

  return {
    rankSum: 0,
    orderedIds: [...sortedReal.map((c) => c.id), ...jokers.map((c) => c.id)],
    jokerSubs,
  };
}

function checkRoyalStraightFlush(cards: Card[], nonJokers: Card[], jokers: Card[]): StraightFit | null {
  if (cards.length !== 5 || !sameSuitOf(nonJokers)) return null;
  const royalSeq = [10, 11, 12, 13, 1];
  const royalSet = new Set(royalSeq);
  const rankMap = new Map<number, Card>();
  for (const c of nonJokers) {
    if (!royalSet.has(c.rank) || rankMap.has(c.rank)) return null;
    rankMap.set(c.rank, c);
  }
  if (royalSeq.length - rankMap.size !== jokers.length) return null;

  let exactOk = true;
  const exactSubs: Record<string, number> = {};
  for (let i = 0; i < 5; i++) {
    const card = cards[i];
    if (card.isJoker) {
      exactSubs[card.id] = royalSeq[i];
    } else if (card.rank !== royalSeq[i]) {
      exactOk = false;
      break;
    }
  }
  if (exactOk) {
    return {
      rankSum: 0,
      orderedIds: cards.map((c) => c.id),
      jokerSubs: exactSubs,
    };
  }

  let jIdx = 0;
  const orderedIds: string[] = [];
  const jokerSubs: Record<string, number> = {};
  for (const r of royalSeq) {
    const real = rankMap.get(r);
    if (real) {
      orderedIds.push(real.id);
    } else {
      const jk = jokers[jIdx++];
      orderedIds.push(jk.id);
      jokerSubs[jk.id] = r;
    }
  }
  return {
    rankSum: 0,
    orderedIds,
    jokerSubs,
  };
}

/**
 * Evaluates a set of cards against all 9 flexible Rumminarok melds using FLAT meld-tier damage
 * (card rank numbers do not affect damage). Supports circular straights (J-Q-K-A-2), auto-sorting,
 * manual Joker placement (`jokerSubs`), and optional class bonuses.
 *
 * Priority:
 * royal_straight_flush > straight_flush > four_card > full_house >
 * short_straight > long_straight > flush > three_card > two_card
 */
export function evaluateMeld(cards: Card[], heroClass?: HeroClassId): MeldEval {
  if (!Array.isArray(cards) || cards.length < 2) {
    return invalidEval();
  }

  const jokers = cards.filter((c) => c.isJoker);
  const nonJokers = cards.filter((c) => !c.isJoker);

  if (nonJokers.length === 0) {
    return invalidEval();
  }
  if (hasDuplicateRealCards(nonJokers)) {
    return invalidEval();
  }

  const len = cards.length;
  const suit = sameSuitOf(nonJokers);
  const sameRank = allSameRank(nonJokers);

  // 1. Royal Straight Flush (150 flat)
  if (len === 5) {
    const rsf = checkRoyalStraightFlush(cards, nonJokers, jokers);
    if (rsf) {
      return makeEval('royal_straight_flush', len, 150, rsf.orderedIds, rsf.jokerSubs, heroClass);
    }
  }

  // 2. Straight Flush (55 + 15 per card above 5)
  if (len >= 5 && suit) {
    const sf = bestCircularStraight(cards, nonJokers, jokers);
    if (sf) {
      return makeEval('straight_flush', len, 55 + (len - 5) * 15, sf.orderedIds, sf.jokerSubs, heroClass);
    }
  }

  // 3. Four Card (40 flat)
  if (len === 4 && sameRank !== null) {
    const ord = orderSameRankCards(nonJokers, jokers, sameRank);
    return makeEval('four_card', len, 40, ord.orderedIds, ord.jokerSubs, heroClass);
  }

  // 4. Full House (30 flat)
  if (len === 5) {
    const fh = bestFullHouse(nonJokers, jokers);
    if (fh) {
      return makeEval('full_house', len, 30, fh.orderedIds, fh.jokerSubs, heroClass);
    }
  }

  // 5. Short Straight (len 3 = 16, len 4 = 26)
  if ((len === 3 || len === 4) && suit) {
    const ss = bestCircularStraight(cards, nonJokers, jokers);
    if (ss) {
      return makeEval('short_straight', len, len === 3 ? 16 : 26, ss.orderedIds, ss.jokerSubs, heroClass);
    }
  }

  // 6. Long Straight (24 + 8 per card above 5)
  if (len >= 5) {
    const ls = bestCircularStraight(cards, nonJokers, jokers);
    if (ls) {
      return makeEval('long_straight', len, 24 + (len - 5) * 8, ls.orderedIds, ls.jokerSubs, heroClass);
    }
  }

  // 7. Flush (22 + 4 per card above 5)
  if (len >= 5 && suit) {
    const fl = buildFlush(nonJokers, jokers);
    return makeEval('flush', len, 22 + (len - 5) * 4, fl.orderedIds, fl.jokerSubs, heroClass);
  }

  // 8. Three Card (18 flat)
  if (len === 3 && sameRank !== null) {
    const ord = orderSameRankCards(nonJokers, jokers, sameRank);
    return makeEval('three_card', len, 18, ord.orderedIds, ord.jokerSubs, heroClass);
  }

  // 9. Two Card (8 flat)
  if (len === 2 && sameRank !== null) {
    const ord = orderSameRankCards(nonJokers, jokers, sameRank);
    return makeEval('two_card', len, 8, ord.orderedIds, ord.jokerSubs, heroClass);
  }

  return invalidEval();
}

export function applyOrderedIds(cards: Card[], orderedIds: string[] | null): Card[] {
  if (!orderedIds || orderedIds.length !== cards.length) return cards;
  const byId = new Map<string, Card>();
  for (const c of cards) byId.set(c.id, c);
  const next: Card[] = [];
  for (const id of orderedIds) {
    const found = byId.get(id);
    if (!found) return cards;
    next.push(found);
  }
  return next;
}

export function sortCardsByRank(cards: Card[]): Card[] {
  return cards.slice().sort((a, b) => {
    if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
    const pa = cardPointValue(a.rank);
    const pb = cardPointValue(b.rank);
    if (pa !== pb) return pa - pb;
    return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
  });
}

export function hasAnyValidMeld(cards: Card[]): boolean {
  if (cards.length < 2) return false;
  if (cards.some((c) => c.isJoker)) return true;

  const nonJokers = cards.filter((c) => !c.isJoker);
  const rankSet = new Set<number>();
  const suitCounts: Record<string, number> = {};

  for (const c of nonJokers) {
    // Two Card: any two cards sharing the same rank
    if (rankSet.has(c.rank)) return true;
    rankSet.add(c.rank);

    // Flush: 5+ cards of the same suit
    const nextSuitCount = (suitCounts[c.suit] ?? 0) + 1;
    if (nextSuitCount >= 5) return true;
    suitCounts[c.suit] = nextSuitCount;
  }

  // Short Straight: any 3 circularly consecutive ranks
  const bySuit: Record<string, Set<number>> = {};
  for (const c of nonJokers) {
    if (!bySuit[c.suit]) bySuit[c.suit] = new Set<number>();
    bySuit[c.suit].add(normalizeCircularRank(c.rank));
  }
  for (const ranks of Object.values(bySuit)) {
    for (let r = 1; r <= 13; r++) {
      const r2 = (r % 13) + 1;
      const r3 = ((r + 1) % 13) + 1;
      if (ranks.has(r) && ranks.has(r2) && ranks.has(r3)) {
        return true;
      }
    }
  }

  return false;
}

export function sortCardsBySuit(cards: Card[]): Card[] {
  return cards.slice().sort((a, b) => {
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return cardPointValue(a.rank) - cardPointValue(b.rank);
  });
}
