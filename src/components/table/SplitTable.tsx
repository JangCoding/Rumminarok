import React from 'react';
import { Card, MeldEval, TableGroup, Zone } from '../../engine/types';
import { CardView } from './CardView';
import { ActiveDrag, DropTarget } from './dndTypes';

interface SplitTableProps {
  tablePhase: 'assemble' | 'deploy' | 'animating';
  groups: TableGroup[];
  evals: Record<string, MeldEval>;
  committedIds: Set<string>;
  totalDefense: number;
  totalAttack: number;
  selectedGroupId: string | null;
  pinnedGroupId: string | null;
  firingGroupId?: string | null;
  activeDrag: ActiveDrag | null;
  hoverTarget: DropTarget | null;
  hasInvalid: boolean;
  onStartCardDrag: (
    e: React.PointerEvent<HTMLDivElement>,
    card: Card,
    fromGroupId: string,
    fromMini?: boolean
  ) => void;
  onStartGroupDrag: (e: React.PointerEvent<HTMLDivElement>, group: TableGroup) => void;
  onToggleZone: (groupId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onPinGroup: (groupId: string | null) => void;
  onReturnGroupToHand: (groupId: string) => void;
}

export const SplitTable: React.FC<SplitTableProps> = ({
  tablePhase,
  groups,
  evals,
  committedIds,
  totalDefense,
  totalAttack,
  selectedGroupId,
  pinnedGroupId,
  firingGroupId = null,
  activeDrag,
  hoverTarget,
  hasInvalid,
  onStartCardDrag,
  onStartGroupDrag,
  onToggleZone,
  onSelectGroup,
  onPinGroup,
  onReturnGroupToHand,
}) => {
  const [hoveredGroupId, setHoveredGroupId] = React.useState<string | null>(null);
  const isAssemble = tablePhase === 'assemble';
  const isDeploy = tablePhase === 'deploy';

  const defenseGroups = groups
    .filter((g) => g.zone === 'defense')
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex);
  const attackGroups = groups
    .filter((g) => g.zone === 'attack')
    .slice()
    .sort((a, b) => a.slotIndex - b.slotIndex);

  const isDraggingCard = Boolean(activeDrag?.moved && activeDrag.source.kind !== 'group');
  const isDraggingGroup = Boolean(activeDrag?.moved && activeDrag.source.kind === 'group');
  const isAttackReorderPreview = Boolean(
    isDeploy &&
      activeDrag?.moved &&
      activeDrag.source.kind === 'group' &&
      hoverTarget?.kind === 'slot' &&
      hoverTarget.zone === 'attack'
  );

