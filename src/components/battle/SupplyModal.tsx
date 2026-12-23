import React from 'react';
import { SupplyPack } from '../../engine/types';
import { CardView } from '../table/CardView';

interface SupplyModalProps {
  packs: SupplyPack[];
  onPick: (pack: SupplyPack) => void;
}

export const SupplyModal: React.FC<SupplyModalProps> = ({ packs, onPick }) => {
  return (
    <div className="modal-backdrop">
      <div className="supply-overlay">
        <div className="supply-packs">
          {packs.map((pack) => (
            <button
              key={pack.id}
              type="button"
              className={`supply-pack-card pack-${pack.kind}`}
              onClick={() => onPick(pack)}
            >
              <div className="pack-count-badge">×{pack.cards.length}</div>
              <div className="pack-cards-row">
                {pack.cards.map((preview, idx) => (
                  <CardView
                    key={`${pack.id}_${preview.card.id}_${idx}`}
                    card={preview.card}
                    reveal={preview.reveal}
                    compact
                  />
                ))}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
