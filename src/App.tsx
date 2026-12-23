import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Battlefield } from './components/battle/Battlefield';
import { DeckViewerModal } from './components/battle/DeckViewerModal';
import { SupplyModal } from './components/battle/SupplyModal';
import { CardView } from './components/table/CardView';
import { ActiveDrag, DropTarget } from './components/table/dndTypes';
import { HandRack } from './components/table/HandRack';
import { SplitTable } from './components/table/SplitTable';
import {
  ACT1_NODES,
  CLEAR_MELD_ID,
  compactZoneGroups,
  computeAllAttack,
  computeAllDefend,
  computeAutoDefend,
  createEncounterEnemies,
  getTotalIncoming,
  isGroupActivatedThisTurn,
  moveGroupToAttackAt,
  resolveCombatTurn,
} from './engine/combat';
import { createDeck, drawGuaranteedStartHand, getCardLocations, shuffleDeck } from './engine/deck';
import {
  applyOrderedIds,
  evaluateMeld,
  HERO_CLASSES,
  MELD_SHOUTS,
  sortCardsByRank,
  sortCardsBySuit,
} from './engine/rules';
import { claimSupplyPack, generateSupplyChoices } from './engine/supply';
import {
  ActNode,
  Card,
  Enemy,
  HeroAnimState,
  HeroClassId,
  HeroPose,
  MeldEval,
  MeldType,
  SupplyPack,
  TableGroup,
  Zone,
} from './engine/types';

const MAX_HP = 100;
const START_HAND_SIZE = 8;

type Phase =
  | 'class_select'
  | 'assemble'
  | 'deploy'
  | 'animating'
  | 'supply'
  | 'chest'
  | 'reward'
  | 'running'
  | 'transition'
  | 'rest'
  | 'victory'
  | 'defeat';

type RewardKind = 'heal' | 'power_up' | 'double_supply';

interface TableSnapshot {
  hand: Card[];
  groups: TableGroup[];
}

interface DamagePopup {
  id: string;
  target: 'hero' | string;
  text: string;
  kind: 'atk' | 'blk' | 'hit' | 'clr';
}

interface EnemyComboState {
  total: number;
  hits: number;
  pulseKey: number;
  fading: boolean;
}

function cloneGroups(groups: TableGroup[]): TableGroup[] {
  return groups.map((g) => ({ ...g, cards: g.cards.slice() }));
}

function autoOrderGroupCards(cards: Card[], heroClass?: HeroClassId): Card[] {
  const ev = evaluateMeld(cards, heroClass);
  if (ev.valid && ev.orderedIds) {
    return applyOrderedIds(cards, ev.orderedIds);
  }
  return cards;
}

function sortHand(cards: Card[], mode: 'rank' | 'suit'): Card[] {
  return mode === 'rank' ? sortCardsByRank(cards) : sortCardsBySuit(cards);
}

function reassignZoneSlots(list: TableGroup[], zoneMap: Record<string, Zone>): TableGroup[] {
  const withZones = list.map((g) => ({ ...g, zone: zoneMap[g.id] ?? g.zone }));
  const nextSlot: Record<Zone, number> = { defense: 0, attack: 0 };
  const sorted = withZones
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex || a.id.localeCompare(b.id));
  const assigned = new Map<string, { zone: Zone; slotIndex: number }>();
  for (const g of sorted) {
    assigned.set(g.id, { zone: g.zone, slotIndex: nextSlot[g.zone]++ });
  }
  return withZones.map((g) => {
    const pos = assigned.get(g.id)!;
    return { ...g, zone: pos.zone, slotIndex: pos.slotIndex };
  });
}

function hitTestDropTarget(x: number, y: number): DropTarget | null {
  const els = document.elementsFromPoint(x, y);

  // 1. Check specific card slot inside a group (for Gap-Open insertion)
  for (const el of els) {
    if (el instanceof HTMLElement && el.dataset.dropCardIndex !== undefined && el.dataset.dropGroup) {
      const idx = Number(el.dataset.dropCardIndex);
      const rect = el.getBoundingClientRect();
      const insertIndex = x > rect.left + rect.width / 2 ? idx + 1 : idx;
      return { kind: 'group', groupId: el.dataset.dropGroup, insertIndex };
    }
  }

  // 3. Check group capsule
  for (const el of els) {
    if (el instanceof HTMLElement && el.dataset.dropGroup) {
      return { kind: 'group', groupId: el.dataset.dropGroup, insertIndex: 999 };
    }
  }

  // 4. Check explicit table slot box
  for (const el of els) {
    if (
      el instanceof HTMLElement &&
      (el.dataset.dropSlotZone === 'defense' || el.dataset.dropSlotZone === 'attack') &&
      el.dataset.dropSlotIndex !== undefined
    ) {
      return {
        kind: 'slot',
        zone: el.dataset.dropSlotZone,
        slotIndex: Number(el.dataset.dropSlotIndex),
      };
    }
  }

  // 5. Check hand rack
  for (const el of els) {
    if (el instanceof HTMLElement && el.dataset.dropHand === 'true') {
      return { kind: 'hand' };
    }
  }

  // 6. Check blue/red table zone
  for (const el of els) {
    if (
      el instanceof HTMLElement &&
      (el.dataset.dropZone === 'defense' || el.dataset.dropZone === 'attack')
    ) {
      return { kind: 'zone', zone: el.dataset.dropZone };
    }
  }

  return null;
}

