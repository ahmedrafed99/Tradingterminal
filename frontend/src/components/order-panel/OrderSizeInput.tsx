import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import { SECTION_LABEL, optionState } from '../../constants/styles';
import { quantityName, roundSize, sizingFor } from '../../utils/sizing';
import { amountForSize, amountProblem, canSizeByAmount, isAmountSized, type SizeUnit } from '../../utils/amountSizing';
import { quickSizesKey } from '../../utils/quickSizes';
import { useCurrencyCode, useCurrencySymbol } from '../../utils/money';
import { SpinnerInput } from '../SpinnerInput';
import { Button } from '../shared/Button';
import { QuickSizes } from './QuickSizes';

const AMOUNT_STEP = 10;

/**
 * Order size: whole contracts, or a decimal size (lots, coins) with the symbol's own minimum
 * and step. Decimal sizes can also be entered as an amount of money, picked inside the box.
 */
export function OrderSizeInput() {
  const { orderSize, setOrderSize, contract, setSizeUnit, orderAmount, setOrderAmount } = useStore(useShallow((s) => ({
    orderSize: s.orderSize,
    setOrderSize: s.setOrderSize,
    contract: s.orderContract,
    setSizeUnit: s.setSizeUnit,
    orderAmount: s.orderAmount,
    setOrderAmount: s.setOrderAmount,
  })));
  const byAmount = useStore(isAmountSized);
  const problem = useStore(amountProblem);
  const worth = useStore((s) => amountForSize(s, s.orderSize));
  const currency = useCurrencyCode();
  const sign = useCurrencySymbol();
  const sizing = sizingFor(contract);
  const switchable = canSizeByAmount(contract);
  const unitName = contract?.quantityUnit === 'lots' ? 'Lots' : contract?.unitName ?? 'Units';
  const units = sizing.decimal && contract?.unitsPerLot ? roundSize(orderSize * contract.unitsPerLot) : null;
  const money = (v: number) => `${sign}${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

  const quantityText = [
    units !== null ? `= ${units.toLocaleString('en-US')} ${contract?.unitName ?? 'units'}` : null,
    worth !== null ? `≈ ${money(worth)}` : null,
  ].filter(Boolean).join(' · ');
  const note = byAmount ? problem ?? `≈ ${orderSize} ${quantityName(contract)}` : switchable ? quantityText : '';

  const choices: { unit: SizeUnit; label: string }[] = [
    { unit: 'quantity', label: unitName },
    { unit: 'currency', label: currency },
  ];
  const value = byAmount ? orderAmount ?? 0 : orderSize;
  const setValue = byAmount ? setOrderAmount : setOrderSize;
  const listKey = quickSizesKey(contract, byAmount);

  return (
    <div>
      <div className={`${SECTION_LABEL} mb-1 text-center`}>{switchable ? 'Size' : sizing.label}</div>
      <div className="flex items-center rounded-lg border border-(--color-border) focus-within:border-(--color-text-dim)" style={{ height: 36 }}>
        <div className="flex-1 min-w-0">
          {byAmount ? (
            <SpinnerInput
              key="amount"
              value={value}
              onChange={setOrderAmount}
              min={0}
              step={AMOUNT_STEP}
              prefix={sign}
              commitOnBlur
              height={34}
              textAlign="left"
              fullWidth
              bare
            />
          ) : (
            <SpinnerInput
              key={sizing.label}
              value={value}
              onChange={(v) => setOrderSize(sizing.decimal ? v : Math.round(v))}
              min={sizing.min}
              max={sizing.max}
              step={sizing.step}
              suffix={quantityName(contract) ?? undefined}
              // Decimal sizes are typed through values like "0." that mustn't be corrected mid-typing
              commitOnBlur={sizing.decimal}
              height={34}
              textAlign={switchable ? 'left' : 'center'}
              fullWidth
              bare
            />
          )}
        </div>
        {switchable && (
          <div className="flex shrink-0 gap-0.5" style={{ paddingRight: 3 }}>
            {choices.map((c) => {
              const active = byAmount === (c.unit === 'currency');
              return (
                <Button
                  key={c.unit}
                  className={`${optionState(active)}${active ? ' cursor-default' : ''}`}
                  style={{ border: 'none', height: 28, padding: '0 8px' }}
                  onClick={active ? undefined : () => setSizeUnit(c.unit)}
                >
                  {c.label}
                </Button>
              );
            })}
          </div>
        )}
      </div>
      <QuickSizes
        key={listKey}
        contract={contract}
        byAmount={byAmount}
        unit={byAmount ? currency : sizing.decimal ? unitName : 'Contracts'}
        value={value}
        onPick={setValue}
      />
      {note && (
        <div className={`text-xs text-center mt-2 ${byAmount && problem ? 'text-(--color-warning)' : 'text-(--color-text-medium)'}`}>
          {note}
        </div>
      )}
    </div>
  );
}
