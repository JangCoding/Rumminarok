import { Card, Zone } from '../../engine/types';

export type DragSource =
  | { kind: 'hand_card'; card: Card }
  | { kind: 'table_card'; card: Card; fromGroupId: string; fromMini?: boolean }
  | { kind: 'group'; groupId: string; cards: Card[]; fromZone: Zone };

export interface ActiveDrag {
  source: DragSource;
  clientX: number;
  clientY: number;
  startX: number;
  startY: number;
  moved: boolean;
  pointerType: string;
}

export type DropTarget =
  | { kind: 'group'; groupId: string; insertIndex: number }
  | { kind: 'slot'; zone: Zone; slotIndex: number }
  | { kind: 'zone'; zone: Zone }
  | { kind: 'hand' };
