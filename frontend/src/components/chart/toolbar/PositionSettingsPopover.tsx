import { useRef } from 'react';
import type { Drawing, PositionDrawing } from '../../../types/drawing';
import { Popover } from '../../shared/Popover';
import { SpinnerInput } from '../../SpinnerInput';
import { movePositionLevel, type PositionLevelHandle } from '../drawings/positionMath';

interface Props {
  position: PositionDrawing;
  drawingId: string;
  updateDrawing: (id: string, patch: Partial<Drawing>) => void;
  tickSize: number;
  onClose: () => void;
}

const LEVELS: { handle: PositionLevelHandle; key: 'entryPrice' | 'targetPrice' | 'stopPrice'; label: string }[] = [
  { handle: 'target', key: 'targetPrice', label: 'Target' },
  { handle: 'entry', key: 'entryPrice', label: 'Entry' },
  { handle: 'stop', key: 'stopPrice', label: 'Stop' },
];

const decimalsOf = (n: number) => n.toString().split('.')[1]?.length ?? 0;

export function PositionSettingsPopover({ position, drawingId, updateDrawing, tickSize, onClose }: Props) {
  const snapshot = useRef<Partial<PositionDrawing>>({
    entryPrice: position.entryPrice, targetPrice: position.targetPrice, stopPrice: position.stopPrice,
  });
  const update = (patch: Partial<PositionDrawing>) => updateDrawing(drawingId, patch as Partial<Drawing>);

  return (
    <Popover
      title={position.side === 'long' ? 'Long Position' : 'Short Position'}
      onClose={onClose}
      onCancel={() => { update(snapshot.current); onClose(); }}
      width={300}
      persistKey="popover-position"
    >
      <div className="flex flex-col" style={{ padding: '14px 20px 16px', gap: 12 }}>
        {LEVELS.map(({ handle, key, label }) => (
          <div key={key} className="flex items-center justify-between" style={{ gap: 12 }}>
            <span className="text-[13px] text-(--color-text)">{label}</span>
            <SpinnerInput
              value={position[key]}
              onChange={(price) => { if (price > 0) update(movePositionLevel(position, handle, price, tickSize)); }}
              commitOnBlur
              step={tickSize}
              decimals={decimalsOf(tickSize)}
              inputWidth={90}
            />
          </div>
        ))}
      </div>
    </Popover>
  );
}
