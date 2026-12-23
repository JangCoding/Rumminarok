import { describe, expect, it } from 'vitest';
import {
  CLEAR_MELD_ID,
  compactAttackGroups,
  compactZoneGroups,
  computeAllAttack,
  computeAllDefend,
  computeAutoDefend,
  getTotalIncoming,
  isGroupActivatedThisTurn,
  moveGroupToAttackAt,
  resolveCombatTurn,
} from './combat';
import {
  createDeck,
  drawFromDeck,
  drawGuaranteedStartHand,
  getCardLocations,
  shuffleDeck,
} from './deck';
import {
  applyOrderedIds,
  cardPointValue,
  evaluateMeld,
  hasAnyValidMeld,
  HERO_CLASSES,
} from './rules';
import { generateSupplyChoices } from './supply';
import { Card, Enemy, MeldEval, Suit, TableGroup } from './types';

function c(suit: Exclude<Suit, 'JOKER'>, rank: number): Card {
  return { id: `${suit}_${rank}`, suit, rank, isJoker: false };
}

function jk(n: 1 | 2 = 1): Card {
  return { id: `JK_${n}`, suit: 'JOKER', rank: 0, isJoker: true };
}

describe('HERO_CLASSES & cardPointValue', () => {
  it('defines Warrior, Rogue, and Mage summaries without slot caps', () => {
    expect(HERO_CLASSES.warrior.summary).toContain('+10%');
    expect(HERO_CLASSES.rogue.summary).toContain('+25%');
    expect(HERO_CLASSES.mage.summary).toContain('+35%');
  });

  it('keeps Ace highest for sorting', () => {
    expect(cardPointValue(1)).toBe(14);
    expect(cardPointValue(13)).toBe(13);
  });
});

