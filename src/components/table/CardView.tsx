import React from 'react';
import { rankLabel, SUIT_SYMBOLS } from '../../engine/deck';
import { Card, RevealState } from '../../engine/types';

interface CardViewProps {
  card: Card;
  reveal?: RevealState;
  compact?: boolean;
  mini?: boolean;
  selected?: boolean;
  dragging?: boolean;
  committed?: boolean;
  jokerSubRank?: number;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDoubleClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  title?: string;
}

const SUIT_CLASS: Record<Card['suit'], string> = {
  S: 'suit-s',
  H: 'suit-h',
  D: 'suit-d',
  C: 'suit-c',
  JOKER: 'suit-joker',
};

function getCardSpriteUrl(card: Card): string {
  if (card.isJoker) {
    return card.id === 'JK_2' ? '/assets/cards/JK_2.png' : '/assets/cards/JK_1.png';
  }
  return `/assets/cards/${card.suit}_${card.rank}.png`;
}

export const CardView: React.FC<CardViewProps> = ({
  card,
  reveal = 'both',
  compact = false,
  mini = false,
  selected = false,
  dragging = false,
  committed = false,
  jokerSubRank,
  onPointerDown,
  onDoubleClick,
  title,
}) => {
  const classes = [
    'card-view',
    'card-pixel-shell',
    compact ? 'card-compact' : '',
    mini ? 'card-mini' : '',
    selected ? 'card-selected' : '',
    dragging ? 'card-dragging' : '',
    committed ? 'card-committed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (reveal === 'hidden') {
    return (
      <div className={`${classes} card-hidden`} title={title}>
        <img
          className="card-pixel-img"
          src="/assets/cards/back.png"
          alt="Hidden card"
          draggable={false}
        />
      </div>
    );
  }

  if (reveal === 'suit_only') {
    const symbol = SUIT_SYMBOLS[card.suit];
    return (
      <div
        className={`${classes} ${SUIT_CLASS[card.suit]} card-partial-reveal`}
        title={title}
      >
        <img
          className="card-pixel-img"
          src={`/assets/cards/supply_suit_${card.suit}.png`}
          alt={`?${symbol}`}
          draggable={false}
        />
      </div>
    );
  }

  if (reveal === 'rank_only') {
    const label = rankLabel(card.rank);
    return (
      <div
        className={`${classes} card-reveal-rank card-partial-reveal`}
        title={title}
      >
        <img
          className="card-pixel-img"
          src={`/assets/cards/supply_rank_${card.rank}.png`}
          alt={`${label}?`}
          draggable={false}
        />
      </div>
    );
  }

  if (card.isJoker) {
    const subLabel = jokerSubRank !== undefined ? rankLabel(jokerSubRank) : null;
    return (
      <div
        className={`${classes} suit-joker`}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        title={title ?? (subLabel ? `Joker (${subLabel})` : 'Joker')}
      >
        <img
          className="card-pixel-img"
          src={getCardSpriteUrl(card)}
          alt={subLabel ? `Joker (${subLabel})` : 'Joker'}
          draggable={false}
        />
        {committed && <span className="card-pin-dot" aria-hidden="true" />}
        {subLabel && <span className="card-joker-sub">{subLabel}</span>}
      </div>
    );
  }

  const label = rankLabel(card.rank);
  const symbol = SUIT_SYMBOLS[card.suit];

  return (
    <div
      className={`${classes} ${SUIT_CLASS[card.suit]}`}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      title={title}
    >
      <img
        className="card-pixel-img"
        src={getCardSpriteUrl(card)}
        alt={`${label}${symbol}`}
        draggable={false}
      />
      {committed && <span className="card-pin-dot" aria-hidden="true" />}
    </div>
  );
};
