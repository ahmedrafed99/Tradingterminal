import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import { SECTION_LABEL } from '../../constants/styles';
import { roundSize, sizingFor } from '../../utils/sizing';
import { SpinnerInput } from '../SpinnerInput';
import { Button } from '../shared/Button';

/** Order size: whole contracts, or lots with the symbol's own minimum and step. */
export function ContractsSpinner() {
  const { orderSize, setOrderSize, contract } = useStore(useShallow((s) => ({
    orderSize: s.orderSize,
    setOrderSize: s.setOrderSize,
    contract: s.orderContract,
  })));
  const sizing = sizingFor(contract);
  const units = sizing.lots && contract?.unitsPerLot ? roundSize(orderSize * contract.unitsPerLot) : null;

  return (
    <div>
      <div className={`${SECTION_LABEL} mb-1 text-center`}>{sizing.label}</div>
      <SpinnerInput
        key={sizing.label}
        value={orderSize}
        onChange={(v) => setOrderSize(sizing.lots ? v : Math.round(v))}
        min={sizing.min}
        max={sizing.max}
        step={sizing.step}
        // Lots are typed through values like "0." that mustn't be corrected mid-typing
        commitOnBlur={sizing.lots}
        height={28}
        fullWidth
      />
      <div className="flex gap-1.5 mt-2">
        {sizing.quickSizes.map((n) => (
          <Button
            key={n}
            variant={orderSize === n ? 'filled' : 'ghost'}
            className="rounded-full !p-0 flex-1"
            style={{ height: 28 }}
            onClick={() => setOrderSize(n)}
          >
            {n}
          </Button>
        ))}
      </div>
      {units !== null && (
        <div className="text-xs text-(--color-text-medium) text-center mt-2">
          = {units.toLocaleString('en-US')} {contract?.unitName ?? 'units'}
        </div>
      )}
    </div>
  );
}