describe('evaluateMeld — flat meld-tier damage & class bonuses', () => {
  it('rejects <2 cards, joker-only, and duplicate real cards', () => {
    expect(evaluateMeld([c('S', 5)]).valid).toBe(false);
    expect(evaluateMeld([jk(1), jk(2)]).valid).toBe(false);
    expect(evaluateMeld([c('S', 5), c('S', 5)]).valid).toBe(false);
  });

  it('ignores card rank numbers for flat meld damage', () => {
    const lowPair = evaluateMeld([c('S', 2), c('H', 2)]);
    const acePair = evaluateMeld([c('S', 1), c('H', 1)]);
    expect(lowPair.type).toBe('two_card');
    expect(lowPair.power).toBe(8);
    expect(acePair.power).toBe(8);

    const t3 = evaluateMeld([c('S', 7), c('H', 7), jk(1)]);
    expect(t3.type).toBe('three_card');
    expect(t3.power).toBe(18);
    expect(t3.jokerSubs.JK_1).toBe(7);

    const t4 = evaluateMeld([c('S', 10), c('H', 10), c('D', 10), c('C', 10)]);
    expect(t4.type).toBe('four_card');
    expect(t4.power).toBe(40);
  });

  it('evaluates flat power for all remaining melds and length scaling', () => {
    expect(evaluateMeld([c('S', 4), c('S', 5), c('S', 6)]).power).toBe(16);
    expect(evaluateMeld([c('S', 4), c('S', 5), c('S', 6), c('S', 7)]).power).toBe(26);
    expect(evaluateMeld([c('S', 4), c('S', 5), c('S', 6), c('S', 7), c('S', 8)]).power).toBe(55);
    expect(evaluateMeld([c('S', 4), c('S', 5), c('S', 6), c('S', 7), c('S', 8), c('S', 9)]).power).toBe(70);
    expect(evaluateMeld([c('D', 10), c('D', 11), c('D', 12), c('D', 13), c('D', 1)]).power).toBe(150);
    expect(evaluateMeld([c('S', 3), c('H', 4), c('D', 5), c('C', 6), c('S', 7)]).power).toBe(24);
    expect(evaluateMeld([c('S', 3), c('H', 4), c('D', 5), c('C', 6), c('S', 7), c('H', 8)]).power).toBe(32);
    expect(evaluateMeld([c('C', 2), c('C', 5), c('C', 7), c('C', 9), c('C', 13)]).power).toBe(22);
    expect(evaluateMeld([c('S', 8), c('H', 8), c('D', 8), c('S', 3), c('C', 3)]).power).toBe(30);
  });

  it('applies class bonuses accurately', () => {
    const pair = [c('S', 5), c('H', 5)];
    const fh = [c('S', 8), c('H', 8), c('D', 8), c('S', 3), c('C', 3)];
    expect(evaluateMeld(pair, 'warrior').power).toBe(9); // round(8 * 1.1)
    expect(evaluateMeld(fh, 'warrior').power).toBe(33); // round(30 * 1.1)
    expect(evaluateMeld(pair, 'rogue').power).toBe(10); // round(8 * 1.25)
    expect(evaluateMeld(fh, 'rogue').power).toBe(30);
    expect(evaluateMeld(pair, 'mage').power).toBe(8);
    expect(evaluateMeld(fh, 'mage').power).toBe(41); // round(30 * 1.35)
  });

  it('allows circular straights, respects Joker order, and auto-sorts Full House', () => {
    const jqka2 = evaluateMeld([c('S', 2), c('H', 11), c('D', 1), c('C', 13), c('S', 12)]);
    expect(jqka2.valid).toBe(true);
    expect(jqka2.type).toBe('long_straight');
    expect(jqka2.orderedIds).toEqual(['H_11', 'S_12', 'C_13', 'D_1', 'S_2']);

    const left = evaluateMeld([jk(1), c('S', 5), c('S', 6)]);
    expect(left.jokerSubs.JK_1).toBe(4);
    expect(left.power).toBe(16);
    expect(left.orderedIds).toEqual(['JK_1', 'S_5', 'S_6']);

    const right = evaluateMeld([c('S', 5), c('S', 6), jk(1)]);
    expect(right.jokerSubs.JK_1).toBe(7);
    expect(right.power).toBe(16);
    expect(right.orderedIds).toEqual(['S_5', 'S_6', 'JK_1']);

    const fhInput = [c('C', 3), c('S', 8), c('S', 3), c('H', 8), c('D', 8)];
    const fh = evaluateMeld(fhInput);
    const ordered = applyOrderedIds(fhInput, fh.orderedIds);
    expect(ordered.slice(0, 3).every((x) => x.rank === 8)).toBe(true);
    expect(ordered.slice(3, 5).every((x) => x.rank === 3)).toBe(true);
  });
});

