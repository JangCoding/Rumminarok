import {
  ActNode,
  AttackMeldInput,
  Enemy,
  MeldEval,
  MeldStrikeResult,
  TableGroup,
  TurnResolution,
  Zone,
} from './types';

export const ACT1_NODES: ActNode[] = [
  { index: 0, kind: 'normal', cleared: false },
  { index: 1, kind: 'normal', cleared: false },
  { index: 2, kind: 'elite', cleared: false },
  { index: 3, kind: 'rest', cleared: false },
  { index: 4, kind: 'boss', cleared: false },
];

export function createEncounterEnemies(nodeIndex: number, nodeKind: ActNode['kind']): Enemy[] {
  const mk = (
    id: string,
    name: string,
    kind: Enemy['kind'],
    maxHp: number,
    baseAttack: number
  ): Enemy => ({
    id,
    name,
    kind,
    maxHp,
    hp: maxHp,
    baseAttack,
    rageStacks: 0,
    intentAttack: baseAttack,
  });

  if (nodeKind === 'boss') {
    return [mk(`b_${nodeIndex}_1`, '오크 로드', 'orc', 155, 24)];
  }
  if (nodeKind === 'elite') {
    return [
      mk(`e_${nodeIndex}_1`, '고블린 약탈자', 'goblin', 55, 14),
      mk(`e_${nodeIndex}_2`, '철갑 오크', 'orc', 85, 19),
    ];
  }
  if (nodeIndex === 0) {
    return [
      mk(`n_${nodeIndex}_1`, '포링 슬라임', 'slime', 32, 9),
      mk(`n_${nodeIndex}_2`, '고블린 병사', 'goblin', 38, 11),
    ];
  }
  return [
    mk(`n_${nodeIndex}_1`, '포링 슬라임', 'slime', 36, 10),
    mk(`n_${nodeIndex}_2`, '고블린 병사', 'goblin', 42, 12),
    mk(`n_${nodeIndex}_3`, '오크 투사', 'orc', 48, 14),
  ];
}

/**
 * Finds the subset of valid melds whose summed power >= incomingAttack with minimal overshoot,
 * while strictly respecting `defSlots` and `atkSlots`.
 */
export function computeAutoDefend(
  groups: TableGroup[],
  evals: Record<string, MeldEval>,
  incomingAttack: number,
  defSlots = Infinity,
  atkSlots = Infinity
): Record<string, Zone> {
  const result: Record<string, Zone> = {};
  for (const g of groups) result[g.id] = g.zone;

  const valid = groups
    .map((g) => ({ id: g.id, power: evals[g.id]?.valid ? evals[g.id].power : 0 }))
    .filter((item) => item.power > 0);

  if (valid.length === 0) return result;

  // Assign invalid groups first preserving current zone up to capacity
  let reservedDef = 0;
  let reservedAtk = 0;
  for (const g of groups) {
    if (!evals[g.id]?.valid) {
      if (g.zone === 'defense' && reservedDef < defSlots) {
        result[g.id] = 'defense';
        reservedDef++;
      } else if (g.zone === 'attack' && reservedAtk < atkSlots) {
        result[g.id] = 'attack';
        reservedAtk++;
      } else if (reservedDef < defSlots) {
        result[g.id] = 'defense';
        reservedDef++;
      } else {
        result[g.id] = 'attack';
        reservedAtk++;
      }
    }
  }

  const availDef = Number.isFinite(defSlots) ? Math.max(0, defSlots - reservedDef) : Infinity;
  const availAtk = Number.isFinite(atkSlots) ? Math.max(0, atkSlots - reservedAtk) : Infinity;

  // If no attack needed, push as many as fit into attack (rest to defense)
  if (incomingAttack <= 0) {
    const sortedDesc = valid.slice().sort((a, b) => b.power - a.power);
    sortedDesc.forEach((item, idx) => {
      result[item.id] = idx < availAtk ? 'attack' : 'defense';
    });
    return result;
  }

  if (valid.length <= 16) {
    let bestCoverMask: number | null = null;
    let bestCoverSum = Infinity;
    let bestCoverCount = Infinity;

    let bestMaxMask: number | null = null;
    let bestMaxSum = -1;

    const combos = 1 << valid.length;
    for (let mask = 0; mask < combos; mask++) {
      let sum = 0;
      let defCount = 0;
      for (let i = 0; i < valid.length; i++) {
        if (mask & (1 << i)) {
          sum += valid[i].power;
          defCount++;
        }
      }
      const atkCount = valid.length - defCount;
      if (defCount > availDef || atkCount > availAtk) continue;

      if (sum > bestMaxSum) {
        bestMaxSum = sum;
        bestMaxMask = mask;
      }

      if (sum >= incomingAttack) {
        if (sum < bestCoverSum || (sum === bestCoverSum && defCount < bestCoverCount)) {
          bestCoverSum = sum;
          bestCoverCount = defCount;
          bestCoverMask = mask;
        }
      }
    }

    const chosenMask = bestCoverMask !== null ? bestCoverMask : bestMaxMask ?? 0;
    for (let i = 0; i < valid.length; i++) {
      result[valid[i].id] = chosenMask & (1 << i) ? 'defense' : 'attack';
    }
    return result;
  }

  // Greedy fallback for >16 valid melds
  const sorted = valid.slice().sort((a, b) => b.power - a.power);
  let defUsed = 0;
  let defSum = 0;
  for (let i = 0; i < sorted.length; i++) {
    const remaining = sorted.length - i;
    const mustDef = remaining > availAtk - (i - defUsed);
    if ((defSum < incomingAttack || mustDef) && defUsed < availDef) {
      result[sorted[i].id] = 'defense';
      defSum += sorted[i].power;
      defUsed++;
    } else {
      result[sorted[i].id] = 'attack';
    }
  }
  return result;
}

