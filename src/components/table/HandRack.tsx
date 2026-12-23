import React from 'react';
import { Card } from '../../engine/types';
import { CardView } from './CardView';
import { ActiveDrag, DropTarget } from './dndTypes';

interface HandRackProps {
  hand: Card[];
  sortMode: 'rank' | 'suit';
  deckCount: number;
  discardCount: number;
  isLocked: boolean;
  isHandClear: boolean;
  clearBonusPower: number;
  handClearFlash: boolean;
  activeDrag: ActiveDrag | null;
  hoverTarget: DropTarget | null;
  onStartHandDrag: (e: React.PointerEvent<HTMLDivElement>, card: Card) => void;
  onSortRank: () => void;
  onSortSuit: () => void;
  onOpenDeckViewer: () => void;
}

export const HandRack: React.FC<HandRackProps> = ({
  hand,
  sortMode,
  deckCount,
  discardCount,
  isLocked,
  isHandClear,
  clearBonusPower,
  handClearFlash,
  activeDrag,
  hoverTarget,
  onStartHandDrag,
  onSortRank,
  onSortSuit,
  onOpenDeckViewer,
}) => {
  const isHandDrop = hoverTarget?.kind === 'hand' && !isLocked;
  const isCrowded = hand.length > 11;
  const showEmptyClear = hand.length === 0 && (isHandClear || handClearFlash);

  return (
    <section className={`hand-strip ${isLocked ? 'hand-strip-locked' : ''}`}>
      <div className="sort-controls">
        <button
          type="button"
          className={`sort-btn ${sortMode === 'rank' ? 'sort-btn-active' : ''}`}
          onClick={onSortRank}
          title="숫자순 정렬"
        >
          ⇅ 123
        </button>
        <button
          type="button"
          className={`sort-btn ${sortMode === 'suit' ? 'sort-btn-active' : ''}`}
          onClick={onSortSuit}
          title="문양순 정렬"
        >
          ⇅ ♠♥
        </button>
      </div>

      <div
        className={[
          'hand-rack',
          isHandDrop ? 'hand-drop-hover' : '',
          isCrowded ? 'hand-crowded' : '',
          isHandClear ? 'hand-rack-clear-ready' : '',
          handClearFlash ? 'hand-rack-clear-flash' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-drop-hand={isLocked ? undefined : 'true'}
        onClick={(e) => e.stopPropagation()}
      >
        {showEmptyClear ? (
          <div className="hand-clear-banner" aria-live="polite">
            <span className="hand-clear-title">✦ HAND CLEAR!</span>
            {clearBonusPower > 0 && <span className="hand-clear-bonus">⚔ +{clearBonusPower}</span>}
          </div>
        ) : (
          hand.map((card) => {
            const dragging =
              activeDrag?.moved &&
              activeDrag.source.kind === 'hand_card' &&
              activeDrag.source.card.id === card.id;
            return (
              <div
                key={card.id}
                className="hand-card-wrap"
                onClick={(e) => e.stopPropagation()}
              >
                <CardView
                  card={card}
                  dragging={Boolean(dragging)}
                  onPointerDown={isLocked ? undefined : (e) => onStartHandDrag(e, card)}
                />
              </div>
            );
          })
        )}
      </div>

      <button
        type="button"
        className="hand-deck-btn"
        onClick={onOpenDeckViewer}
        title="남은 덱 / 버린 카드 보기"
      >
        <span className="hand-deck-main">
          <span className="hand-deck-icon">🂠</span>
          <span className="hand-deck-count">{deckCount}</span>
        </span>
        <span className="hand-discard-num">🗑 {discardCount}</span>
      </button>
    </section>
  );
};