describe('deck & supply', () => {
  it('creates 54 unique cards and reshuffles discard when draw pile runs dry', () => {
    const deck = shuffleDeck(createDeck(), () => 0.5);
    expect(deck.length).toBe(54);
    expect(new Set(deck.map((x) => x.id)).size).toBe(54);

    const r = drawFromDeck(deck.slice(0, 2), deck.slice(2, 6), 5, () => 0.4);
    expect(r.drawn.length).toBe(5);
    expect(r.reshuffled).toBe(true);
    expect(r.drawPile.length).toBe(1);
    expect(r.discardPile.length).toBe(0);

    const locs = getCardLocations(r.drawPile, r.discardPile, r.drawn, []);
    expect(Object.keys(locs).length).toBe(6);
  });

  it('generates 3 supply packs with valid reveal states and restricts Jokers to hidden slots', () => {
    const deck = createDeck();
    const choices = generateSupplyChoices(deck, [], () => 0.3);
    expect(choices.length).toBe(3);

    // Deterministic seeded PRNG for broad Joker & pack-size coverage
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let sawOne = false;
    let sawTwo = false;
    for (let i = 0; i < 200; i++) {
      const packs = generateSupplyChoices(deck, [], rng);
      expect(packs.length).toBe(3);
      for (const pack of packs) {
        expect([1, 2]).toContain(pack.cards.length);
        if (pack.cards.length === 1) sawOne = true;
        if (pack.cards.length === 2) sawTwo = true;
        for (const p of pack.cards) {
          if (p.card.isJoker) {
            expect(p.reveal).toBe('hidden');
          }
          expect(['suit_only', 'rank_only', 'hidden']).toContain(p.reveal);
        }
      }
    }
    expect(sawOne).toBe(true);
    expect(sawTwo).toBe(true);

    // Respects extraDraw and doubleChance options for future relics/classes
    const relicPacks = generateSupplyChoices(deck, [], rng, {
      extraDraw: 1,
      doubleChance: 1,
      choiceCount: 2,
    });
    expect(relicPacks.length).toBe(2);
    expect(relicPacks.every((p) => p.kind === 'pack_2' && p.cards.length === 3)).toBe(true);
  });

  it('guarantees a valid meld in an 8-card opening hand', () => {
    const brickHand = [
      c('D', 2),
      c('H', 4),
      c('S', 5),
      c('H', 6),
      c('S', 8),
      c('D', 9),
      c('C', 10),
      c('S', 12),
    ];
    expect(hasAnyValidMeld(brickHand)).toBe(false);
    expect(hasAnyValidMeld([c('S', 3), c('S', 4), c('S', 5)])).toBe(true);
    expect(hasAnyValidMeld([c('S', 7), c('H', 7)])).toBe(true);
    expect(hasAnyValidMeld([c('S', 2), jk(1)])).toBe(true);
    expect(
      hasAnyValidMeld([c('C', 2), c('C', 5), c('C', 7), c('C', 9), c('C', 12)])
    ).toBe(true);

    const deck = createDeck();
    for (let s = 1; s <= 10; s++) {
      let seed = s * 7919;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };
      const start = drawGuaranteedStartHand(deck, [], 8, rng);
      expect(start.drawn.length).toBe(8);
      expect(hasAnyValidMeld(start.drawn)).toBe(true);
    }
  });
});

