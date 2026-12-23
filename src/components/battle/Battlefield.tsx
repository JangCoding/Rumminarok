import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CLEAR_MELD_ID, resolveCombatTurn } from '../../engine/combat';
import { ActNode, Enemy, HeroAnimState, HeroClassId, HeroPose, MeldEval, TableGroup } from '../../engine/types';
import { ChestSprite, EnemySprite, HeroSprite } from './PixelSprites';

interface EnemyComboState {
  total: number;
  hits: number;
  pulseKey: number;
  fading: boolean;
}

interface BattlefieldProps {
  playerHp: number;
  maxHp: number;
  turn: number;
  nodes: ActNode[];
  currentNodeIndex: number;
  enemies: Enemy[];
  groups: TableGroup[];
  evals: Record<string, MeldEval>;
  clearBonusPower: number;
  heroClass: HeroClassId;
  heroPose: HeroPose;
  heroAnim: HeroAnimState;
  heroCarryAttack: number | null;
  heroShout: string | null;
  firingGroupId: string | null;
  enemyAnimId: string | null;
  enemyHitIds: Record<string, boolean>;
  isRunning: boolean;
  showCombatPreview: boolean;
  showMeldStacks?: boolean;
  showChest: boolean;
  chestOpen: boolean;
  damagePopups: { id: string; target: 'hero' | string; text: string; kind: 'atk' | 'blk' | 'hit' | 'clr' }[];
  comboState: EnemyComboState | null;
  overkillEnemyId: string | null;
  overkillTriggered: boolean;
  onOpenChest: () => void;
}

const PEAK_STEPS = [1.0, 0.78, 0.58, 0.42];
const PULSE_DUR = 1.05;
const STEP_GAP = 0.55;
const CYCLE_PAUSE = 0.4;

const NODE_ICONS: Record<ActNode['kind'], string> = {
  normal: '⚔',
  elite: '☠',
  rest: '⛺',
  boss: '♛',
};

