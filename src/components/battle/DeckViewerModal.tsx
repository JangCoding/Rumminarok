import React, { useMemo } from 'react';
import { rankLabel, STANDARD_SUITS, SUIT_SYMBOLS } from '../../engine/deck';
import { evaluateMeld, HERO_CLASSES } from '../../engine/rules';
import { Card, CardLocation, HeroClassId, Suit } from '../../engine/types';

interface DeckViewerModalProps {
  locations: Record<string, CardLocation>;
  heroClass: HeroClassId;
  powerBonusPct?: number;
  onClose: () => void;
}

const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

function exCard(suit: Exclude<Suit, 'JOKER'>, rank: number): Card {
  return { id: `${suit}_${rank}`, suit, rank, isJoker: false };
}

interface GuideEntryDef {
  id: string;
  name: string;
  cards: Card[];
  tag?: string;
}

const GUIDE_ENTRIES: GuideEntryDef[] = [
  {
    id: 'rsf',
    name: '로티플',
    cards: [exCard('S', 10), exCard('S', 11), exCard('S', 12), exCard('S', 13), exCard('S', 1)],
    tag: '⚡관통',
  },
  {
    id: 'sf',
    name: '스티플',
    cards: [exCard('H', 4), exCard('H', 5), exCard('H', 6), exCard('H', 7), exCard('H', 8)],
    tag: '+15/장',
  },
  {
    id: 'four',
    name: '포카드',
    cards: [exCard('S', 7), exCard('H', 7), exCard('D', 7), exCard('C', 7)],
  },
  {
    id: 'fh',
    name: '풀하우스',
    cards: [exCard('S', 8), exCard('H', 8), exCard('D', 8), exCard('C', 3), exCard('S', 3)],
  },
  {
    id: 'ss4',
    name: '숏스트(4)',
    cards: [exCard('D', 4), exCard('D', 5), exCard('D', 6), exCard('D', 7)],
    tag: '같은문양',
  },
  {
    id: 'ls',
    name: '롱스트',
    cards: [exCard('S', 3), exCard('H', 4), exCard('D', 5), exCard('C', 6), exCard('S', 7)],
    tag: '+8/장',
  },
  {
    id: 'fl',
    name: '플러시',
    cards: [exCard('C', 2), exCard('C', 5), exCard('C', 7), exCard('C', 9), exCard('C', 13)],
    tag: '+4/장',
  },
  {
    id: 'three',
    name: '쓰리카드',
    cards: [exCard('S', 9), exCard('H', 9), exCard('D', 9)],
  },
  {
    id: 'ss3',
    name: '숏스트(3)',
    cards: [exCard('D', 4), exCard('D', 5), exCard('D', 6)],
    tag: '같은문양',
  },
  {
    id: 'two',
    name: '투카드',
    cards: [exCard('S', 1), exCard('H', 1)],
  },
];

export const DeckViewerModal: React.FC<DeckViewerModalProps> = ({
  locations,
  heroClass,
  powerBonusPct = 0,
  onClose,
}) => {
  const classInfo = HERO_CLASSES[heroClass];

  const sortedGuide = useMemo(() => {
    const runMult = 1 + powerBonusPct / 100;
    return GUIDE_ENTRIES.map((entry) => {
      const ev = evaluateMeld(entry.cards, heroClass);
      return {
        ...entry,
        power: Math.round(ev.power * runMult),
        basePower: ev.basePower,
      };
    }).sort((a, b) => b.power - a.power || b.basePower - a.basePower);
  }, [heroClass, powerBonusPct]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card deck-viewer-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="deck-legend">
            <span className="legend-item">
              <span className="legend-dot loc-deck" /> Deck
            </span>
            <span className="legend-item">
              <span className="legend-dot loc-hand" /> Hand
            </span>
            <span className="legend-item">
              <span className="legend-dot loc-table" /> Table
            </span>
            <span className="legend-item">
              <span className="legend-dot loc-discard" /> Discard
            </span>
          </div>
          <div className="modal-header-right">
            <span className="guide-class-pill">
              {classInfo.name} · {classInfo.summary}
              {powerBonusPct > 0 ? ` · 보상 +${powerBonusPct}%` : ''}
            </span>
            <button type="button" className="modal-close-btn" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        <div className="deck-modal-body">
          <div className="deck-panel-left">
            <div className="deck-panel-title">🂠 남은 카드 현황</div>
            <div className="deck-matrix">
              {STANDARD_SUITS.map((suit) => (
                <div key={suit} className={`deck-matrix-row suit-${suit.toLowerCase()}`}>
                  <div className="deck-row-suit">{SUIT_SYMBOLS[suit]}</div>
                  {RANKS.map((rank) => {
                    const id = `${suit}_${rank}`;
                    const loc = locations[id] ?? 'deck';
                    return (
                      <div key={id} className={`deck-cell loc-${loc}`}>
                        {rankLabel(rank)}
                      </div>
                    );
                  })}
                </div>
              ))}
              <div className="deck-matrix-row joker-row">
                <div className="deck-row-suit">★</div>
                {['JK_1', 'JK_2'].map((id, i) => {
                  const loc = locations[id] ?? 'deck';
                  return (
                    <div key={id} className={`deck-cell deck-cell-joker loc-${loc}`}>
                      JK{i + 1}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="guide-footer-legend">
              <span className="guide-rule-chip">↻ Q-K-A-2 순환</span>
              <span className="guide-rule-chip">★ 조커 만능</span>
              <span className="guide-rule-chip guide-rule-hot">🔥 조작 ×1.5</span>
              <span className="guide-rule-chip guide-rule-clear">✦ 0장 CLEAR +50%</span>
            </div>
          </div>

          <div className="deck-panel-right">
            <div className="deck-panel-title">⚔ 족보 강함 순서 (현재 직업 수치)</div>
            <div className="meld-guide-list">
              {sortedGuide.map((entry, idx) => (
                <div key={entry.id} className="meld-guide-row">
                  <span className="guide-rank">{idx + 1}</span>
                  <span className="guide-name">{entry.name}</span>
                  <div className="guide-cards">
                    {entry.cards.map((card) => (
                      <span
                        key={card.id}
                        className={`guide-mini-card suit-${card.suit.toLowerCase()}`}
                      >
                        <span className="gmc-rank">{rankLabel(card.rank)}</span>
                        <span className="gmc-suit">{SUIT_SYMBOLS[card.suit]}</span>
                      </span>
                    ))}
                  </div>
                  <div className="guide-meta">
                    {entry.tag && <span className="guide-tag">{entry.tag}</span>}
                    <span className="guide-power">{entry.power}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