describe('combat — slot-capped auto commands & 1:1 rule', () => {
  const mkEval = (power: number): MeldEval => ({
    valid: true,
    type: 'two_card',
    label: '2 Card',
    basePower: power,
    rankSum: 0,
    multiplier: 1,
    power,
    orderedIds: null,
    jokerSubs: {},
  });

  it('respects defSlots and atkSlots in computeAutoDefend', () => {
    const groups: TableGroup[] = [
      { id: 'g1', cards: [], zone: 'attack', slotIndex: 0 },
      { id: 'g2', cards: [], zone: 'attack', slotIndex: 1 },
      { id: 'g3', cards: [], zone: 'attack', slotIndex: 2 },
    ];
    const evals: Record<string, MeldEval> = {
      g1: mkEval(8),
      g2: mkEval(16),
      g3: mkEval(30),
    };
    // defSlots = 1 -> cannot pick g1+g2 (24), must pick g3 (30) to cover 20
    expect(computeAutoDefend(groups, evals, 20, 1, 3)).toEqual({
      g1: 'attack',
      g2: 'attack',
      g3: 'defense',
    });
    // defSlots = 2 -> picks minimal overshoot g1+g2 (24)
    expect(computeAutoDefend(groups, evals, 20, 2, 3)).toEqual({
      g1: 'defense',
      g2: 'defense',
      g3: 'attack',
    });
  });

  it('caps computeAllAttack and computeAllDefend to available slots', () => {
    const groups: TableGroup[] = [
      { id: 'g1', cards: [], zone: 'defense', slotIndex: 0 },
      { id: 'g2', cards: [], zone: 'defense', slotIndex: 1 },
      { id: 'g3', cards: [], zone: 'defense', slotIndex: 2 },
    ];
    const evals: Record<string, MeldEval> = {
      g1: mkEval(8),
      g2: mkEval(30),
      g3: mkEval(18),
    };
    expect(computeAllAttack(groups, evals, 2)).toEqual({
      g2: 'attack',
      g3: 'attack',
      g1: 'defense',
    });
    expect(computeAllDefend(groups, evals, 1)).toEqual({
      g2: 'defense',
      g3: 'attack',
      g1: 'attack',
    });
  });

  it('resolves 1:1 front enemy counterattack and rage escalation', () => {
    const enemies: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 32, hp: 32, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
      { id: 'e2', name: 'Goblin', kind: 'goblin', maxHp: 38, hp: 38, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    expect(getTotalIncoming(enemies)).toBe(9);
    const res = resolveCombatTurn(100, 100, [{ id: 'm1', power: 16 }], 8, enemies);
    expect(res.damageDealt).toEqual({ e1: 16, e2: 0 });
    expect(res.meldStrikes).toEqual([
      { meldId: 'm1', power: 16, hits: [{ enemyId: 'e1', dmg: 16 }] },
    ]);
    expect(res.updatedEnemies[0].hp).toBe(16);
    expect(res.damageTaken).toBe(1);
    expect(res.updatedEnemies[0].rageStacks).toBe(1);
    expect(res.updatedEnemies[1].rageStacks).toBe(0);
  });

  it('applies overkill-cut per meld so slot order (1->2->3) matters', () => {
    const enemies: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 10, hp: 10, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
      { id: 'e2', name: 'Goblin', kind: 'goblin', maxHp: 38, hp: 38, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    // [30, 8]: 30 kills Slime (excess 20 cut), 8 hits Goblin -> Goblin 30 HP
    const bigFirst = resolveCombatTurn(100, 100, [{ id: 'm1', power: 30 }, { id: 'm2', power: 8 }], 0, enemies);
    expect(bigFirst.damageDealt).toEqual({ e1: 10, e2: 8 });
    expect(bigFirst.updatedEnemies[1].hp).toBe(30);
    expect(bigFirst.totalIncoming).toBe(0);
    expect(bigFirst.damageTaken).toBe(0);

    // [8, 30]: 8 leaves Slime at 2 HP, 30 finishes Slime (excess 28 cut) -> Goblin untouched!
    const smallFirst = resolveCombatTurn(100, 100, [{ id: 'm1', power: 8 }, { id: 'm2', power: 30 }], 0, enemies);
    expect(smallFirst.damageDealt).toEqual({ e1: 10, e2: 0 });
    expect(smallFirst.updatedEnemies[1].hp).toBe(38);
    expect(smallFirst.totalIncoming).toBe(0);

    // [16, 30]: 16 kills Slime (excess 6 cut), 30 hits Goblin -> Goblin 8 HP
    const optimal = resolveCombatTurn(100, 100, [{ id: 'm1', power: 16 }, { id: 'm2', power: 30 }], 0, enemies);
    expect(optimal.damageDealt).toEqual({ e1: 10, e2: 30 });
    expect(optimal.updatedEnemies[1].hp).toBe(8);
    expect(optimal.updatedEnemies[1].rageStacks).toBe(0);
    expect(optimal.updatedEnemies[1].intentAttack).toBe(11);
  });

  it('allows Royal Straight Flush (pierce: true) to overflow front-to-back and cancels counterattack', () => {
    const enemies: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 32, hp: 32, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
      { id: 'e2', name: 'Goblin', kind: 'goblin', maxHp: 38, hp: 38, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    const res = resolveCombatTurn(100, 100, [{ id: 'rsf', power: 45, pierce: true }], 0, enemies);
    expect(res.damageDealt).toEqual({ e1: 32, e2: 13 });
    expect(res.meldStrikes).toEqual([
      {
        meldId: 'rsf',
        power: 45,
        hits: [
          { enemyId: 'e1', dmg: 32 },
          { enemyId: 'e2', dmg: 13 },
        ],
      },
    ]);
    expect(res.updatedEnemies[0].hp).toBe(0);
    expect(res.updatedEnemies[1].hp).toBe(25);
    expect(res.totalIncoming).toBe(0);
    expect(res.damageBlocked).toBe(0);
    expect(res.damageTaken).toBe(0);
    expect(res.newPlayerHp).toBe(100);
    expect(res.updatedEnemies[1].rageStacks).toBe(0);
    expect(res.updatedEnemies[1].intentAttack).toBe(11);
  });

  it('compacts Attack slots forward without altering Defense slots', () => {
    const groups: TableGroup[] = [
      { id: 'd1', cards: [], zone: 'defense', slotIndex: 1 },
      { id: 'a1', cards: [], zone: 'attack', slotIndex: 1 },
      { id: 'a2', cards: [], zone: 'attack', slotIndex: 3 },
    ];
    const result = compactAttackGroups(groups);
    expect(result.find((g) => g.id === 'd1')?.slotIndex).toBe(1);
    expect(result.find((g) => g.id === 'a1')?.slotIndex).toBe(0);
    expect(result.find((g) => g.id === 'a2')?.slotIndex).toBe(1);
  });

  it('reorders Attack slots by shifting, tail-appends from Defense, and swaps when full', () => {
    const base: TableGroup[] = [
      { id: 'A', cards: [], zone: 'attack', slotIndex: 0 },
      { id: 'B', cards: [], zone: 'attack', slotIndex: 1 },
      { id: 'C', cards: [], zone: 'attack', slotIndex: 2 },
    ];
    const order = (gs: TableGroup[]) =>
      gs
        .filter((g) => g.zone === 'attack')
        .sort((a, b) => a.slotIndex - b.slotIndex)
        .map((g) => `${g.slotIndex}:${g.id}`);

    // Reorder C -> 0 gives [0:C, 1:A, 2:B]
    expect(order(moveGroupToAttackAt(base, 'C', 0, 4))).toEqual(['0:C', '1:A', '2:B']);
    // Reorder A -> 2 gives [0:B, 1:C, 2:A]
    expect(order(moveGroupToAttackAt(base, 'A', 2, 4))).toEqual(['0:B', '1:C', '2:A']);

    // Move A to Defense, compact remaining Attack, then bring A back at tail (atkCount = 2)
    const afterDef = compactAttackGroups(
      base.map((g) => (g.id === 'A' ? { ...g, zone: 'defense' as const, slotIndex: 0 } : g))
    );
    expect(order(afterDef)).toEqual(['0:B', '1:C']);
    expect(order(moveGroupToAttackAt(afterDef, 'A', 2, 4))).toEqual(['0:B', '1:C', '2:A']);

    // When Attack is full (atkSlots = 2), moving Defense group onto occupied Attack slot swaps cleanly
    const fullGroups: TableGroup[] = [
      { id: 'D', cards: [], zone: 'defense', slotIndex: 0 },
      { id: 'A1', cards: [], zone: 'attack', slotIndex: 0 },
      { id: 'A2', cards: [], zone: 'attack', slotIndex: 1 },
    ];
    const swapped = moveGroupToAttackAt(fullGroups, 'D', 1, 2);
    expect(order(swapped)).toEqual(['0:A1', '1:D']);
    expect(swapped.find((g) => g.id === 'A2')).toMatchObject({ zone: 'defense', slotIndex: 0 });
  });

  it('resolves an empty-table Battle turn with 0 damage dealt and full enemy counterattack', () => {
    const enemies: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 36, hp: 36, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
      { id: 'e2', name: 'Goblin', kind: 'goblin', maxHp: 42, hp: 42, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    const res = resolveCombatTurn(100, 100, [], 0, enemies);
    expect(res.meldStrikes).toEqual([]);
    expect(res.damageDealt).toEqual({ e1: 0, e2: 0 });
    expect(res.totalIncoming).toBe(9);
    expect(res.damageBlocked).toBe(0);
    expect(res.damageTaken).toBe(9);
    expect(res.newPlayerHp).toBe(91);
    expect(res.updatedEnemies[0].hp).toBe(36);
    expect(res.updatedEnemies[0].rageStacks).toBe(1);
    expect(res.victory).toBe(false);
    expect(res.defeat).toBe(false);
  });

  it('keeps hitting the last monster with full meld power on overkill', () => {
    const solo: Enemy[] = [
      { id: 'e1', name: 'Goblin', kind: 'goblin', maxHp: 38, hp: 10, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    const res = resolveCombatTurn(
      100,
      100,
      [
        { id: 'm1', power: 16 },
        { id: 'm2', power: 24 },
        { id: 'm3', power: 30 },
      ],
      0,
      solo
    );
    expect(res.meldStrikes).toEqual([
      { meldId: 'm1', power: 16, hits: [{ enemyId: 'e1', dmg: 10, displayDmg: 16, overkill: true }] },
      { meldId: 'm2', power: 24, hits: [{ enemyId: 'e1', dmg: 0, displayDmg: 24, overkill: true }] },
      { meldId: 'm3', power: 30, hits: [{ enemyId: 'e1', dmg: 0, displayDmg: 30, overkill: true }] },
    ]);
    expect(res.damageDealt).toEqual({ e1: 10 });
    expect(res.updatedEnemies[0].hp).toBe(0);
    expect(res.victory).toBe(true);
  });

  it('preserves mid-wave overkill-cut while letting the final monster absorb all remaining melds', () => {
    const wave: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 32, hp: 10, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
      { id: 'e2', name: 'Goblin', kind: 'goblin', maxHp: 38, hp: 15, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    const res = resolveCombatTurn(
      100,
      100,
      [
        { id: 'm1', power: 16 },
        { id: 'm2', power: 24 },
        { id: 'm3', power: 30 },
      ],
      0,
      wave
    );
    expect(res.meldStrikes).toEqual([
      { meldId: 'm1', power: 16, hits: [{ enemyId: 'e1', dmg: 10 }] },
      { meldId: 'm2', power: 24, hits: [{ enemyId: 'e2', dmg: 15, displayDmg: 24, overkill: true }] },
      { meldId: 'm3', power: 30, hits: [{ enemyId: 'e2', dmg: 0, displayDmg: 30, overkill: true }] },
    ]);
    expect(res.damageDealt).toEqual({ e1: 10, e2: 15 });
    expect(res.victory).toBe(true);
  });

  it('applies full remaining pierce power and follow-up melds as overkill on the final monster', () => {
    const wave: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 32, hp: 10, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
      { id: 'e2', name: 'Goblin', kind: 'goblin', maxHp: 38, hp: 15, baseAttack: 11, rageStacks: 0, intentAttack: 11 },
    ];
    const res = resolveCombatTurn(
      100,
      100,
      [
        { id: 'rsf', power: 45, pierce: true },
        { id: 'm2', power: 10 },
      ],
      0,
      wave
    );
    expect(res.meldStrikes).toEqual([
      {
        meldId: 'rsf',
        power: 45,
        hits: [
          { enemyId: 'e1', dmg: 10 },
          { enemyId: 'e2', dmg: 15, displayDmg: 35, overkill: true },
        ],
      },
      { meldId: 'm2', power: 10, hits: [{ enemyId: 'e2', dmg: 0, displayDmg: 10, overkill: true }] },
    ]);
    expect(res.damageDealt).toEqual({ e1: 10, e2: 15 });
    expect(res.victory).toBe(true);
  });

  it('detects turn-activated melds by card composition signature', () => {
    const pair7: TableGroup = { id: 'g1', cards: [c('S', 7), c('H', 7)], zone: 'attack', slotIndex: 0 };
    // Turn 1: empty checkpoint -> newly created (150%)
    expect(isGroupActivatedThisTurn(pair7, [])).toBe(true);
    // Untouched or pure zone/slot move -> 100%
    expect(
      isGroupActivatedThisTurn({ ...pair7, zone: 'defense', slotIndex: 2 }, [pair7])
    ).toBe(false);
    // Reordered cards inside same group -> still same card composition -> 100%
    expect(
      isGroupActivatedThisTurn({ ...pair7, cards: [c('H', 7), c('S', 7)] }, [pair7])
    ).toBe(false);
    // Card added -> activated (150%)
    expect(
      isGroupActivatedThisTurn(
        { ...pair7, cards: [c('S', 7), c('H', 7), c('D', 7)] },
        [pair7]
      )
    ).toBe(true);
  });

  it('resolves CLEAR bonus strike after normal attacks (and alone on all-defense clear)', () => {
    const solo: Enemy[] = [
      { id: 'e1', name: 'Slime', kind: 'slime', maxHp: 32, hp: 32, baseAttack: 9, rageStacks: 0, intentAttack: 9 },
    ];
    // All-defense hand clear: 0 attack melds + CLEAR strike = 15
    const defOnly = resolveCombatTurn(
      100,
      100,
      [{ id: CLEAR_MELD_ID, power: 15 }],
      30,
      solo
    );
    expect(defOnly.meldStrikes).toEqual([
      { meldId: CLEAR_MELD_ID, power: 15, hits: [{ enemyId: 'e1', dmg: 15 }] },
    ]);
    expect(defOnly.updatedEnemies[0].hp).toBe(17);
    expect(defOnly.damageTaken).toBe(0);

    // Lethal attack + CLEAR strike continues into overkill on the final enemy
    const overkillClear = resolveCombatTurn(
      100,
      100,
      [
        { id: 'm1', power: 40 },
        { id: CLEAR_MELD_ID, power: 20 },
      ],
      0,
      solo
    );
    expect(overkillClear.meldStrikes).toEqual([
      { meldId: 'm1', power: 40, hits: [{ enemyId: 'e1', dmg: 32, displayDmg: 40, overkill: true }] },
      { meldId: CLEAR_MELD_ID, power: 20, hits: [{ enemyId: 'e1', dmg: 0, displayDmg: 20, overkill: true }] },
    ]);
    expect(overkillClear.victory).toBe(true);
  });

  it('supports unlimited slots in auto commands and compacts both zones cleanly', () => {
    const many: TableGroup[] = [
      { id: 'g1', cards: [], zone: 'defense', slotIndex: 2 },
      { id: 'g2', cards: [], zone: 'defense', slotIndex: 5 },
      { id: 'g3', cards: [], zone: 'attack', slotIndex: 1 },
      { id: 'g4', cards: [], zone: 'attack', slotIndex: 4 },
      { id: 'g5', cards: [], zone: 'attack', slotIndex: 7 },
      { id: 'g6', cards: [], zone: 'defense', slotIndex: 8 },
    ];
    const evals: Record<string, MeldEval> = {};
    many.forEach((g, idx) => {
      evals[g.id] = {
        valid: true,
        type: 'two_card',
        label: '투카드',
        basePower: 10 + idx,
        rankSum: 0,
        multiplier: 1,
        power: 10 + idx,
        orderedIds: null,
        jokerSubs: {},
      };
    });

    const allAtk = computeAllAttack(many, evals);
    expect(Object.values(allAtk).every((z) => z === 'attack')).toBe(true);

    const allDef = computeAllDefend(many, evals);
    expect(Object.values(allDef).every((z) => z === 'defense')).toBe(true);

    const balanced = computeAutoDefend(many, evals, 22);
    const defPower = many.reduce((s, g) => (balanced[g.id] === 'defense' ? s + evals[g.id].power : s), 0);
    expect(defPower).toBeGreaterThanOrEqual(22);

    const compacted = compactZoneGroups(many);
    expect(compacted.filter((g) => g.zone === 'defense').map((g) => g.slotIndex)).toEqual([0, 1, 2]);
    expect(compacted.filter((g) => g.zone === 'attack').map((g) => g.slotIndex)).toEqual([0, 1, 2]);
  });
});