export const Battlefield: React.FC<BattlefieldProps> = ({
  playerHp,
  maxHp,
  turn,
  nodes,
  currentNodeIndex,
  enemies,
  groups,
  evals,
  clearBonusPower,
  heroClass,
  heroPose,
  heroAnim,
  heroCarryAttack,
  heroShout,
  firingGroupId,
  enemyAnimId,
  enemyHitIds,
  isRunning,
  showCombatPreview,
  showMeldStacks = true,
  showChest,
  chestOpen,
  damagePopups,
  comboState,
  overkillEnemyId,
  overkillTriggered,
  onOpenChest,
}) => {
  const prevComboRef = useRef(0);
  const [displayComboTotal, setDisplayComboTotal] = useState(0);

  useEffect(() => {
    if (!comboState) {
      prevComboRef.current = 0;
      setDisplayComboTotal(0);
      return;
    }

    const fromVal = prevComboRef.current;
    const toVal = comboState.total;
    if (fromVal === toVal) {
      setDisplayComboTotal(toVal);
      return;
    }

    const duration = 160;
    const startAt = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextVal = Math.round(fromVal + (toVal - fromVal) * eased);
      setDisplayComboTotal(nextVal);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevComboRef.current = toVal;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      prevComboRef.current = toVal;
    };
  }, [comboState?.total, comboState?.pulseKey]);

  const comboTier = comboState
    ? comboState.total >= 80
      ? 4
      : comboState.total >= 40
      ? 3
      : comboState.total >= 20
      ? 2
      : 1
    : 1;
  const defenseMelds = groups
    .filter((g) => g.zone === 'defense' && evals[g.id]?.valid)
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((g) => ({
      id: g.id,
      power: evals[g.id].power,
      activated: Boolean(evals[g.id].activated),
    }));
  const attackMelds = groups
    .filter((g) => g.zone === 'attack' && evals[g.id]?.valid)
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((g) => ({
      id: g.id,
      power: evals[g.id].power,
      activated: Boolean(evals[g.id].activated),
    }));
  const totalDefense = defenseMelds.reduce((sum, m) => sum + m.power, 0);
  const totalAttack = attackMelds.reduce((sum, m) => sum + m.power, 0);

  const currentNode = nodes[currentNodeIndex];
  const isBossFight = currentNode?.kind === 'boss';
  const livingEnemies = enemies.filter((e) => e.hp > 0);
  const displayedEnemies = enemies.filter(
    (e) => e.hp > 0 || (overkillEnemyId !== null && e.id === overkillEnemyId)
  );

  const attackInputs = useMemo(() => {
    const base = groups
      .filter((g) => g.zone === 'attack' && evals[g.id]?.valid && evals[g.id].type !== null)
      .slice()
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((g) => ({
        id: g.id,
        power: evals[g.id].power,
        pierce: evals[g.id].type === 'royal_straight_flush',
      }));
    if (clearBonusPower > 0) {
      base.push({ id: CLEAR_MELD_ID, power: clearBonusPower, pierce: false });
    }
    return base;
  }, [groups, evals, clearBonusPower]);

  const preview = useMemo(() => {
    if (!showCombatPreview || livingEnemies.length === 0) return null;
    return resolveCombatTurn(playerHp, maxHp, attackInputs, totalDefense, enemies);
  }, [showCombatPreview, livingEnemies.length, playerHp, maxHp, attackInputs, totalDefense, enemies]);

  // Synchronized sequential relay steps: Front segments (1->2->3->...) then affected back-row enemies
  const relayPlan = useMemo(() => {
    const frontSegments: {
      key: string;
      stepIndex: number;
      leftPct: number;
      widthPct: number;
      peak: number;
      hasDivider: boolean;
    }[] = [];
    const backHitStepMap: Record<string, number> = {};
    let isFrontLethal = false;

    if (!preview || livingEnemies.length === 0) {
      return { frontSegments, backHitStepMap, isFrontLethal, totalSteps: 0, totalCycleSec: 0, css: '' };
    }

    const frontEnemy = livingEnemies[0];
    let cursorHp = frontEnemy.hp;
    for (const strike of preview.meldStrikes) {
      const dmg = strike.hits
        .filter((h) => h.enemyId === frontEnemy.id)
        .reduce((sum, h) => sum + h.dmg, 0);
      if (dmg > 0 && cursorHp > 0) {
        const clamped = Math.min(cursorHp, dmg);
        const newCursor = cursorHp - clamped;
        const stepIndex = frontSegments.length;
        frontSegments.push({
          key: `${strike.meldId}_${stepIndex}`,
          stepIndex,
          leftPct: (newCursor / frontEnemy.maxHp) * 100,
          widthPct: (clamped / frontEnemy.maxHp) * 100,
          peak: PEAK_STEPS[Math.min(stepIndex, PEAK_STEPS.length - 1)],
          hasDivider: stepIndex > 0,
        });
        cursorHp = newCursor;
      }
    }
    isFrontLethal = cursorHp <= 0 && frontEnemy.hp > 0;

    let nextStep = frontSegments.length;
    for (let i = 1; i < livingEnemies.length; i++) {
      const e = livingEnemies[i];
      if ((preview.damageDealt[e.id] ?? 0) > 0) {
        backHitStepMap[e.id] = nextStep++;
      }
    }

    const totalSteps = nextStep;
    if (totalSteps === 0) {
      return { frontSegments, backHitStepMap, isFrontLethal, totalSteps: 0, totalCycleSec: 0, css: '' };
    }

    const totalCycleSec = (totalSteps - 1) * STEP_GAP + PULSE_DUR + CYCLE_PAUSE;
    const rules: string[] = [];

    for (const seg of frontSegments) {
      const s = ((seg.stepIndex * STEP_GAP) / totalCycleSec) * 100;
      const m = ((seg.stepIndex * STEP_GAP + PULSE_DUR / 2) / totalCycleSec) * 100;
      const e = ((seg.stepIndex * STEP_GAP + PULSE_DUR) / totalCycleSec) * 100;
      const startStop = s > 0.05 ? `0%, ${s.toFixed(2)}% { opacity: 0; }` : `0% { opacity: 0; }`;
      rules.push(
        `@keyframes seqBlink_${totalSteps}_${seg.stepIndex} { ${startStop} ${m.toFixed(2)}% { opacity: ${seg.peak}; } ${e.toFixed(2)}%, 100% { opacity: 0; } }`
      );
    }

    for (const step of Object.values(backHitStepMap)) {
      const s = ((step * STEP_GAP) / totalCycleSec) * 100;
      const m = ((step * STEP_GAP + PULSE_DUR / 2) / totalCycleSec) * 100;
      const e = ((step * STEP_GAP + PULSE_DUR) / totalCycleSec) * 100;
      const rest = `filter: brightness(0.22) contrast(1.1); opacity: 1;`;
      const peak = `filter: brightness(0.62) contrast(1.05) drop-shadow(0 0 6px rgba(255, 255, 255, 0.7)); opacity: 0.62;`;
      const startStop = s > 0.05 ? `0%, ${s.toFixed(2)}% { ${rest} }` : `0% { ${rest} }`;
      rules.push(
        `@keyframes seqWait_${totalSteps}_${step} { ${startStop} ${m.toFixed(2)}% { ${peak} } ${e.toFixed(2)}%, 100% { ${rest} } }`
      );
    }

    return {
      frontSegments,
      backHitStepMap,
      isFrontLethal,
      totalSteps,
      totalCycleSec,
      css: rules.join('\n'),
    };
  }, [preview, livingEnemies]);

  // Dynamic Hero HP + Shield gauge (A-an)
  const displayShield = showCombatPreview ? totalDefense : 0;
  const effectivePool = playerHp + displayShield;
  const scaleMax = Math.max(1, maxHp, effectivePool);
  const hpWidthPct = (playerHp / scaleMax) * 100;
  const shieldWidthPct = (displayShield / scaleMax) * 100;
  const incomingDmg = preview ? preview.totalIncoming : 0;
  const affectedAmt = Math.min(effectivePool, incomingDmg);
  const blinkLeftPct = ((effectivePool - affectedAmt) / scaleMax) * 100;
  const blinkWidthPct = (affectedAmt / scaleMax) * 100;

  return (
    <section className={`battlefield ${isRunning ? 'battlefield-running' : ''}`}>
      {relayPlan.css && <style>{relayPlan.css}</style>}
      <div className="battlefield-bg" aria-hidden="true">
        <div className="battlefield-bg-art" />
      </div>

      {/* Top Mini HUD */}
      <div className="top-hud">
        <div className="hud-left">
          <span className="hud-turn-pill">T{turn}</span>
        </div>

        <div className="hud-act-wrap" aria-label="Act 1">
          <div className="hud-act-label">ACT 1</div>
          <div className="hud-act-bar">
            {nodes.map((node, idx) => (
              <React.Fragment key={node.index}>
                <div
                  className={[
                    'act-node',
                    node.cleared ? 'act-cleared' : '',
                    idx === currentNodeIndex ? 'act-current' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  title={NODE_ICONS[node.kind]}
                >
                  {NODE_ICONS[node.kind]}
                </div>
                {idx < nodes.length - 1 && <div className="act-link" />}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="hud-right" aria-hidden="true" />
      </div>

      {/* Combat Stage */}
      <div className="combat-stage">
        {/* Hero with left shield badges & right attack badges */}
        <div className="hero-cluster">
          <div className="meld-badge-stack stack-defense">
            {showMeldStacks && !isRunning && !showChest && defenseMelds.length > 0 && (
              <>
                <div className="stack-total stack-total-def">🛡 {totalDefense}</div>
                <div className="stack-items">
                  {defenseMelds.map((m) => (
                    <div
                      key={m.id}
                      className={`float-badge float-badge-sm badge-defense ${
                        m.activated ? 'badge-activated' : ''
                      }`}
                    >
                      {m.activated ? '🔥' : ''}
                      {m.power}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="hero-column">
            <div
              className={`hero-actor ${
                isRunning ? 'anim-hero-run' : heroPose === 'dead' ? 'anim-hero-dead' : `anim-hero-${heroAnim}`
              }`}
            >
              {heroShout && (
                <div key={heroShout + (firingGroupId ?? '')} className="hero-shout">
                  {heroShout}
                </div>
              )}
              {(heroPose === 'victory' || firingGroupId === CLEAR_MELD_ID) && (
                <img
                  className="pixel-emote pixel-emote-hero"
                  src="/assets/ui/emotes/emote_stars.png"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
              )}
              {heroCarryAttack !== null && (
                <div className="hero-carry-attack">⚔ {heroCarryAttack}</div>
              )}
              <HeroSprite heroClass={heroClass} pose={heroPose} />
              {damagePopups
                .filter((p) => p.target === 'hero')
                .map((p) => (
                  <div key={p.id} className={`dmg-popup popup-${p.kind}`}>
                    {p.text}
                  </div>
                ))}
            </div>
            {!isRunning && (
              <div className="hero-hp-wrap">
                <div className="hero-hp-track">
                  <div className="hero-hp-fill" style={{ width: `${hpWidthPct}%` }} />
                  {displayShield > 0 && (
                    <div
                      className="hero-shield-fill"
                      style={{ left: `${hpWidthPct}%`, width: `${shieldWidthPct}%` }}
                    />
                  )}
                  {affectedAmt > 0 && (
                    <div
                      className="bar-blink-overlay"
                      style={
                        {
                          left: `${blinkLeftPct}%`,
                          width: `${blinkWidthPct}%`,
                          '--blink-peak': 0.92,
                        } as React.CSSProperties
                      }
                    />
                  )}
                  <span className="hero-hp-text">
                    {playerHp}/{maxHp}
                    {displayShield > 0 && <span className="hp-shield-tag">+{displayShield}</span>}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="meld-badge-stack stack-attack">
            {showMeldStacks && !isRunning && !showChest && (attackMelds.length > 0 || clearBonusPower > 0) && (
              <>
                <div className="stack-total stack-total-atk">⚔ {totalAttack + clearBonusPower}</div>
                <div className="stack-items">
                  {attackMelds.map((m) => (
                    <div
                      key={m.id}
                      className={`float-badge float-badge-sm badge-attack ${
                        m.activated ? 'badge-activated' : ''
                      } ${firingGroupId === m.id ? 'badge-firing' : ''}`}
                    >
                      {m.activated ? '🔥' : ''}
                      {m.power}
                    </div>
                  ))}
                  {clearBonusPower > 0 && (
                    <div
                      className={`float-badge float-badge-sm badge-clear ${
                        firingGroupId === CLEAR_MELD_ID ? 'badge-firing' : ''
                      }`}
                    >
                      ✦{clearBonusPower}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right slot: either clickable Treasure Chest OR 1:1 Queued Enemy Stack */}
        <div className="enemies-queue">
          {comboState && !showChest && (
            <div
              className={`enemy-combo-wrap combo-tier-${comboTier} ${
                comboState.fading ? 'combo-fading' : ''
              }`}
              aria-live="polite"
            >
              <div key={comboState.pulseKey} className="enemy-combo-inner">
                <span className="enemy-combo-num">{displayComboTotal}</span>
                <span className="enemy-combo-hits">
                  {comboState.hits} {comboState.hits > 1 ? 'HITS' : 'HIT'}
                </span>
              </div>
            </div>
          )}
          {showChest ? (
            <button
              type="button"
              className={`chest-actor ${chestOpen ? 'chest-opened' : 'chest-waiting'}`}
              onClick={onOpenChest}
              aria-label="Open Chest"
            >
              {!chestOpen && (
                <img
                  className="pixel-emote pixel-emote-chest"
                  src="/assets/ui/emotes/emote_exclamation.png"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
              )}
              <ChestSprite open={chestOpen} />
            </button>
          ) : (
            displayedEnemies.map((enemy, idx) => {
              const isFront = idx === 0;
              const isDeadOverkill = enemy.hp <= 0 && enemy.id === overkillEnemyId;
              const eHpPct = Math.max(0, Math.min(100, (enemy.hp / enemy.maxHp) * 100));
              const isHopping = isFront && enemyAnimId === enemy.id;
              const isHit = Boolean(enemyHitIds[enemy.id]);
              const backStep = !isFront ? relayPlan.backHitStepMap[enemy.id] : undefined;
              const willBeHit = backStep !== undefined;
              const isFrontLethal = isFront && relayPlan.isFrontLethal;

              const queueStyle: React.CSSProperties = isFront
                ? { zIndex: 10, transform: 'translate(0px, 0px) scale(1)' }
                : {
                    zIndex: Math.max(1, 10 - idx),
                    transform: `translate(calc(${idx * 42} * var(--u)), calc(${-idx * 24} * var(--u))) scale(${Math.max(0.7, 0.82 - (idx - 1) * 0.06)})`,
                    ...(willBeHit && relayPlan.totalCycleSec > 0
                      ? {
                          animation: `seqWait_${relayPlan.totalSteps}_${backStep} ${relayPlan.totalCycleSec.toFixed(3)}s ease-in-out infinite`,
                        }
                      : {}),
                  };

              return (
                <div
                  key={enemy.id}
                  style={queueStyle}
                  className={[
                    'enemy-actor',
                    'enemy-queued-item',
                    isFront ? 'enemy-front' : 'enemy-waiting',
                    isDeadOverkill ? 'enemy-overkill-lingering' : '',
                    willBeHit ? 'enemy-will-be-hit' : '',
                    isHopping ? 'anim-enemy-attack' : '',
                    isHit ? 'anim-enemy-hit' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {isFront && enemy.hp > 0 && (
                    <div className="enemy-intent">
                      <span>⚔ {enemy.intentAttack}</span>
                      {enemy.rageStacks > 0 && (
                        <>
                          <span className="enemy-rage">+{enemy.rageStacks}</span>
                          <img
                            className="pixel-emote pixel-emote-intent"
                            src="/assets/ui/emotes/emote_anger.png"
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                          />
                        </>
                      )}
                    </div>
                  )}

                  {isFront && isDeadOverkill && overkillTriggered && (
                    <img
                      className="pixel-emote pixel-emote-overkill"
                      src="/assets/ui/emotes/emote_swirl.png"
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                    />
                  )}

                  <EnemySprite kind={enemy.kind} isBoss={isBossFight && enemy.kind === 'orc'} />

                  {isFront && (
                    <div
                      className={`enemy-hp-wrap ${isFrontLethal ? 'enemy-hp-lethal' : ''} ${
                        isDeadOverkill && overkillTriggered ? 'enemy-hp-overkill' : ''
                      }`}
                    >
                      <div className="enemy-hp-track">
                        <div className="enemy-hp-fill" style={{ width: `${eHpPct}%` }} />
                        {relayPlan.frontSegments.map((seg) => (
                          <div
                            key={seg.key}
                            className={`bar-blink-segment ${
                              seg.hasDivider ? 'bar-blink-divided' : ''
                            }`}
                            style={{
                              left: `${seg.leftPct}%`,
                              width: `${seg.widthPct}%`,
                              animation: `seqBlink_${relayPlan.totalSteps}_${seg.stepIndex} ${relayPlan.totalCycleSec.toFixed(3)}s ease-in-out infinite`,
                            }}
                          />
                        ))}
                        <span className="enemy-hp-text">
                          {isDeadOverkill && overkillTriggered
                            ? '☠ OVERKILL'
                            : isDeadOverkill
                            ? `☠ 0/${enemy.maxHp}`
                            : `${isFrontLethal ? '☠ ' : ''}${enemy.hp}/${enemy.maxHp}`}
                        </span>
                      </div>
                    </div>
                  )}

                  {damagePopups
                    .filter((p) => p.target === enemy.id)
                    .map((p) => (
                      <div key={p.id} className={`dmg-popup popup-${p.kind}`}>
                        {p.text}
                      </div>
                    ))}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