/**
 * Moves up to `atkSlots` highest-power groups into 'attack'; excess stay in 'defense'.
 */
export function computeAllAttack(
  groups: TableGroup[],
  evals: Record<string, MeldEval>,
  atkSlots = Infinity
): Record<string, Zone> {
  const result: Record<string, Zone> = {};
  const sorted = groups
    .slice()
    .sort((a, b) => (evals[b.id]?.power ?? 0) - (evals[a.id]?.power ?? 0));
  sorted.forEach((g, idx) => {
    result[g.id] = idx < atkSlots ? 'attack' : 'defense';
  });
  return result;
}

/**
 * Moves up to `defSlots` highest-power groups into 'defense'; excess stay in 'attack'.
 */
export function computeAllDefend(
  groups: TableGroup[],
  evals: Record<string, MeldEval>,
  defSlots = Infinity
): Record<string, Zone> {
  const result: Record<string, Zone> = {};
  const sorted = groups
    .slice()
    .sort((a, b) => (evals[b.id]?.power ?? 0) - (evals[a.id]?.power ?? 0));
  sorted.forEach((g, idx) => {
    result[g.id] = idx < defSlots ? 'defense' : 'attack';
  });
  return result;
}

export function compactAttackGroups(groups: TableGroup[]): TableGroup[] {
  const defense = groups.filter((g) => g.zone === 'defense');
  const attack = groups
    .filter((g) => g.zone === 'attack')
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((g, idx) => ({ ...g, slotIndex: idx }));
  return [...defense, ...attack];
}

export function compactZoneGroups(groups: TableGroup[]): TableGroup[] {
  const defense = groups
    .filter((g) => g.zone === 'defense')
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((g, idx) => ({ ...g, slotIndex: idx }));
  const attack = groups
    .filter((g) => g.zone === 'attack')
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((g, idx) => ({ ...g, slotIndex: idx }));
  return [...defense, ...attack];
}

export function moveGroupToAttackAt(
  groups: TableGroup[],
  groupId: string,
  targetIndex: number,
  atkSlots = Infinity
): TableGroup[] {
  const src = groups.find((g) => g.id === groupId);
  if (!src) return groups;

  const otherAtk = groups
    .filter((g) => g.zone === 'attack' && g.id !== groupId)
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex);

  if (src.zone === 'defense' && otherAtk.length >= atkSlots) {
    const targetAtk = otherAtk.find((g) => g.slotIndex === targetIndex);
    if (!targetAtk) return groups;
    const swapped = groups.map((g) => {
      if (g.id === src.id) {
        return { ...g, zone: 'attack' as const, slotIndex: targetAtk.slotIndex };
      }
      if (g.id === targetAtk.id) {
        return { ...g, zone: 'defense' as const, slotIndex: src.slotIndex };
      }
      return g;
    });
    return compactAttackGroups(swapped);
  }

  const defenseWithoutSrc = groups.filter((g) => g.zone === 'defense' && g.id !== groupId);
  const clampedIdx = Math.max(0, Math.min(otherAtk.length, targetIndex));
  const nextAtk = otherAtk.slice();
  nextAtk.splice(clampedIdx, 0, { ...src, zone: 'attack' });
  const reindexedAtk = nextAtk.map((g, idx) => ({ ...g, slotIndex: idx }));
  return [...defenseWithoutSrc, ...reindexedAtk];
}

export const CLEAR_MELD_ID = '__hand_clear__';

export function groupCardSignature(cards: { id: string }[]): string {
  return cards
    .map((c) => c.id)
    .slice()
    .sort()
    .join(',');
}

/**
 * Returns true if the group's exact card composition did not exist at the start of this turn.
 * Pure zone/slot moves keep the same signature and remain at 100% power.
 */
export function isGroupActivatedThisTurn(
  group: TableGroup,
  checkpointGroups: TableGroup[]
): boolean {
  const sig = groupCardSignature(group.cards);
  return !checkpointGroups.some((cg) => groupCardSignature(cg.cards) === sig);
}

