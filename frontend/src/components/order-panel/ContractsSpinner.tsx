import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import { SECTION_LABEL } from '../../constants/styles';
import { SpinnerInput } from '../SpinnerInput';
import { Button } from '../shared/Button';

const QUICK_SIZES = [1, 2, 3, 4, 5];

export function ContractsSpinner() {
  const { orderSize, setOrderSize } = useStore(useShallow((s) => ({
    orderSize: s.orderSize,
    setOrderSize: s.setOrderSize,
  })));

  return (
    <div>
      <div className={`${SECTION_LABEL} mb-1 text-center`}>Contracts</div>
      <SpinnerInput
        value={orderSize}
        onChange={(v) => setOrderSize(Math.max(1, Math.round(v)))}
        min={1}
        step={1}
        height={28}
        fullWidth
      />
      <div className="flex justify-center gap-1.5 mt-2">
        {QUICK_SIZES.map((n) => (
          <Button
            key={n}
            variant={orderSize === n ? 'filled' : 'ghost'}
            className="rounded-full !p-0 shrink-0"
            style={{ width: 28, height: 28 }}
            onClick={() => setOrderSize(n)}
          >
            {n}
          </Button>
        ))}
      </div>
    </div>
  );
}