export const App: React.FC = () => {
  const nextGroupSeq = useRef(1);
  const timersRef = useRef<number[]>([]);

  const initState = () => {
    const shuffled = shuffleDeck(createDeck());
    const draw = drawGuaranteedStartHand(shuffled, [], START_HAND_SIZE);
    return {
      drawPile: draw.drawPile,
      discardPile: draw.discardPile,
      hand: sortCardsByRank(draw.drawn),
      nodes: ACT1_NODES.map((n) => ({ ...n })),
      enemies: createEncounterEnemies(0, ACT1_NODES[0].kind),
    };
  };

  const initial = useMemo(() => initState(), []);

  const [heroClass, setHeroClass] = useState<HeroClassId>('warrior');
  const [playerHp, setPlayerHp] = useState(MAX_HP);
  const [powerBonusPct, setPowerBonusPct] = useState(0);
  const [doubleSupplyBonus, setDoubleSupplyBonus] = useState(0);

  const [nodes, setNodes] = useState<ActNode[]>(initial.nodes);
  const [currentNodeIndex, setCurrentNodeIndex] = useState(0);
  const [turn, setTurn] = useState(1);

  const [drawPile, setDrawPile] = useState<Card[]>(initial.drawPile);
  const [discardPile, setDiscardPile] = useState<Card[]>(initial.discardPile);
  const [hand, setHand] = useState<Card[]>(initial.hand);
  const [groups, setGroups] = useState<TableGroup[]>([]);
  const [committedIds, setCommittedIds] = useState<Set<string>>(() => new Set());

  // Undo & Reset state
  const [turnCheckpoint, setTurnCheckpoint] = useState<TableSnapshot>({
    hand: initial.hand.slice(),
    groups: [],
  });
  const [undoStack, setUndoStack] = useState<TableSnapshot[]>([]);

  const [enemies, setEnemies] = useState<Enemy[]>(initial.enemies);
  const [phase, setPhase] = useState<Phase>('class_select');
  const [chestOpen, setChestOpen] = useState(false);
  const [supplyPacks, setSupplyPacks] = useState<SupplyPack[]>([]);
  const [showDeckViewer, setShowDeckViewer] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [pinnedGroupId, setPinnedGroupId] = useState<string | null>(null);

  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTarget, setHoverTarget] = useState<DropTarget | null>(null);
  const attackSlotRectsRef = useRef<{ slotIndex: number; rect: DOMRect }[]>([]);

  const [handSortMode, setHandSortMode] = useState<'rank' | 'suit'>('rank');
  const [heroCarryAttack, setHeroCarryAttack] = useState<number | null>(null);

  const [heroAnim, setHeroAnim] = useState<HeroAnimState>('idle');
  const [heroAttackVariant, setHeroAttackVariant] = useState<1 | 2 | 3>(1);
  const [heroShout, setHeroShout] = useState<string | null>(null);
  const [firingGroupId, setFiringGroupId] = useState<string | null>(null);
  const [enemyAnimId, setEnemyAnimId] = useState<string | null>(null);
  const [enemyHitIds, setEnemyHitIds] = useState<Record<string, boolean>>({});
  const [damagePopups, setDamagePopups] = useState<DamagePopup[]>([]);
  const [comboState, setComboState] = useState<EnemyComboState | null>(null);
  const [overkillEnemyId, setOverkillEnemyId] = useState<string | null>(null);
  const [overkillTriggered, setOverkillTriggered] = useState(false);
  const [handClearFlash, setHandClearFlash] = useState(false);

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  };

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!pinnedGroupId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (
        target instanceof Element &&
        (target.closest(`[data-drop-group="${pinnedGroupId}"]`) ||
          target.closest('[data-drop-hand="true"]'))
      ) {
        return;
      }
      setPinnedGroupId(null);
      setSelectedGroupId(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [pinnedGroupId]);

  useEffect(() => {
    if (pinnedGroupId && !groups.some((g) => g.id === pinnedGroupId)) {
      setPinnedGroupId(null);
    }
  }, [groups, pinnedGroupId]);

  useEffect(() => {
    if (activeDrag?.moved && pinnedGroupId) {
      setPinnedGroupId(null);
    }
  }, [activeDrag?.moved, pinnedGroupId]);

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-39),
      { hand: hand.slice(), groups: cloneGroups(groups) },
    ]);
  }, [hand, groups]);

  const evals = useMemo<Record<string, MeldEval>>(() => {
    const map: Record<string, MeldEval> = {};
    const runMult = 1 + powerBonusPct / 100;
    for (const g of groups) {
      const base = evaluateMeld(g.cards, heroClass);
      const isAct = base.valid && isGroupActivatedThisTurn(g, turnCheckpoint.groups);
      if (base.valid) {
        const totalMult = runMult * (isAct ? 1.5 : 1);
        map[g.id] = {
          ...base,
          multiplier: base.multiplier * totalMult,
          power: Math.round(base.power * totalMult),
          activated: isAct,
        };
      } else {
        map[g.id] = { ...base, activated: false };
      }
    }
    return map;
  }, [groups, heroClass, turnCheckpoint.groups, powerBonusPct]);

  const hasInvalid = useMemo(
    () => groups.some((g) => !evals[g.id]?.valid),
    [groups, evals]
  );

  const totalDefense = useMemo(
    () =>
      groups.reduce(
        (sum, g) => (g.zone === 'defense' && evals[g.id]?.valid ? sum + evals[g.id].power : sum),
        0
      ),
    [groups, evals]
  );

  const totalAttack = useMemo(
    () =>
      groups.reduce(
        (sum, g) => (g.zone === 'attack' && evals[g.id]?.valid ? sum + evals[g.id].power : sum),
        0
      ),
    [groups, evals]
  );

  const isHandClear = hand.length === 0 && !hasInvalid && totalAttack + totalDefense > 0;
  const clearBonusPower = isHandClear ? Math.round((totalAttack + totalDefense) * 0.5) : 0;

  const canReady =
    phase === 'assemble' && !hasInvalid && enemies.some((e) => e.hp > 0);
  const canBattle =
    phase === 'deploy' && !hasInvalid && enemies.some((e) => e.hp > 0);

  const locations = useMemo(
    () => getCardLocations(drawPile, discardPile, hand, groups),
    [drawPile, discardPile, hand, groups]
  );

  const pushPopup = useCallback(
    (target: 'hero' | string, text: string, kind: DamagePopup['kind']) => {
      const id = `pop_${Date.now()}_${Math.random()}`;
      setDamagePopups((prev) => [...prev, { id, target, text, kind }]);
      schedule(() => {
        setDamagePopups((prev) => prev.filter((p) => p.id !== id));
      }, 900);
    },
    []
  );

  const makeGroupId = () => `grp_${nextGroupSeq.current++}`;

  const addHandCardQuick = useCallback(
    (card: Card) => {
      if (phase !== 'assemble') return;

      const activeTargetId =
        pinnedGroupId && groups.some((g) => g.id === pinnedGroupId)
          ? pinnedGroupId
          : selectedGroupId && groups.some((g) => g.id === selectedGroupId)
          ? selectedGroupId
          : null;

      if (activeTargetId) {
        pushUndo();
        setHand((prev) => prev.filter((c) => c.id !== card.id));
        setGroups((prev) =>
          prev.map((g) =>
            g.id === activeTargetId
              ? { ...g, cards: autoOrderGroupCards([...g.cards, card], heroClass) }
              : g
          )
        );
      } else {
        const nextAtkCount = groups.filter((g) => g.zone === 'attack').length;
        pushUndo();
        const gid = makeGroupId();
        setHand((prev) => prev.filter((c) => c.id !== card.id));
        setGroups((prev) =>
          compactZoneGroups([
            ...prev,
            { id: gid, cards: [card], zone: 'attack', slotIndex: nextAtkCount },
          ])
        );
        setSelectedGroupId(gid);
      }
    },
    [phase, pinnedGroupId, selectedGroupId, groups, pushUndo, heroClass]
  );

  const returnTableCardOnTap = useCallback(
    (card: Card, fromGroupId: string) => {
      if (phase !== 'assemble') return;
      if (!committedIds.has(card.id)) {
        pushUndo();
        setGroups((prev) =>
          compactZoneGroups(
            prev
              .map((g) => {
                if (g.id !== fromGroupId) return g;
                const rem = g.cards.filter((c) => c.id !== card.id);
                return { ...g, cards: autoOrderGroupCards(rem, heroClass) };
              })
              .filter((g) => g.cards.length > 0)
          )
        );
        setHand((prev) => sortHand([...prev, card], handSortMode));
        return;
      }

      // Committed card: return to its turn-start home group if still present
      const homeGroup = turnCheckpoint.groups.find((g) =>
        g.cards.some((c) => c.id === card.id)
      );
      if (homeGroup && homeGroup.id !== fromGroupId && groups.some((g) => g.id === homeGroup.id)) {
        pushUndo();
        setGroups((prev) => {
          const stripped = prev
            .map((g) => {
              if (g.id !== fromGroupId) return g;
              const rem = g.cards.filter((c) => c.id !== card.id);
              return { ...g, cards: autoOrderGroupCards(rem, heroClass) };
            })
            .filter((g) => g.cards.length > 0);
          return compactZoneGroups(
            stripped.map((g) =>
              g.id === homeGroup.id
                ? { ...g, cards: autoOrderGroupCards([...g.cards, card], heroClass) }
                : g
            )
          );
        });
      }
    },
    [phase, committedIds, pushUndo, heroClass, handSortMode, turnCheckpoint.groups, groups]
  );

  const handleUndo = () => {
    if (phase !== 'assemble' || undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setHand(sortHand(prevSnap.hand, handSortMode));
    setGroups(cloneGroups(prevSnap.groups));
    setSelectedGroupId(null);
    setPinnedGroupId(null);
  };

  const handleReset = () => {
    if (phase !== 'assemble') return;
    setHand(sortHand(turnCheckpoint.hand, handSortMode));
    setGroups(cloneGroups(turnCheckpoint.groups));
    setUndoStack([]);
    setSelectedGroupId(null);
    setPinnedGroupId(null);
  };

  const applyDrop = useCallback(
    (drag: ActiveDrag, target: DropTarget | null) => {
      if (phase !== 'assemble' && phase !== 'deploy') return;

      if (!drag.moved) {
        if (phase === 'assemble') {
          if (drag.source.kind === 'hand_card') {
            addHandCardQuick(drag.source.card);
          } else if (drag.source.kind === 'table_card' && !drag.source.fromMini) {
            returnTableCardOnTap(drag.source.card, drag.source.fromGroupId);
          }
        }
        return;
      }

      if (!target) return;

      const { source } = drag;

      // Group drag: in deploy phase move/reorder melds freely; in assemble allow returning uncommitted cards to hand
      if (source.kind === 'group') {
        if (phase === 'assemble') {
          if (target.kind === 'hand') {
            const returnable = source.cards.filter((c) => !committedIds.has(c.id));
            if (returnable.length === 0) return;
            const remaining = source.cards.filter((c) => committedIds.has(c.id));
            pushUndo();
            setGroups((prev) =>
              compactZoneGroups(
                remaining.length === 0
                  ? prev.filter((g) => g.id !== source.groupId)
                  : prev.map((g) =>
                      g.id === source.groupId
                        ? { ...g, cards: autoOrderGroupCards(remaining, heroClass) }
                        : g
                    )
              )
            );
            setHand((prev) => sortHand([...prev, ...returnable], handSortMode));
            if (remaining.length === 0 && selectedGroupId === source.groupId) {
              setSelectedGroupId(null);
            }
          }
          return;
        }

        const atkCount = groups.filter((g) => g.zone === 'attack').length;
        if (target.kind === 'group') {
          if (target.groupId === source.groupId) return;
          const srcGrp = groups.find((g) => g.id === source.groupId);
          const dstGrp = groups.find((g) => g.id === target.groupId);
          if (!srcGrp || !dstGrp) return;
          if (dstGrp.zone === 'attack') {
            setGroups((prev) =>
              compactZoneGroups(moveGroupToAttackAt(prev, source.groupId, dstGrp.slotIndex))
            );
          } else {
            setGroups((prev) =>
              compactZoneGroups(
                prev.map((g) => {
                  if (g.id === srcGrp.id) return { ...g, zone: dstGrp.zone, slotIndex: dstGrp.slotIndex };
                  if (g.id === dstGrp.id) return { ...g, zone: srcGrp.zone, slotIndex: srcGrp.slotIndex };
                  return g;
                })
              )
            );
          }
        } else if (target.kind === 'slot') {
          const srcGrp = groups.find((g) => g.id === source.groupId);
          if (!srcGrp) return;
          if (target.zone === 'attack') {
            setGroups((prev) =>
              compactZoneGroups(moveGroupToAttackAt(prev, source.groupId, target.slotIndex))
            );
          } else {
            const occupant = groups.find(
              (g) => g.zone === target.zone && g.slotIndex === target.slotIndex
            );
            if (occupant?.id === source.groupId) return;
            const nextDefSlot =
              occupant !== undefined
                ? target.slotIndex
                : groups.filter((g) => g.zone === 'defense' && g.id !== source.groupId).length;
            setGroups((prev) =>
              compactZoneGroups(
                prev.map((g) => {
                  if (g.id === srcGrp.id) {
                    return { ...g, zone: target.zone, slotIndex: nextDefSlot };
                  }
                  if (occupant && g.id === occupant.id) {
                    return { ...g, zone: srcGrp.zone, slotIndex: srcGrp.slotIndex };
                  }
                  return g;
                })
              )
            );
          }
        } else if (target.kind === 'zone') {
          if (source.fromZone === target.zone) return;
          if (target.zone === 'attack') {
            setGroups((prev) =>
              compactZoneGroups(moveGroupToAttackAt(prev, source.groupId, atkCount))
            );
          } else {
            const nextDefCount = groups.filter((g) => g.zone === 'defense').length;
            setGroups((prev) =>
              compactZoneGroups(
                prev.map((g) =>
                  g.id === source.groupId ? { ...g, zone: 'defense', slotIndex: nextDefCount } : g
                )
              )
            );
          }
        }
        return;
      }

      // Single card drag is Phase 1 ('assemble') only
      if (phase !== 'assemble') return;

      const card = source.card;
      const fromGroupId = source.kind === 'table_card' ? source.fromGroupId : undefined;

      if (target.kind === 'hand') {
        if (!fromGroupId || committedIds.has(card.id)) return;
        pushUndo();
        setGroups((prev) =>
          compactZoneGroups(
            prev
              .map((g) => {
                if (g.id !== fromGroupId) return g;
                const rem = g.cards.filter((c) => c.id !== card.id);
                return { ...g, cards: autoOrderGroupCards(rem, heroClass) };
              })
              .filter((g) => g.cards.length > 0)
          )
        );
        setHand((prev) => sortHand([...prev, card], handSortMode));
        return;
      }

      if (target.kind === 'slot' || target.kind === 'zone') {
        pushUndo();
        const newId = makeGroupId();
        if (fromGroupId) {
          setGroups((prev) => {
            const stripped = prev
              .map((g) => {
                if (g.id !== fromGroupId) return g;
                const rem = g.cards.filter((c) => c.id !== card.id);
                return { ...g, cards: autoOrderGroupCards(rem, heroClass) };
              })
              .filter((g) => g.cards.length > 0);
            const nextAtkCount = stripped.filter((g) => g.zone === 'attack').length;
            return compactZoneGroups([
              ...stripped,
              { id: newId, cards: [card], zone: 'attack', slotIndex: nextAtkCount },
            ]);
          });
        } else {
          setHand((prev) => prev.filter((c) => c.id !== card.id));
          setGroups((prev) => {
            const nextAtkCount = prev.filter((g) => g.zone === 'attack').length;
            return compactZoneGroups([
              ...prev,
              { id: newId, cards: [card], zone: 'attack', slotIndex: nextAtkCount },
            ]);
          });
        }
        setSelectedGroupId(newId);
        return;
      }

      if (target.kind === 'group') {
        if (fromGroupId && fromGroupId === target.groupId) {
          const origin = groups.find((g) => g.id === fromGroupId);
          if (!origin || origin.cards.length <= 1) return;
          pushUndo();
          setGroups((prev) =>
            prev.map((g) => {
              if (g.id !== fromGroupId) return g;
              const oldIdx = g.cards.findIndex((c) => c.id === card.id);
              if (oldIdx < 0) return g;
              let adjustedIndex = target.insertIndex;
              if (oldIdx < adjustedIndex) {
                adjustedIndex = Math.max(0, adjustedIndex - 1);
              }
              const copy = g.cards.filter((c) => c.id !== card.id);
              const clamped = Math.max(0, Math.min(copy.length, adjustedIndex));
              copy.splice(clamped, 0, card);
              return { ...g, cards: autoOrderGroupCards(copy, heroClass) };
            })
          );
          setSelectedGroupId(target.groupId);
          return;
        }

        pushUndo();
        setGroups((prev) => {
          const nextGroups = fromGroupId
            ? prev
                .map((g) => {
                  if (g.id !== fromGroupId) return g;
                  const rem = g.cards.filter((c) => c.id !== card.id);
                  return { ...g, cards: autoOrderGroupCards(rem, heroClass) };
                })
                .filter((g) => g.cards.length > 0)
            : prev.slice();

          return compactZoneGroups(
            nextGroups.map((g) => {
              if (g.id !== target.groupId) return g;
              const copy = g.cards.slice();
              const clamped = Math.max(0, Math.min(copy.length, target.insertIndex));
              copy.splice(clamped, 0, card);
              return { ...g, cards: autoOrderGroupCards(copy, heroClass) };
            })
          );
        });

        if (!fromGroupId) {
          setHand((prev) => prev.filter((c) => c.id !== card.id));
        }
        setSelectedGroupId(target.groupId);
      }
    },
    [
      phase,
      addHandCardQuick,
      returnTableCardOnTap,
      selectedGroupId,
      groups,
      committedIds,
      pushUndo,
      handSortMode,
      heroClass,
    ]
  );

  const resolveDragTarget = useCallback(
    (drag: ActiveDrag, clientX: number, clientY: number): DropTarget | null => {
      const atkCount = groups.filter((g) => g.zone === 'attack').length;

      if (phase === 'deploy' && drag.source.kind === 'group') {
        const els = document.elementsFromPoint(clientX, clientY);
        const insideAttackMat = els.some(
          (el) => el instanceof HTMLElement && el.dataset.dropZone === 'attack'
        );

        if (insideAttackMat) {
          const rects = attackSlotRectsRef.current;
          if (drag.source.fromZone === 'attack') {
            const validRects = rects.filter((r) => r.slotIndex < Math.max(1, atkCount));
            const exact = validRects.find(
              (r) =>
                clientX >= r.rect.left &&
                clientX <= r.rect.right &&
                clientY >= r.rect.top &&
                clientY <= r.rect.bottom
            );
            if (exact) return { kind: 'slot', zone: 'attack', slotIndex: exact.slotIndex };
            if (validRects.length > 0) {
              if (clientX < validRects[0].rect.left) {
                return { kind: 'slot', zone: 'attack', slotIndex: validRects[0].slotIndex };
              }
              const last = validRects[validRects.length - 1];
              if (clientX > last.rect.right) {
                return { kind: 'slot', zone: 'attack', slotIndex: last.slotIndex };
              }
              let best = validRects[0];
              let bestDist = Infinity;
              for (const r of validRects) {
                const cx = (r.rect.left + r.rect.right) / 2;
                const cy = (r.rect.top + r.rect.bottom) / 2;
                const dist = Math.hypot(clientX - cx, clientY - cy);
                if (dist < bestDist) {
                  bestDist = dist;
                  best = r;
                }
              }
              return { kind: 'slot', zone: 'attack', slotIndex: best.slotIndex };
            }
            return { kind: 'slot', zone: 'attack', slotIndex: 0 };
          }

          // Dragging a Defense group into Attack mat (unlimited slots)
          const occupiedHit = rects.find(
            (r) =>
              r.slotIndex < atkCount &&
              clientX >= r.rect.left &&
              clientX <= r.rect.right &&
              clientY >= r.rect.top &&
              clientY <= r.rect.bottom
          );
          if (occupiedHit) {
            return { kind: 'slot', zone: 'attack', slotIndex: occupiedHit.slotIndex };
          }
          return { kind: 'slot', zone: 'attack', slotIndex: atkCount };
        }

        return hitTestDropTarget(clientX, clientY);
      }

      // Phase 1 ('assemble') drag
      return hitTestDropTarget(clientX, clientY);
    },
    [groups, phase]
  );

  useEffect(() => {
    if (!activeDrag) return;

    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      const threshold = activeDrag.pointerType === 'mouse' ? 5 : 12;
      const moved = activeDrag.moved || Math.hypot(dx, dy) > threshold;
      setActiveDrag((prev) =>
        prev ? { ...prev, clientX: e.clientX, clientY: e.clientY, moved } : null
      );
      if (moved) {
        setHoverTarget(resolveDragTarget(activeDrag, e.clientX, e.clientY));
      }
    };

    const onUp = (e: PointerEvent) => {
      const target = activeDrag.moved ? resolveDragTarget(activeDrag, e.clientX, e.clientY) : null;
      applyDrop(activeDrag, target);
      attackSlotRectsRef.current = [];
      setActiveDrag(null);
      setHoverTarget(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [activeDrag, applyDrop, resolveDragTarget]);

  const startHandDrag = (e: React.PointerEvent<HTMLDivElement>, card: Card) => {
    if (phase !== 'assemble' || e.button !== 0) return;
    e.preventDefault();
    setActiveDrag({
      source: { kind: 'hand_card', card },
      clientX: e.clientX,
      clientY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      pointerType: e.pointerType,
    });
  };

  const startTableCardDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    card: Card,
    fromGroupId: string,
    fromMini = false
  ) => {
    if (phase !== 'assemble' || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setActiveDrag({
      source: { kind: 'table_card', card, fromGroupId, fromMini },
      clientX: e.clientX,
      clientY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      pointerType: e.pointerType,
    });
  };

  const startGroupDrag = (e: React.PointerEvent<HTMLDivElement>, group: TableGroup) => {
    if ((phase !== 'assemble' && phase !== 'deploy') || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (phase === 'deploy') {
      const slotEls = document.querySelectorAll<HTMLElement>('[data-drop-slot-zone="attack"]');
      attackSlotRectsRef.current = Array.from(slotEls)
        .map((el) => ({
          slotIndex: Number(el.dataset.dropSlotIndex),
          rect: el.getBoundingClientRect(),
        }))
        .sort((a, b) => a.slotIndex - b.slotIndex);
    } else {
      attackSlotRectsRef.current = [];
    }
    setActiveDrag({
      source: { kind: 'group', groupId: group.id, cards: group.cards, fromZone: group.zone },
      clientX: e.clientX,
      clientY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      pointerType: e.pointerType,
    });
  };

  const handleToggleZone = (groupId: string) => {
    if (phase !== 'deploy') return;
    const grp = groups.find((g) => g.id === groupId);
    if (!grp) return;
    const nextZone: Zone = grp.zone === 'defense' ? 'attack' : 'defense';
    if (nextZone === 'attack') {
      const atkCount = groups.filter((g) => g.zone === 'attack').length;
      setGroups((prev) => compactZoneGroups(moveGroupToAttackAt(prev, groupId, atkCount)));
    } else {
      const defCount = groups.filter((g) => g.zone === 'defense').length;
      setGroups((prev) =>
        compactZoneGroups(
          prev.map((g) => (g.id === groupId ? { ...g, zone: 'defense', slotIndex: defCount } : g))
        )
      );
    }
  };

  const handleReturnGroupToHand = (groupId: string) => {
    if (phase !== 'assemble') return;
    const target = groups.find((g) => g.id === groupId);
    if (!target) return;
    const returnable = target.cards.filter((c) => !committedIds.has(c.id));
    if (returnable.length === 0) return;
    const remaining = target.cards.filter((c) => committedIds.has(c.id));
    pushUndo();
    setGroups((prev) =>
      compactZoneGroups(
        remaining.length === 0
          ? prev.filter((g) => g.id !== groupId)
          : prev.map((g) =>
              g.id === groupId ? { ...g, cards: autoOrderGroupCards(remaining, heroClass) } : g
            )
      )
    );
    setHand((prev) => sortHand([...prev, ...returnable], handSortMode));
    if (remaining.length === 0 && selectedGroupId === groupId) setSelectedGroupId(null);
  };

  const handleAllDefend = () => {
    if (phase !== 'deploy') return;
    const zoneMap = computeAllDefend(groups, evals);
    setGroups((prev) => reassignZoneSlots(prev, zoneMap));
  };

  const handleAutoDefend = () => {
    if (phase !== 'deploy') return;
    const incoming = getTotalIncoming(enemies);
    const zoneMap = computeAutoDefend(groups, evals, incoming);
    setGroups((prev) => reassignZoneSlots(prev, zoneMap));
  };

  const handleAllAttack = () => {
    if (phase !== 'deploy') return;
    const zoneMap = computeAllAttack(groups, evals);
    setGroups((prev) => reassignZoneSlots(prev, zoneMap));
  };

  const handleReady = () => {
    if (!canReady) return;
    const incoming = getTotalIncoming(enemies);
    const zoneMap = computeAutoDefend(groups, evals, incoming);
    setGroups((prev) => reassignZoneSlots(prev, zoneMap));
    setSelectedGroupId(null);
    setPinnedGroupId(null);
    setPhase('deploy');
  };

  const handleCancelDeploy = () => {
    if (phase !== 'deploy') return;
    setSelectedGroupId(null);
    setPinnedGroupId(null);
    setPhase('assemble');
  };

  const startEncounter = (
    nodeIndex: number,
    nextNodes: ActNode[],
    nextDrawPile: Card[],
    nextDiscardPile: Card[]
  ) => {
    const node = nextNodes[nodeIndex];
    const drawRes = drawGuaranteedStartHand(nextDrawPile, nextDiscardPile, START_HAND_SIZE);
    const nextHand = sortHand(drawRes.drawn, handSortMode);
    setCurrentNodeIndex(nodeIndex);
    setNodes(nextNodes);
    setTurn(1);
    setDrawPile(drawRes.drawPile);
    setDiscardPile(drawRes.discardPile);
    setHand(nextHand);
    setGroups([]);
    setCommittedIds(new Set());
    setUndoStack([]);
    setTurnCheckpoint({ hand: nextHand.slice(), groups: [] });
    setSelectedGroupId(null);
    setPinnedGroupId(null);
    setComboState(null);
    setOverkillEnemyId(null);
    setOverkillTriggered(false);
    setHandClearFlash(false);
    setHeroAttackVariant(1);
    setChestOpen(false);
    setEnemies(createEncounterEnemies(nodeIndex, node.kind));
    setPhase('assemble');
  };

  const runAndTransitionToNextNode = (
    nextIdx: number,
    nextNodes: ActNode[],
    nextDrawPile: Card[],
    nextDiscardPile: Card[]
  ) => {
    setPhase('running');
    schedule(() => {
      setPhase('transition');
    }, 1050);
    schedule(() => {
      if (nextNodes[nextIdx].kind === 'rest') {
        setNodes(nextNodes);
        setCurrentNodeIndex(nextIdx);
        setPlayerHp((hp) => Math.min(MAX_HP, hp + 35));
        setPhase('rest');
      } else {
        startEncounter(nextIdx, nextNodes, nextDrawPile, nextDiscardPile);
      }
    }, 1420);
  };

  const handleOpenChest = () => {
    if (phase !== 'chest' || chestOpen) return;
    setChestOpen(true);
    schedule(() => {
      setPhase('reward');
    }, 380);
  };

  const handlePickReward = (reward: RewardKind) => {
    if (reward === 'heal') {
      setPlayerHp((hp) => Math.min(MAX_HP, hp + 25));
    } else if (reward === 'power_up') {
      setPowerBonusPct((p) => p + 15);
    } else if (reward === 'double_supply') {
      setDoubleSupplyBonus((d) => Math.min(0.63, Number((d + 0.15).toFixed(2))));
    }

    const nextIdx = currentNodeIndex + 1;
    runAndTransitionToNextNode(nextIdx, nodes, drawPile, discardPile);
  };

  const finishEncounterVictory = () => {
    const tableCards = groups.flatMap((g) => g.cards);
    const nextDiscard = [...discardPile, ...hand, ...tableCards];
    const nextNodes = nodes.map((n, idx) =>
      idx === currentNodeIndex ? { ...n, cleared: true } : n
    );

    setNodes(nextNodes);
    setDiscardPile(nextDiscard);
    setHand([]);
    setGroups([]);
    setCommittedIds(new Set());
    setUndoStack([]);
    setSelectedGroupId(null);
    setPinnedGroupId(null);
    setComboState(null);
    setOverkillEnemyId(null);
    setOverkillTriggered(false);
    setHandClearFlash(false);
    setHeroAttackVariant(1);

    if (currentNodeIndex >= nodes.length - 1) {
      setPhase('victory');
      return;
    }

    setChestOpen(false);
    setPhase('chest');
  };

  const handleBattle = () => {
    if (!canBattle) return;
    setPhase('animating');
    setUndoStack([]);
    setPinnedGroupId(null);

    const attackMelds: {
      id: string;
      power: number;
      pierce: boolean;
      shout: string;
      meldType: MeldType | null;
    }[] = groups
      .filter((g) => g.zone === 'attack' && evals[g.id]?.valid && evals[g.id].type !== null)
      .slice()
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((g) => ({
        id: g.id,
        power: evals[g.id].power,
        pierce: evals[g.id].type === 'royal_straight_flush',
        shout: MELD_SHOUTS[evals[g.id].type!],
        meldType: evals[g.id].type,
      }));
    if (clearBonusPower > 0) {
      attackMelds.push({
        id: CLEAR_MELD_ID,
        power: clearBonusPower,
        pierce: false,
        shout: 'CLEAR!!',
        meldType: null,
      });
    }
    const res = resolveCombatTurn(
      playerHp,
      MAX_HP,
      attackMelds.map(({ id, power, pierce }) => ({ id, power, pierce })),
      totalDefense,
      enemies
    );
    const activeFrontAfter = res.updatedEnemies.find((e) => e.hp > 0);

    let afterHeroMs = 80;

    // Step 1: Synchronized per-meld ordered flash + skill shout + overkill-cut (or Royal pierce)
    if (res.meldStrikes.length > 0) {
      const finalStrike = res.meldStrikes[res.meldStrikes.length - 1];
      const finalHit = finalStrike?.hits[finalStrike.hits.length - 1];
      if (res.victory && finalHit) {
        setOverkillEnemyId(finalHit.enemyId);
        setOverkillTriggered(false);
      } else {
        setOverkillEnemyId(null);
        setOverkillTriggered(false);
      }

      setHeroAnim('hop_in');
      let cursor = 230;
      let runningTotal = 0;
      let runningHits = 0;

      for (const strike of res.meldStrikes) {
        const meldMeta = attackMelds.find((m) => m.id === strike.meldId);
        const isClearStrike = strike.meldId === CLEAR_MELD_ID;
        let strikeCarry = strike.power;
        const meldStart = cursor;

        schedule(() => {
          setFiringGroupId(strike.meldId);
          setHeroShout(meldMeta?.shout ?? null);
          setHeroCarryAttack(strike.power);
          if (isClearStrike) {
            setHandClearFlash(true);
          }
        }, meldStart);

        strike.hits.forEach((hit, hitIdx) => {
          const strikeAt = cursor;
          const shownDmg = hit.displayDmg ?? hit.dmg;
          const nextCarry = Math.max(0, strikeCarry - shownDmg);
          strikeCarry = nextCarry;
          runningTotal += shownDmg;
          runningHits += 1;
          const snapTotal = runningTotal;
          const snapHits = runningHits;
          const isHeavyStrike =
            isClearStrike ||
            meldMeta?.meldType === 'four_card' ||
            meldMeta?.meldType === 'full_house' ||
            meldMeta?.meldType === 'flush' ||
            meldMeta?.meldType === 'long_straight' ||
            meldMeta?.meldType === 'straight_flush' ||
            meldMeta?.meldType === 'royal_straight_flush';
          const variant: 1 | 2 | 3 = isHeavyStrike
            ? 3
            : (((runningHits - 1) % 3) + 1) as 1 | 2 | 3;

          schedule(() => {
            setHeroAttackVariant(variant);
            setHeroAnim('slash');
            setEnemyHitIds({ [hit.enemyId]: true });
            pushPopup(hit.enemyId, `-${shownDmg}`, isClearStrike ? 'clr' : 'atk');
            setComboState({ total: snapTotal, hits: snapHits, pulseKey: snapHits, fading: false });
            setHeroCarryAttack(nextCarry);
            if (hit.overkill) {
              setOverkillTriggered(true);
            }
            setEnemies((prev) =>
              prev.map((e) =>
                e.id === hit.enemyId ? { ...e, hp: Math.max(0, e.hp - hit.dmg) } : e
              )
            );
          }, strikeAt);

          schedule(() => {
            setEnemyHitIds({});
            setHeroAnim('poised');
          }, strikeAt + 220);

          cursor += hitIdx < strike.hits.length - 1 ? 340 : 420;
        });
      }

      schedule(() => {
        setFiringGroupId(null);
        setHeroShout(null);
        setHeroCarryAttack(null);
        setHandClearFlash(false);
        setHeroAnim('hop_back');
      }, cursor);

      schedule(() => {
        setComboState((prev) => (prev ? { ...prev, fading: true } : null));
      }, cursor + 220);

      schedule(() => {
        setComboState(null);
      }, cursor + 580);

      schedule(() => {
        setHeroAnim('idle');
      }, cursor + 250);

      afterHeroMs = cursor + 320;
    }

    if (res.victory) {
      schedule(() => {
        finishEncounterVictory();
      }, afterHeroMs + 180);
      return;
    }

    // Step 2: If original front enemy was killed, newly stepped-up enemy is not ready to attack
    const frontKilled = res.totalIncoming === 0;
    const finalizeTurn = () => {
      setHeroAnim('idle');
      setEnemyAnimId(null);
      setEnemies(res.updatedEnemies);

      if (res.defeat) {
        setPhase('defeat');
        return;
      }

      // Lock all cards currently on the table as committed (Rummikub rule)
      const nextCommitted = new Set(committedIds);
      for (const g of groups) {
        for (const c of g.cards) nextCommitted.add(c.id);
      }
      setCommittedIds(nextCommitted);

      const packs = generateSupplyChoices(drawPile, discardPile, Math.random, {
        doubleChance: Math.min(0.85, 0.22 + doubleSupplyBonus),
      });
      setSupplyPacks(packs);
      setPhase('supply');
    };

    if (frontKilled) {
      schedule(finalizeTurn, afterHeroMs);
      return;
    }

    // Official 1:1 counterattack from the surviving front enemy
    schedule(() => {
      if (activeFrontAfter) setEnemyAnimId(activeFrontAfter.id);
    }, afterHeroMs);

    schedule(() => {
      if (res.damageTaken > 0) {
        setHeroAnim('hit');
        pushPopup('hero', `-${res.damageTaken}`, 'hit');
      } else {
        setHeroAnim('defend');
        pushPopup('hero', `🛡 ${res.damageBlocked}`, 'blk');
      }
      setPlayerHp(res.newPlayerHp);
    }, afterHeroMs + 170);

    schedule(finalizeTurn, afterHeroMs + 520);
  };

  const handlePickSupply = (pack: SupplyPack) => {
    const claimed = claimSupplyPack(drawPile, discardPile, pack);
    const nextHand = sortHand([...hand, ...claimed.claimed], handSortMode);
    setDrawPile(claimed.drawPile);
    setDiscardPile(claimed.discardPile);
    setHand(nextHand);
    setSupplyPacks([]);
    setTurn((t) => t + 1);
    setUndoStack([]);
    setTurnCheckpoint({
      hand: nextHand.slice(),
      groups: cloneGroups(groups),
    });
    setPhase('assemble');
  };

  const handleContinueFromRest = () => {
    const nextNodes = nodes.map((n, idx) =>
      idx === currentNodeIndex ? { ...n, cleared: true } : n
    );
    runAndTransitionToNextNode(currentNodeIndex + 1, nextNodes, drawPile, discardPile);
  };

  const handleSelectClass = (id: HeroClassId) => {
    setHeroClass(id);
    setPhase('assemble');
  };

  const handleRestart = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    const fresh = initState();
    setPlayerHp(MAX_HP);
    setPowerBonusPct(0);
    setDoubleSupplyBonus(0);
    setNodes(fresh.nodes);
    setCurrentNodeIndex(0);
    setTurn(1);
    setDrawPile(fresh.drawPile);
    setDiscardPile(fresh.discardPile);
    setHand(fresh.hand);
    setGroups([]);
    setCommittedIds(new Set());
    setUndoStack([]);
    setTurnCheckpoint({ hand: fresh.hand.slice(), groups: [] });
    setEnemies(fresh.enemies);
    setChestOpen(false);
    setSupplyPacks([]);
    setSelectedGroupId(null);
    setPinnedGroupId(null);
    setHeroAnim('idle');
    setHeroAttackVariant(1);
    setHeroShout(null);
    setFiringGroupId(null);
    setHeroCarryAttack(null);
    setEnemyAnimId(null);
    setEnemyHitIds({});
    setDamagePopups([]);
    setComboState(null);
    setOverkillEnemyId(null);
    setOverkillTriggered(false);
    setHandClearFlash(false);
    setHandSortMode('rank');
    setPhase('class_select');
  };

  const canReset =
    undoStack.length > 0 ||
    hand.length !== turnCheckpoint.hand.length ||
    groups.length !== turnCheckpoint.groups.length;

  const isDeskSplit = phase === 'deploy' || phase === 'animating';
  const tablePhase: 'assemble' | 'deploy' | 'animating' =
    phase === 'deploy' ? 'deploy' : phase === 'animating' ? 'animating' : 'assemble';
  const heroPose: HeroPose =
    phase === 'defeat'
      ? 'dead'
      : phase === 'victory' || phase === 'chest' || phase === 'reward'
      ? 'victory'
      : phase === 'running'
      ? 'run'
      : heroAnim === 'slash'
      ? (`attack${heroAttackVariant}` as HeroPose)
      : heroAnim === 'hop_in' || heroAnim === 'hop_back' || heroAnim === 'poised'
      ? 'run'
      : heroAnim === 'defend'
      ? 'defend'
      : heroAnim === 'hit'
      ? 'hit'
      : 'idle';

  return (
    <div className="viewport-root" onClick={() => setSelectedGroupId(null)}>
      <div className="game-frame">
        <Battlefield
          playerHp={playerHp}
          maxHp={MAX_HP}
          turn={turn}
          nodes={nodes}
          currentNodeIndex={currentNodeIndex}
          enemies={enemies}
          groups={groups}
          evals={evals}
          clearBonusPower={clearBonusPower}
          heroClass={heroClass}
          heroPose={heroPose}
          heroAnim={heroAnim}
          heroCarryAttack={heroCarryAttack}
          heroShout={heroShout}
          firingGroupId={firingGroupId}
          enemyAnimId={enemyAnimId}
          enemyHitIds={enemyHitIds}
          isRunning={phase === 'running'}
          showCombatPreview={phase === 'deploy'}
          showMeldStacks={phase === 'deploy' || phase === 'animating'}
          showChest={phase === 'chest' || phase === 'reward'}
          chestOpen={chestOpen}
          damagePopups={damagePopups}
          comboState={comboState}
          overkillEnemyId={overkillEnemyId}
          overkillTriggered={overkillTriggered}
          onOpenChest={handleOpenChest}
        />

        <div className={`desk-area ${isDeskSplit ? 'desk-phase-deploy' : 'desk-phase-assemble'}`}>
          <SplitTable
            tablePhase={tablePhase}
            groups={groups}
            evals={evals}
            committedIds={committedIds}
            totalDefense={totalDefense}
            totalAttack={totalAttack}
            selectedGroupId={selectedGroupId}
            pinnedGroupId={pinnedGroupId}
            firingGroupId={firingGroupId}
            activeDrag={activeDrag}
            hoverTarget={hoverTarget}
            hasInvalid={hasInvalid}
            onStartCardDrag={startTableCardDrag}
            onStartGroupDrag={startGroupDrag}
            onToggleZone={handleToggleZone}
            onSelectGroup={setSelectedGroupId}
            onPinGroup={setPinnedGroupId}
            onReturnGroupToHand={handleReturnGroupToHand}
          />

          <HandRack
            hand={hand}
            sortMode={handSortMode}
            deckCount={drawPile.length}
            discardCount={discardPile.length}
            isLocked={phase !== 'assemble'}
            isHandClear={isHandClear}
            clearBonusPower={clearBonusPower}
            handClearFlash={handClearFlash}
            activeDrag={activeDrag}
            hoverTarget={hoverTarget}
            onStartHandDrag={startHandDrag}
            onSortRank={() => {
              setHandSortMode('rank');
              setHand((prev) => sortCardsByRank(prev));
            }}
            onSortSuit={() => {
              setHandSortMode('suit');
              setHand((prev) => sortCardsBySuit(prev));
            }}
            onOpenDeckViewer={() => setShowDeckViewer(true)}
          />

          {/* 3-piece morphing dock: straddles unified table top/bottom in Phase 1, aligns flush in split center in Phase 2 */}
          <div className={`dock-top-action ${isDeskSplit ? 'dock-top-deploy' : 'dock-top-assemble'}`}>
            {isDeskSplit ? (
              <button
                type="button"
                className={`ctrl-btn btn-battle dock-primary-btn ${canBattle ? 'btn-battle-ready' : ''}`}
                disabled={!canBattle}
                onClick={handleBattle}
              >
                Battle
              </button>
            ) : (
              <button
                type="button"
                className={`ctrl-btn btn-battle dock-primary-btn ${canReady ? 'btn-battle-ready' : ''}`}
                disabled={!canReady}
                onClick={handleReady}
              >
                READY
              </button>
            )}
          </div>

          <div className={`dock-mid-arrows ${isDeskSplit ? 'dock-mid-visible' : 'dock-mid-hidden'}`}>
            <button
              type="button"
              className="ctrl-btn btn-defend btn-arrow"
              disabled={phase !== 'deploy' || groups.length === 0}
              onClick={handleAllDefend}
              title="All Defence (←)"
            >
              <span className="btn-arrow-icon">🛡</span>
              <span className="btn-arrow-dir">◀◀</span>
            </button>
            <button
              type="button"
              className="ctrl-btn btn-optimal btn-arrow"
              disabled={phase !== 'deploy' || groups.length === 0}
              onClick={handleAutoDefend}
              title="Balance (← →)"
            >
              <span className="btn-arrow-icon">⚖</span>
              <span className="btn-arrow-dir">◀▶</span>
            </button>
            <button
              type="button"
              className="ctrl-btn btn-attack btn-arrow"
              disabled={phase !== 'deploy' || groups.length === 0}
              onClick={handleAllAttack}
              title="All Attack (→)"
            >
              <span className="btn-arrow-icon">⚔</span>
              <span className="btn-arrow-dir">▶▶</span>
            </button>
          </div>

          <div className={`dock-bottom-tools ${isDeskSplit ? 'dock-bottom-deploy' : 'dock-bottom-assemble'}`}>
            {isDeskSplit ? (
              <button
                type="button"
                className="mini-tool-btn btn-cancel-full"
                disabled={phase !== 'deploy'}
                onClick={handleCancelDeploy}
                title="Back to Assembly"
              >
                ← Cancel
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="mini-tool-btn btn-half"
                  disabled={undoStack.length === 0 || phase !== 'assemble'}
                  onClick={handleUndo}
                  title="Undo"
                >
                  ↩ Undo
                </button>
                <button
                  type="button"
                  className="mini-tool-btn btn-half"
                  disabled={!canReset || phase !== 'assemble'}
                  onClick={handleReset}
                  title="Reset Turn"
                >
                  ↺ Reset
                </button>
              </>
            )}
          </div>
        </div>

        {/* Transition curtain */}
        <div className={`screen-curtain ${phase === 'transition' ? 'curtain-active' : ''}`} />

        {/* Modals */}
        {showDeckViewer && (
          <DeckViewerModal
            locations={locations}
            heroClass={heroClass}
            powerBonusPct={powerBonusPct}
            onClose={() => setShowDeckViewer(false)}
          />
        )}

        {phase === 'supply' && <SupplyModal packs={supplyPacks} onPick={handlePickSupply} />}

        {phase === 'class_select' && (
          <div className="modal-backdrop">
            <div className="class-select-panel">
              {(['warrior', 'rogue', 'mage'] as HeroClassId[]).map((id) => {
                const cfg = HERO_CLASSES[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`class-card class-${id}`}
                    onClick={() => handleSelectClass(id)}
                  >
                    <span className="class-icon">
                      {id === 'warrior' ? '🛡' : id === 'rogue' ? '🗡' : '✦'}
                    </span>
                    <span className="class-name">{cfg.name}</span>
                    <span className="class-summary">{cfg.summary}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {phase === 'reward' && (
          <div className="modal-backdrop">
            <div className="reward-choices">
              <button
                type="button"
                className="reward-card"
                onClick={() => handlePickReward('heal')}
              >
                <span className="reward-icon">♥</span>
                <span className="reward-label">+25 HP</span>
              </button>
              <button
                type="button"
                className="reward-card"
                onClick={() => handlePickReward('power_up')}
              >
                <span className="reward-icon">⚔</span>
                <span className="reward-label">모든 족보 +15%</span>
              </button>
              <button
                type="button"
                className="reward-card"
                onClick={() => handlePickReward('double_supply')}
              >
                <span className="reward-icon">📦</span>
                <span className="reward-label">2장 보급 +15%</span>
              </button>
            </div>
          </div>
        )}

        {phase === 'rest' && (
          <div className="modal-backdrop">
            <div className="modal-card status-modal">
              <div className="status-icon">⛺</div>
              <div className="status-sub">+35 HP</div>
              <button
                type="button"
                className="ctrl-btn btn-battle btn-battle-ready"
                onClick={handleContinueFromRest}
              >
                → BOSS
              </button>
            </div>
          </div>
        )}

        {(phase === 'victory' || phase === 'defeat') && (
          <div className="modal-backdrop">
            <div className="modal-card status-modal">
              <div className="status-icon">{phase === 'victory' ? '♛' : '☠'}</div>
              <div className="status-title">{phase === 'victory' ? 'ACT 1 CLEAR!' : 'DEFEAT'}</div>
              <button
                type="button"
                className="ctrl-btn btn-battle btn-battle-ready"
                onClick={handleRestart}
              >
                ↻
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Drag ghost overlay rendered outside scaled frame so pointer coords match at any viewport */}
      {activeDrag?.moved && (
        <div
          className="drag-ghost"
          style={{
            transform: `translate(${activeDrag.clientX}px, ${activeDrag.clientY}px) translate(-50%, ${
              activeDrag.pointerType !== 'mouse' ? '-78%' : '-50%'
            })`,
          }}
        >
          {activeDrag.source.kind === 'group' ? (
            <div className="drag-ghost-group">
              {activeDrag.source.cards.map((c) => (
                <CardView key={c.id} card={c} compact />
              ))}
            </div>
          ) : (
            <CardView card={activeDrag.source.card} compact />
          )}
        </div>
      )}
    </div>
  );
};
