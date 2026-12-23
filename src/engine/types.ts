export type Suit = 'S' | 'H' | 'D' | 'C' | 'JOKER';

export interface Card {
  id: string;
  suit: Suit;
  /** 1..13 (A=1, J=11, Q=12, K=13); 0 for Joker */
  rank: number;
  isJoker: boolean;
}

export type MeldType =
  | 'two_card'
  | 'three_card'
  | 'four_card'
  | 'short_straight'
  | 'long_straight'
  | 'flush'
  | 'full_house'
  | 'straight_flush'
  | 'royal_straight_flush';

export type Zone = 'defense' | 'attack';

export interface TableGroup {
  id: string;
  cards: Card[];
  zone: Zone;
  slotIndex: number;
}

export type HeroClassId = 'warrior' | 'rogue' | 'mage';

export interface HeroClassConfig {
  id: HeroClassId;
  name: string;
  summary: string;
}

export interface MeldEval {
  valid: boolean;
  type: MeldType | null;
  label: string;
  basePower: number;
  rankSum: number;
  multiplier: number;
  power: number;
  orderedIds: string[] | null;
  jokerSubs: Record<string, number>;
  activated?: boolean;
}

export type RevealState = 'both' | 'suit_only' | 'rank_only' | 'hidden';

export interface SupplyCardPreview {
  card: Card;
  reveal: RevealState;
}

export interface SupplyPack {
  id: string;
  kind: 'pack_1' | 'pack_2';
  cards: SupplyCardPreview[];
}

export interface SupplyOptions {
  extraDraw?: number;
  doubleChance?: number;
  choiceCount?: number;
}

export interface Enemy {
  id: string;
  name: string;
  kind: 'slime' | 'goblin' | 'orc';
  maxHp: number;
  hp: number;
  baseAttack: number;
  rageStacks: number;
  intentAttack: number;
}

export type HeroAnimState =
  | 'idle'
  | 'hop_in'
  | 'slash'
  | 'poised'
  | 'hop_back'
  | 'defend'
  | 'hit';

export type HeroPose =
  | 'idle'
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'defend'
  | 'hit'
  | 'run'
  | 'victory'
  | 'dead';

export interface ActNode {
  index: number;
  kind: 'normal' | 'elite' | 'rest' | 'boss';
  cleared: boolean;
}

export type CardLocation = 'deck' | 'hand' | 'table' | 'discard';

export interface AttackMeldInput {
  id: string;
  power: number;
  pierce?: boolean;
}

export interface MeldStrikeResult {
  meldId: string;
  power: number;
  hits: { enemyId: string; dmg: number; displayDmg?: number; overkill?: boolean }[];
}

export interface TurnResolution {
  updatedEnemies: Enemy[];
  damageDealt: Record<string, number>;
  meldStrikes: MeldStrikeResult[];
  totalIncoming: number;
  damageBlocked: number;
  damageTaken: number;
  newPlayerHp: number;
  victory: boolean;
  defeat: boolean;
}