/**
 * Official 1:1 combat rule: only the active front living enemy's intentAttack applies.
 */
export function getTotalIncoming(enemies: Enemy[]): number {
  const front = enemies.find((e) => e.hp > 0);
  return front ? front.intentAttack : 0;
}

/**
 * Resolves one 1:1 combat turn with ordered per-meld strikes (1 -> 2 -> 3 -> 4):
 * 1. Each attack meld targets the current front living enemy.
 *    - Standard melds apply overkill-cut: excess damage killing the enemy is discarded so the
 *      next meld in slot order targets the next living enemy.
 *    - Melds with `pierce: true` (Royal Straight Flush) overflow front-to-back across enemies.
 * 2. Only if the original active front enemy survived does it counterattack and gain +1 rageStack.
 *    If it was killed, the newly stepped-up enemy is not ready to attack yet this turn
 *    (totalIncoming = 0, damageTaken = 0, no rage gained).
 */
export function resolveCombatTurn(
  playerHp: number,
  maxHp: number,
  attackMelds: AttackMeldInput[],
  totalDefense: number,
  enemies: Enemy[]
): TurnResolution {
  const frontBeforeIndex = enemies.findIndex((e) => e.hp > 0);
  const afterAttack = enemies.map((e) => ({ ...e }));
  const damageDealt: Record<string, number> = {};
  for (const e of afterAttack) damageDealt[e.id] = 0;

  const meldStrikes: MeldStrikeResult[] = [];

  let lastLivingIdx = -1;
  for (let i = afterAttack.length - 1; i >= 0; i--) {
    if (afterAttack[i].hp > 0) {
      lastLivingIdx = i;
      break;
    }
  }

  for (const meld of attackMelds) {
    const power = Math.max(0, Math.round(meld.power));
    if (power <= 0) continue;

    const targetIdx = afterAttack.findIndex((e) => e.hp > 0);
    if (targetIdx === -1) {
      if (lastLivingIdx === -1) break;
      const finalEnemy = afterAttack[lastLivingIdx];
      meldStrikes.push({
        meldId: meld.id,
        power,
        hits: [{ enemyId: finalEnemy.id, dmg: 0, displayDmg: power, overkill: true }],
      });
      continue;
    }

    const hits: MeldStrikeResult['hits'] = [];
    if (meld.pierce) {
      let remaining = power;
      for (let i = 0; i < afterAttack.length; i++) {
        const e = afterAttack[i];
        if (e.hp <= 0 || remaining <= 0) continue;
        const isLastLiving = i === lastLivingIdx;
        const dealt = Math.min(e.hp, remaining);
        e.hp -= dealt;
        damageDealt[e.id] = (damageDealt[e.id] ?? 0) + dealt;
        if (isLastLiving && remaining > dealt) {
          hits.push({ enemyId: e.id, dmg: dealt, displayDmg: remaining, overkill: true });
          remaining = 0;
        } else {
          remaining -= dealt;
          hits.push({ enemyId: e.id, dmg: dealt });
        }
      }
    } else {
      const target = afterAttack[targetIdx];
      const isLastLiving = targetIdx === lastLivingIdx;
      const dealt = Math.min(target.hp, power);
      target.hp -= dealt;
      damageDealt[target.id] = (damageDealt[target.id] ?? 0) + dealt;
      if (isLastLiving && power > dealt) {
        hits.push({ enemyId: target.id, dmg: dealt, displayDmg: power, overkill: true });
      } else {
        hits.push({ enemyId: target.id, dmg: dealt });
      }
    }

    if (hits.length > 0) {
      meldStrikes.push({ meldId: meld.id, power, hits });
    }
  }

  const frontAfterIndex = afterAttack.findIndex((e) => e.hp > 0);
  const victory = frontAfterIndex === -1;
  const frontSurvived = frontAfterIndex !== -1 && frontAfterIndex === frontBeforeIndex;

  const totalIncoming = frontSurvived ? afterAttack[frontAfterIndex].intentAttack : 0;
  const damageBlocked = frontSurvived
    ? Math.min(totalIncoming, Math.max(0, Math.round(totalDefense)))
    : 0;
  const damageTaken = frontSurvived ? Math.max(0, totalIncoming - damageBlocked) : 0;
  const newPlayerHp = Math.min(maxHp, Math.max(0, playerHp - damageTaken));
  const defeat = !victory && newPlayerHp <= 0;

  const updatedEnemies = afterAttack.map((e, idx) => {
    if (!frontSurvived || idx !== frontAfterIndex) return e;
    const nextRage = e.rageStacks + 1;
    const nextIntent = Math.round(e.baseAttack * (1 + nextRage * 0.25));
    return { ...e, rageStacks: nextRage, intentAttack: nextIntent };
  });

  return {
    updatedEnemies,
    damageDealt,
    meldStrikes,
    totalIncoming,
    damageBlocked,
    damageTaken,
    newPlayerHp,
    victory,
    defeat,
  };
}