  const renderGroup = (
    group: TableGroup,
    options: {
      unified?: boolean;
      isMini?: boolean;
      isPopout?: boolean;
      shiftDir?: 'left' | 'right' | null;
      slotKeySuffix?: string;
      displaySlotIndex?: number;
    } = {}
  ) => {
    const {
      unified = false,
      isMini = false,
      isPopout = false,
      shiftDir = null,
      slotKeySuffix = '',
      displaySlotIndex = group.slotIndex,
    } = options;
    const ev = evals[group.id];
    const isValid = Boolean(ev?.valid);
    const isActivated = Boolean(isValid && ev?.activated);
    const isSelected = selectedGroupId === group.id;
    const isDropHere =
      isAssemble && hoverTarget?.kind === 'group' && hoverTarget.groupId === group.id;
    const isThisGroupDragged =
      activeDrag?.moved &&
      activeDrag.source.kind === 'group' &&
      activeDrag.source.groupId === group.id;
    const hasReturnableCard = group.cards.some((c) => !committedIds.has(c.id));
    const themeKey = unified ? 'unified' : group.zone;

    const capsuleClasses = [
      'meld-capsule',
      isValid ? `meld-valid meld-${themeKey}` : 'meld-invalid',
      isActivated ? 'meld-activated' : '',
      isMini ? 'meld-mini' : '',
      isPopout ? 'meld-popout' : '',
      isSelected ? 'meld-selected' : '',
      firingGroupId === group.id ? 'meld-firing' : '',
      isDropHere ? 'meld-drop-hover' : '',
      isThisGroupDragged ? 'meld-dragging' : '',
      shiftDir === 'right' ? 'meld-shift-right' : '',
      shiftDir === 'left' ? 'meld-shift-left' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div
        key={`${group.id}${slotKeySuffix}`}
        className={capsuleClasses}
        data-drop-group={group.id}
        onPointerDown={
          isAssemble
            ? isMini
              ? (e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  if (group.cards.length === 1) {
                    onStartCardDrag(e, group.cards[0], group.id, true);
                  } else {
                    onStartGroupDrag(e, group);
                  }
                }
              : (e) => {
                  if ((e.target as HTMLElement).closest('button, .card-view')) return;
                  onStartGroupDrag(e, group);
                }
            : isDeploy
            ? (e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                onStartGroupDrag(e, group);
              }
            : undefined
        }
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup(group.id);
          if (isMini && !activeDrag?.moved) {
            onPinGroup(group.id);
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (isAssemble && !isValid && hasReturnableCard) {
            onReturnGroupToHand(group.id);
          }
        }}
      >
        {!isMini && (
          <>
            {!unified && group.zone === 'attack' && (
              <span className="slot-gem-order popout-gem-order" aria-hidden="true">
                {displaySlotIndex + 1}
              </span>
            )}
            {isValid ? (
              <span
                className={`slot-gem-value popout-gem-value slot-gem-${themeKey} ${
                  isActivated ? 'slot-gem-activated' : ''
                }`}
                aria-hidden="true"
              >
                {isActivated && (
                  <span className="gem-ignite" aria-hidden="true">
                    🔥
                  </span>
                )}
                {!unified && (
                  <span className="gem-icon">{group.zone === 'defense' ? '🛡' : '⚔'}</span>
                )}
                {ev.power}
              </span>
            ) : (
              <span className="slot-gem-invalid popout-gem-invalid" aria-hidden="true">
                !
              </span>
            )}
            <div
              className="meld-drag-grip"
              onPointerDown={
                tablePhase === 'animating'
                  ? undefined
                  : (e) => {
                      e.stopPropagation();
                      onStartGroupDrag(e, group);
                    }
              }
              aria-hidden="true"
            />
          </>
        )}
        <div
          className={`meld-cards ${isMini ? 'meld-mini-fan' : ''} ${
            !isMini && isDropHere && activeDrag?.source.kind !== 'group'
              ? 'meld-cards-drag-target'
              : ''
          }`}
          data-dense={
            group.cards.length >= 8
              ? 'xl'
              : group.cards.length >= 6
              ? 'lg'
              : group.cards.length === 5
              ? '5'
              : 'md'
          }
          style={{ '--card-count': group.cards.length } as React.CSSProperties}
        >
          {group.cards.map((card, idx) => {
            const isCardDragged =
              isAssemble &&
              activeDrag?.moved &&
              activeDrag.source.kind === 'table_card' &&
              activeDrag.source.card.id === card.id;
            const showGapBefore =
              isAssemble &&
              !isMini &&
              isDropHere &&
              hoverTarget?.kind === 'group' &&
              hoverTarget.insertIndex === idx &&
              activeDrag?.source.kind !== 'group';

            return (
              <div
                key={card.id}
                className={`meld-card-slot ${showGapBefore ? 'gap-open-left' : ''}`}
                style={{ '--card-idx': idx } as React.CSSProperties}
                data-drop-group={isAssemble ? group.id : undefined}
                data-drop-card-index={isAssemble ? idx : undefined}
              >
                <CardView
                  card={card}
                  compact={!isMini}
                  mini={isMini}
                  committed={committedIds.has(card.id)}
                  jokerSubRank={ev?.valid ? ev.jokerSubs[card.id] : undefined}
                  dragging={Boolean(isCardDragged)}
                  onPointerDown={
                    isMini || !isAssemble ? undefined : (e) => onStartCardDrag(e, card, group.id)
                  }
                />
              </div>
            );
          })}
          {isAssemble &&
            !isMini &&
            isDropHere &&
            hoverTarget?.kind === 'group' &&
            hoverTarget.insertIndex >= group.cards.length &&
            activeDrag?.source.kind !== 'group' && <div className="gap-open-end" />}
        </div>
        {!isMini && isValid && (
          <div className={`popout-name-ribbon slot-ribbon-${themeKey}`} aria-hidden="true">
            {ev.label}
          </div>
        )}
        {!isMini && ((isDeploy && isValid) || (isAssemble && !isValid && hasReturnableCard)) && (
          <div className="meld-footer">
            {isDeploy && isValid ? (
              <button
                type="button"
                className={`meld-zone-btn meld-zone-btn-to-${
                  group.zone === 'attack' ? 'defense' : 'attack'
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  setHoveredGroupId(null);
                  onPinGroup(null);
                  onToggleZone(group.id);
                }}
                aria-label="존 전환"
              >
                {group.zone === 'attack' ? '◀ 🛡' : '⚔ ▶'}
              </button>
            ) : (
              <button
                type="button"
                className="meld-zone-btn meld-zone-btn-recall"
                onClick={(e) => {
                  e.stopPropagation();
                  setHoveredGroupId(null);
                  onPinGroup(null);
                  onReturnGroupToHand(group.id);
                }}
                aria-label="회수"
              >
                ↩
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  if (isAssemble) {
    const orderedGroups = groups.slice().sort((a, b) => a.id.localeCompare(b.id));
    const totalPower = orderedGroups.reduce(
      (sum, g) => (evals[g.id]?.valid ? sum + evals[g.id].power : sum),
      0
    );
    const displayCount = Math.max(4, orderedGroups.length + 1);
    const isZoneDrop =
      hoverTarget?.kind === 'zone' && isDraggingCard;
    const isSlotHoverAt = (idx: number) =>
      hoverTarget?.kind === 'slot' && hoverTarget.slotIndex === idx && isDraggingCard;

    return (
      <section className={`table-section ${hasInvalid ? 'table-has-invalid' : ''}`}>
        <div className="unified-table-wrap">
          <div
            className={`table-zone table-zone-unified ${isDraggingCard ? 'zone-drag-ready' : ''} ${
              isZoneDrop ? 'zone-drop-hover' : ''
            }`}
            data-drop-zone="attack"
          >
            <div className="zone-slot-badge zone-badge-unified">🃏 {orderedGroups.length}</div>
            <div className="zone-bg-clip" aria-hidden="true">
              <div className="zone-watermark">
                <span className="zone-wm-icon">🃏</span>
                <span className="zone-wm-total">{totalPower}</span>
              </div>
            </div>
            <div
              className={`zone-slots-grid unified-slots-grid ${
                displayCount > 8 ? 'slots-two-rows' : ''
              } ${displayCount > 16 ? 'slots-compact' : ''}`}
              data-drop-zone="attack"
            >
              {Array.from({ length: displayCount }).map((_, idx) => {
                const group = orderedGroups[idx];
                const ev = group ? evals[group.id] : undefined;
                const isValid = Boolean(ev?.valid);
                const isActivated = Boolean(isValid && ev?.activated);
                const isHoverExpanded =
                  Boolean(group) && !activeDrag?.moved && hoveredGroupId === group!.id;
                const isPinnedExpanded =
                  Boolean(group) && !activeDrag?.moved && pinnedGroupId === group!.id;
                const isCardDragExpanded =
                  Boolean(group) &&
                  isDraggingCard &&
                  hoverTarget?.kind === 'group' &&
                  hoverTarget.groupId === group!.id;
                const isMini = Boolean(
                  group && !isHoverExpanded && !isPinnedExpanded && !isCardDragExpanded
                );
                const isPopout = Boolean(group && !isMini);
                const isFrontier = !group && idx === orderedGroups.length;
                const slotClasses = [
                  'table-slot-box',
                  group ? 'slot-occupied' : 'slot-empty',
                  isActivated ? 'slot-activated' : '',
                  isPopout ? 'slot-has-popout' : '',
                  isFrontier ? 'slot-frontier' : '',
                  isDraggingCard && !group ? 'slot-drag-ready' : '',
                  isSlotHoverAt(idx) ? 'slot-drop-hover' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <div
                    key={group ? `uni_${group.id}` : `uni_empty_${idx}`}
                    className={slotClasses}
                    data-drop-zone="attack"
                    onPointerEnter={
                      group
                        ? (e) => {
                            if (e.pointerType === 'mouse' && !activeDrag?.moved) {
                              setHoveredGroupId(group.id);
                            }
                          }
                        : undefined
                    }
                    onPointerLeave={
                      group
                        ? (e) => {
                            if (e.pointerType === 'mouse') {
                              setHoveredGroupId((cur) => (cur === group.id ? null : cur));
                            }
                          }
                        : undefined
                    }
                  >
                    {isMini && group && (
                      isValid && ev ? (
                        <span
                          className={`slot-gem-value slot-gem-unified ${
                            isActivated ? 'slot-gem-activated' : ''
                          }`}
                          aria-hidden="true"
                        >
                          {isActivated && (
                            <span className="gem-ignite" aria-hidden="true">
                              🔥
                            </span>
                          )}
                          {ev.power}
                        </span>
                      ) : (
                        <span className="slot-gem-invalid" aria-hidden="true">
                          !
                        </span>
                      )
                    )}
                    {group ? (
                      renderGroup(group, { unified: true, isMini, isPopout })
                    ) : (
                      <span className="slot-empty-icon" aria-hidden="true">
                        +
                      </span>
                    )}
                    {isMini && group && isValid && ev && (
                      <span className="slot-name-ribbon slot-ribbon-unified" aria-hidden="true">
                        {ev.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    );
  }

  const renderZone = (zone: Zone, list: TableGroup[], icon: string, total: number) => {
    const isZoneDrop = hoverTarget?.kind === 'zone' && hoverTarget.zone === zone;
    const isDragReady = isDeploy && isDraggingGroup;
    const isNumbered = zone === 'attack';

    const draggedId =
      isNumbered && isAttackReorderPreview && activeDrag?.source.kind === 'group'
        ? activeDrag.source.groupId
        : '';
    const others =
      isNumbered && isAttackReorderPreview ? list.filter((g) => g.id !== draggedId) : list;
    const displayCount = Math.max(3, others.length + 1);

    return (
      <div
        className={`table-zone table-zone-${zone} ${isDragReady ? 'zone-drag-ready' : ''} ${
          isZoneDrop ? 'zone-drop-hover' : ''
        }`}
        data-drop-zone={zone}
      >
        <div className="zone-slot-badge">
          {icon} {list.length}
        </div>
        <div className="zone-bg-clip" aria-hidden="true">
          <div className="zone-watermark">
            <span className="zone-wm-icon">{icon}</span>
            <span className="zone-wm-total">{total}</span>
          </div>
        </div>
        <div
          className={`zone-slots-grid ${displayCount > 4 ? 'slots-two-rows' : ''} ${
            displayCount > 8 ? 'slots-compact' : ''
          }`}
          data-drop-zone={zone}
        >
          {isNumbered && isAttackReorderPreview
            ? (() => {
                const previewIdx = Math.max(
                  0,
                  Math.min(
                    others.length,
                    hoverTarget?.kind === 'slot' ? hoverTarget.slotIndex : others.length
                  )
                );
                const slotItems: (TableGroup | 'placeholder' | null)[] = others.slice();
                slotItems.splice(previewIdx, 0, 'placeholder');
                while (slotItems.length < displayCount) slotItems.push(null);

                return slotItems.map((item, slotIndex) => {
                  if (item === 'placeholder') {
                    return (
                      <div
                        key={`slot_${zone}_${slotIndex}`}
                        className="table-slot-box slot-numbered slot-reorder-target"
                        data-drop-slot-zone={zone}
                        data-drop-slot-index={slotIndex}
                      >
                        <span className="slot-gem-order" aria-hidden="true">
                          {slotIndex + 1}
                        </span>
                        <div className="slot-reorder-placeholder" aria-hidden="true">
                          ↓
                        </div>
                      </div>
                    );
                  }

                  if (item === null) {
                    return (
                      <div
                        key={`slot_${zone}_${slotIndex}`}
                        className="table-slot-box slot-empty slot-numbered slot-locked"
                        data-drop-slot-zone={zone}
                        data-drop-slot-index={slotIndex}
                      >
                        <span className="slot-gem-order" aria-hidden="true">
                          {slotIndex + 1}
                        </span>
                        <span className="slot-empty-icon" aria-hidden="true">
                          +
                        </span>
                      </div>
                    );
                  }

                  const ev = evals[item.id];
                  const isValid = Boolean(ev?.valid);
                  const isActivated = Boolean(isValid && ev?.activated);
                  const shiftDir =
                    slotIndex > item.slotIndex
                      ? 'right'
                      : slotIndex < item.slotIndex
                      ? 'left'
                      : null;

                  return (
                    <div
                      key={`slot_${zone}_${slotIndex}`}
                      className={`table-slot-box slot-occupied slot-numbered ${
                        isActivated ? 'slot-activated' : ''
                      }`}
                      data-drop-slot-zone={zone}
                      data-drop-slot-index={slotIndex}
                    >
                      <span className="slot-gem-order" aria-hidden="true">
                        {slotIndex + 1}
                      </span>
                      {isValid ? (
                        <span
                          className={`slot-gem-value slot-gem-${zone} ${
                            isActivated ? 'slot-gem-activated' : ''
                          }`}
                          aria-hidden="true"
                        >
                          {isActivated && (
                            <span className="gem-ignite" aria-hidden="true">
                              🔥
                            </span>
                          )}
                          <span className="gem-icon">⚔</span>
                          {ev.power}
                        </span>
                      ) : (
                        <span className="slot-gem-invalid" aria-hidden="true">
                          !
                        </span>
                      )}
                      {renderGroup(item, {
                        isMini: true,
                        shiftDir,
                        slotKeySuffix: shiftDir ? `_s${slotIndex}` : '',
                      })}
                      {isValid && (
                        <span className={`slot-name-ribbon slot-ribbon-${zone}`} aria-hidden="true">
                          {ev.label}
                        </span>
                      )}
                    </div>
                  );
                });
              })()
            : Array.from({ length: displayCount }).map((_, slotIndex) => {
                const group = list[slotIndex];
                const ev = group ? evals[group.id] : undefined;
                const isValid = Boolean(ev?.valid);
                const isHoverExpanded =
                  Boolean(group) && !activeDrag?.moved && hoveredGroupId === group!.id;
                const isPinnedExpanded =
                  Boolean(group) && !activeDrag?.moved && pinnedGroupId === group!.id;
                const isFiring = Boolean(group && firingGroupId === group.id);
                const isMini = Boolean(
                  group && !isHoverExpanded && !isPinnedExpanded && !isFiring
                );
                const isPopout = Boolean(group && !isMini);

                const isFrontier = isNumbered && !group && slotIndex === list.length;
                const isLocked = isNumbered && !group && slotIndex > list.length;
                const isSlotHover =
                  hoverTarget?.kind === 'slot' &&
                  hoverTarget.zone === zone &&
                  hoverTarget.slotIndex === slotIndex;
                const isDraggedSelf =
                  isDraggingGroup &&
                  activeDrag?.source.kind === 'group' &&
                  Boolean(group && activeDrag.source.groupId === group.id);
                const isSlotReady =
                  isDeploy &&
                  isDraggingGroup &&
                  (isNumbered ? Boolean(group ? !isDraggedSelf : isFrontier) : !isDraggedSelf);
                const slotClasses = [
                  'table-slot-box',
                  group ? 'slot-occupied' : 'slot-empty',
                  Boolean(group && isValid && ev?.activated) ? 'slot-activated' : '',
                  isNumbered ? 'slot-numbered' : '',
                  isPopout ? 'slot-has-popout' : '',
                  isFrontier ? 'slot-frontier' : '',
                  isLocked ? 'slot-locked' : '',
                  isSlotReady ? 'slot-drag-ready' : '',
                  isSlotHover ? 'slot-drop-hover' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <div
                    key={`slot_${zone}_${slotIndex}`}
                    className={slotClasses}
                    data-drop-slot-zone={zone}
                    data-drop-slot-index={slotIndex}
                    onPointerEnter={
                      group
                        ? (e) => {
                            if (e.pointerType === 'mouse' && !activeDrag?.moved) {
                              setHoveredGroupId(group.id);
                            }
                          }
                        : undefined
                    }
                    onPointerLeave={
                      group
                        ? (e) => {
                            if (e.pointerType === 'mouse') {
                              setHoveredGroupId((cur) => (cur === group.id ? null : cur));
                            }
                          }
                        : undefined
                    }
                  >
                    {isNumbered && !isPopout && (
                      <span className="slot-gem-order" aria-hidden="true">
                        {slotIndex + 1}
                      </span>
                    )}
                    {isMini && group && (
                      isValid && ev ? (
                        <span
                          className={`slot-gem-value slot-gem-${zone} ${
                            ev.activated ? 'slot-gem-activated' : ''
                          }`}
                          aria-hidden="true"
                        >
                          {ev.activated && (
                            <span className="gem-ignite" aria-hidden="true">
                              🔥
                            </span>
                          )}
                          <span className="gem-icon">{zone === 'defense' ? '🛡' : '⚔'}</span>
                          {ev.power}
                        </span>
                      ) : (
                        <span className="slot-gem-invalid" aria-hidden="true">
                          !
                        </span>
                      )
                    )}
                    {group ? (
                      renderGroup(group, { isMini, isPopout, displaySlotIndex: slotIndex })
                    ) : (
                      <span className="slot-empty-icon" aria-hidden="true">
                        {zone === 'defense' ? '🛡' : '+'}
                      </span>
                    )}
                    {isMini && group && isValid && ev && (
                      <span className={`slot-name-ribbon slot-ribbon-${zone}`} aria-hidden="true">
                        {ev.label}
                      </span>
                    )}
                  </div>
                );
              })}
        </div>
      </div>
    );
  };

  return (
    <section className={`table-section ${hasInvalid ? 'table-has-invalid' : ''}`}>
      <div className="split-table split-table-active">
        {renderZone('defense', defenseGroups, '🛡', totalDefense)}
        <div className="split-center-spacer" aria-hidden="true" />
        {renderZone('attack', attackGroups, '⚔', totalAttack)}
      </div>
    </section>
  );
};
