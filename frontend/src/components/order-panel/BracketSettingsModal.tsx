import { useState, useEffect } from 'react';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { CustomSelect } from '../shared/CustomSelect';
import { SpinnerInput } from '../SpinnerInput';
import { getTicksPerPoint, minPoints } from '../../utils/instrument';
import { isDecimalSized, quantityName, roundSize } from '../../utils/sizing';
import { maxTargets, targetShares } from '../../utils/targets';
import { useCurrencySymbol } from '../../utils/money';
import type {
  BracketConfig,
  StopLossConfig,
  StopLossType,
  TakeProfitLevel,
  BracketCondition,
  ConditionAction,
} from '../../types/bracket';
import { DEFAULT_BRACKET_CONFIG, MAX_TP_LEVELS } from '../../types/bracket';
import { optionState } from '../../constants/styles';
import { TrashIcon } from '../icons/TrashIcon';
import { AddRowButton } from '../shared/AddRowButton';

// ---------------------------------------------------------------------------
// Unit mode
// ---------------------------------------------------------------------------

type UnitMode = 'money' | 'pts' | 'ticks' | 'pct';

/** `perPoint` is what one point is worth in money for the size the distance applies to. */
function toDisplay(points: number, mode: UnitMode, tpp: number, ref: number, perPoint: number): number {
  if (mode === 'money') return +(points * perPoint).toFixed(2);
  if (mode === 'ticks') return Math.round(points * tpp);
  if (mode === 'pct') return ref > 0 ? +((points / ref) * 100).toFixed(3) : 0;
  return points;
}

function fromDisplay(val: number, mode: UnitMode, tpp: number, ref: number, perPoint: number): number {
  if (mode === 'money') {
    if (val <= 0 || perPoint <= 0) return 0;
    // A distance is a whole number of ticks, at least one
    return Math.max(1, Math.round((val / perPoint) * tpp)) / tpp;
  }
  if (mode === 'ticks') return val / tpp;
  if (mode === 'pct') return (val / 100) * ref;
  return val;
}

/** Unit written after the value; money has its sign in front instead. */
function unitLabel(mode: UnitMode): string | undefined {
  if (mode === 'money') return undefined;
  if (mode === 'ticks') return 'ticks';
  if (mode === 'pct') return '%';
  return 'pts';
}

function unitStep(mode: UnitMode): number {
  if (mode === 'pct') return 0.001;
  return 1;
}

// ---------------------------------------------------------------------------
// Unit toggle component
// ---------------------------------------------------------------------------

function UnitToggle({ value, onChange, canUseMoney, canUsePct }: {
  value: UnitMode;
  onChange: (m: UnitMode) => void;
  canUseMoney: boolean;
  canUsePct: boolean;
}) {
  const sign = useCurrencySymbol();
  const tabs: { id: UnitMode; label: string; unavailable?: string }[] = [
    { id: 'money', label: sign, unavailable: canUseMoney ? undefined : 'Pick a symbol first' },
    { id: 'pts', label: 'pts' },
    { id: 'ticks', label: 'ticks' },
    { id: 'pct', label: '%', unavailable: canUsePct ? undefined : 'No price data available' },
  ];

  return (
    <div
      className="flex items-center border border-(--color-border) rounded-lg"
      style={{ background: 'var(--color-input)', padding: '3px', gap: '2px' }}
    >
      {tabs.map(({ id, label, unavailable }) => {
        const isActive = value === id;
        const isDisabled = unavailable !== undefined;
        return (
          <button
            key={id}
            onClick={() => !isDisabled && onChange(id)}
            title={unavailable}
            className={[
              'text-[11px] rounded-md transition-all',
              isDisabled
                ? 'text-(--color-text-dim) cursor-not-allowed'
                : `${optionState(isActive)} ${isActive ? '' : 'text-(--color-text) cursor-pointer'}`,
            ].join(' ')}
            style={{
              padding: '4px 10px',
              transition: 'background 0.15s, color 0.15s',
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared styles
// ---------------------------------------------------------------------------

const INPUT_CLS = 'w-full bg-(--color-input) border border-(--color-border) rounded-lg text-xs text-(--color-text-bright) focus:outline-none focus:border-(--color-text-dim) transition-all [&::-webkit-inner-spin-button]:appearance-none';

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function getErrors(name: string, c: BracketConfig, triedSave: boolean, minPts: number, decimal: boolean): string[] {
  if (!triedSave) return [];
  const errs: string[] = [];
  if (name.trim().length === 0) errs.push('Preset name is required');
  if (c.takeProfits.length > 0 && c.stopLoss.points < minPts) {
    errs.push('A stop loss is required when take profits are set');
  }
  for (let i = 0; i < c.takeProfits.length; i++) {
    if (c.takeProfits[i].points < minPts) errs.push(`TP ${i + 1}: distance is too small`);
    if (!decimal && c.takeProfits[i].size < 1) errs.push(`TP ${i + 1}: size must be at least 1 contract`);
  }
  if (decimal && c.takeProfits.length > 1) {
    const shares = targetShares(c.takeProfits);
    if (shares.reduce((sum, v) => sum + v, 0) > 100.001) errs.push('Targets add up to more than 100% of the order');
    shares.forEach((v, i) => { if (v <= 0) errs.push(`TP ${i + 1}: share of the order must be above 0%`); });
  }
  for (const cond of c.conditions) {
    if (cond.trigger.kind === 'tpFilled' && cond.trigger.tpIndex >= c.takeProfits.length) {
      errs.push(`Condition references TP ${cond.trigger.tpIndex + 1} which does not exist`);
    }
    if (cond.trigger.kind === 'profitReached' && cond.trigger.points < minPts) {
      errs.push('Profit threshold is too small');
    }
  }
  return errs;
}

// ---------------------------------------------------------------------------
// Main Modal
// ---------------------------------------------------------------------------

export function BracketSettingsModal() {
  const { editingPresetId, setEditingPresetId, bracketPresets, savePreset, deletePreset, setActivePresetId, orderContract, orderSize, lastPrice } =
    useStore(useShallow((s) => ({
      editingPresetId: s.editingPresetId,
      setEditingPresetId: s.setEditingPresetId,
      bracketPresets: s.bracketPresets,
      savePreset: s.savePreset,
      deletePreset: s.deletePreset,
      setActivePresetId: s.setActivePresetId,
      orderContract: s.orderContract,
      orderSize: s.orderSize,
      lastPrice: s.lastPrice,
    })));

  const tpp = orderContract ? getTicksPerPoint(orderContract) : 4;
  const refPrice = lastPrice ?? 0;
  const canUsePct = refPrice > 0;
  const sign = useCurrencySymbol();
  // Non-futures (lots, coins) have no contract quantities: every distance applies to the order size
  const decimal = isDecimalSized(orderContract);
  const minPts = minPoints(orderContract);
  const valuePerPoint = orderContract ? orderContract.tickValue * tpp : 0;
  const canUseMoney = valuePerPoint > 0;

  const isOpen = editingPresetId !== null;
  const isCreate = editingPresetId === 'new';
  const existingPreset = !isCreate && editingPresetId
    ? bracketPresets.find((p) => p.id === editingPresetId) ?? null
    : null;

  const [name, setName] = useState('');
  const [draft, setDraft] = useState<BracketConfig>(structuredClone(DEFAULT_BRACKET_CONFIG));
  const [triedSave, setTriedSave] = useState(false);
  const [unitMode, setUnitMode] = useState<UnitMode>('money');

  useEffect(() => {
    if (!isOpen) return;
    setTriedSave(false);
    setUnitMode(canUseMoney ? 'money' : 'pts');
    if (isCreate) {
      setName('');
      setDraft(structuredClone(DEFAULT_BRACKET_CONFIG));
    } else if (existingPreset) {
      setName(existingPreset.name);
      setDraft(structuredClone(existingPreset.config));
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  // Decimal sizes with several targets: each takes a percent of the order
  const shared = decimal && maxTargets(orderContract) > 1 && draft.takeProfits.length > 1;
  const errors = getErrors(name, draft, triedSave, minPts, decimal);
  const targetsSize = draft.takeProfits.reduce((sum, tp) => sum + tp.size, 0);
  const positionSize = decimal || targetsSize === 0 ? orderSize : targetsSize;
  const positionPerPoint = valuePerPoint * positionSize;
  const sizeText = `${roundSize(positionSize)} ${quantityName(orderContract) ?? (positionSize === 1 ? 'contract' : 'contracts')}`;

  function handleSave() {
    setTriedSave(true);
    const finalErrors = getErrors(name, draft, true, minPts, decimal);
    if (finalErrors.length > 0) return;
    const id = existingPreset?.id ?? crypto.randomUUID();
    savePreset({ id, name: name.trim(), config: draft });
    setActivePresetId(id);
    setEditingPresetId(null);
  }

  function handleDelete() {
    if (!existingPreset) return;
    deletePreset(existingPreset.id);
    setEditingPresetId(null);
  }

  return (
    <Modal
      onClose={() => setEditingPresetId(null)}
      className="w-[480px] max-h-[85vh] flex flex-col rounded-2xl bg-(--color-surface) border border-(--color-border) shadow-2xl overflow-hidden"
      title={isCreate ? 'New Bracket Preset' : 'Edit Bracket Preset'}
      headerActions={<UnitToggle value={unitMode} onChange={setUnitMode} canUseMoney={canUseMoney} canUsePct={canUsePct} />}
      headerStyle={{ padding: '12px 20px' }}
    >

        {/* Body */}
        <div className="overflow-y-auto flex-1 scrollbar-thin" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
            {/* Preset Name */}
            <div>
              <div className="text-[11px] text-(--color-text-muted) uppercase tracking-wider" style={{ marginBottom: '8px' }}>Preset Name</div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Scalp 10-point / Runner"
                className={`${INPUT_CLS} placeholder-(--color-text-dim)`}
                style={{ padding: '10px 14px' }}
                autoFocus
              />
            </div>

            {unitMode === 'money' && (
              <div className="text-xs text-(--color-text-medium)" style={{ marginBottom: '-12px' }}>
                {sign} amounts are what you lose or make on {decimal ? `your order size (${sizeText})` : `each quantity (stop: ${sizeText})`}.
              </div>
            )}

            {/* Stop Loss */}
            <section>
              <div className="text-[11px] text-(--color-text-muted) uppercase tracking-wider" style={{ marginBottom: '12px' }}>Stop Loss</div>
              <StopLossSection
                sl={draft.stopLoss}
                onChange={(sl) => setDraft((d) => ({ ...d, stopLoss: sl }))}
                unitMode={unitMode}
                tpp={tpp}
                refPrice={refPrice}
                perPoint={positionPerPoint}
              />
            </section>

            {/* Take Profits */}
            <section>
              <div className="text-[11px] text-(--color-text-muted) uppercase tracking-wider" style={{ marginBottom: '12px' }}>Take Profits</div>
              <TakeProfitList
                tps={draft.takeProfits}
                onChange={(tps) => setDraft((d) => ({ ...d, takeProfits: tps }))}
                unitMode={unitMode}
                tpp={tpp}
                refPrice={refPrice}
                valuePerPoint={valuePerPoint}
                wholeSize={decimal ? orderSize : null}
                shares={shared ? targetShares(draft.takeProfits) : null}
                minPts={minPts}
              />
              {draft.takeProfits.length < MAX_TP_LEVELS && (
                <AddRowButton
                  label="Add target"
                  onClick={() => setDraft((d) => ({
                    ...d,
                    takeProfits: [...d.takeProfits, { id: crypto.randomUUID(), points: 10, size: 1 }],
                  }))}
                />
              )}
            </section>

            {/* Automation */}
            <section>
              <div className="text-[11px] text-(--color-text-muted) uppercase tracking-wider" style={{ marginBottom: '12px' }}>Automation</div>
              <ConditionList
                conditions={draft.conditions}
                tpCount={draft.takeProfits.length}
                onChange={(conditions) => setDraft((d) => ({ ...d, conditions }))}
                unitMode={unitMode}
                tpp={tpp}
                refPrice={refPrice}
                perPoint={positionPerPoint}
                minPts={minPts}
              />
              <AddRowButton
                label="Add rule"
                onClick={() => setDraft((d) => ({
                    ...d,
                    conditions: [
                      ...d.conditions,
                      {
                        id: crypto.randomUUID(),
                        trigger: d.takeProfits.length > 0
                          ? { kind: 'tpFilled' as const, tpIndex: 0 }
                          : { kind: 'profitReached' as const, points: 10 },
                        action: { kind: 'moveSLToBreakeven' as const },
                      },
                    ],
                }))}
              />
            </section>
          </div>

          {/* Errors */}
          {errors.map((e, i) => (
            <p key={i} className="text-xs text-(--color-error) bg-(--color-error)/10 rounded-lg text-center" style={{ padding: '10px 16px', marginTop: '12px' }}>
              {e}
            </p>
          ))}
        </div>

        {/* Footer */}
        <div
          className="flex justify-between items-center border-t border-(--color-border)/30"
          style={{ padding: '16px 24px' }}
        >
          <div className="flex items-center" style={{ gap: '16px' }}>
            <Button
              variant="ghost"
              style={{ border: 'none' }}
              onClick={() => {
                setName(isCreate ? '' : existingPreset?.name ?? '');
                setDraft(structuredClone(isCreate ? DEFAULT_BRACKET_CONFIG : existingPreset?.config ?? DEFAULT_BRACKET_CONFIG));
              }}
            >
              Reset
            </Button>
            {!isCreate && existingPreset && (
              <Button variant="ghost" tone="danger" style={{ border: 'none' }} onClick={handleDelete}>
                Delete
              </Button>
            )}
          </div>
          <div className="flex items-center" style={{ gap: '10px' }}>
            <Button variant="secondary" onClick={() => setEditingPresetId(null)}>
              Discard
            </Button>
            <Button variant="filled" onClick={handleSave} disabled={errors.length > 0}>
              Save Preset
            </Button>
          </div>
        </div>
    </Modal>
  );
}


// ---------------------------------------------------------------------------
// Stop Loss
// ---------------------------------------------------------------------------

function StopLossSection({
  sl,
  onChange,
  unitMode,
  tpp,
  refPrice,
  perPoint,
}: {
  sl: StopLossConfig;
  onChange: (sl: StopLossConfig) => void;
  unitMode: UnitMode;
  tpp: number;
  refPrice: number;
  perPoint: number;
}) {
  const sign = useCurrencySymbol();
  const money = unitMode === 'money';
  const displayVal = toDisplay(sl.points, unitMode, tpp, refPrice, perPoint);
  const step = unitStep(unitMode);
  const unit = unitLabel(unitMode);

  return (
    <div className="grid grid-cols-2" style={{ gap: '12px' }}>
      <label>
        <span className="block text-xs text-(--color-text)" style={{ marginBottom: '6px' }}>Distance</span>
        <SpinnerInput
          value={displayVal}
          onChange={(val) => {
            const pts = fromDisplay(val, unitMode, tpp, refPrice, perPoint);
            onChange({ ...sl, points: pts });
          }}
          min={0}
          step={step}
          fullWidth
          height={34}
          textAlign="left"
          prefix={money ? sign : undefined}
          suffix={unit}
          commitOnBlur={money}
        />
      </label>
      <label>
        <span className="block text-xs text-(--color-text)" style={{ marginBottom: '6px' }}>Order Type</span>
        <CustomSelect
          value={sl.type}
          options={[
            { value: 'Stop', label: 'Stop Market' },
            { value: 'TrailingStop', label: 'Trailing Stop' },
          ]}
          onChange={(v) => onChange({ ...sl, type: v as StopLossType })}
          style={{ flex: 1 }}
        />
      </label>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Take Profits
// ---------------------------------------------------------------------------

function TakeProfitList({
  tps,
  onChange,
  unitMode,
  tpp,
  refPrice,
  valuePerPoint,
  wholeSize,
  shares,
  minPts,
}: {
  tps: TakeProfitLevel[];
  onChange: (tps: TakeProfitLevel[]) => void;
  unitMode: UnitMode;
  tpp: number;
  refPrice: number;
  valuePerPoint: number;
  /** Set when targets have no quantity of their own (non-futures): the size they apply to. */
  wholeSize: number | null;
  /** Percent of that size per target, when it is split between several. */
  shares: number[] | null;
  minPts: number;
}) {
  function updateTP(index: number, updated: TakeProfitLevel) {
    const next = [...tps];
    next[index] = updated;
    onChange(next);
  }

  function removeTP(index: number) {
    onChange(tps.filter((_, i) => i !== index));
  }

  if (tps.length === 0) {
    return (
      <div className="text-xs text-(--color-text-dim) text-center" style={{ padding: '8px 0' }}>
        No targets added yet
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {tps.map((tp, i) => (
        <TakeProfitRow
          key={tp.id}
          tp={tp}
          index={i}
          onChange={(updated) => updateTP(i, updated)}
          onRemove={() => removeTP(i)}
          unitMode={unitMode}
          tpp={tpp}
          refPrice={refPrice}
          perPoint={valuePerPoint * (wholeSize === null ? tp.size : wholeSize * (shares ? shares[i] / 100 : 1))}
          share={shares ? shares[i] : null}
          hasQuantity={wholeSize === null}
          minPts={minPts}
        />
      ))}
    </div>
  );
}

function TakeProfitRow({
  tp,
  index,
  onChange,
  onRemove,
  unitMode,
  tpp,
  refPrice,
  perPoint,
  hasQuantity,
  share,
  minPts,
}: {
  tp: TakeProfitLevel;
  index: number;
  onChange: (updated: TakeProfitLevel) => void;
  onRemove: () => void;
  unitMode: UnitMode;
  tpp: number;
  refPrice: number;
  perPoint: number;
  hasQuantity: boolean;
  share: number | null;
  minPts: number;
}) {
  const sign = useCurrencySymbol();
  const money = unitMode === 'money';
  const displayVal = toDisplay(tp.points, unitMode, tpp, refPrice, perPoint);
  const step = unitStep(unitMode);
  const unit = unitLabel(unitMode);

  const removeButton = (
    <button
      onClick={onRemove}
      className="text-(--color-text) hover:text-(--color-error) transition-colors cursor-pointer"
      title="Delete"
    >
      <TrashIcon size={15} />
    </button>
  );

  return (
    <div className="grid grid-cols-2" style={{ gap: '12px' }}>
      {/* Distance field */}
      <div>
        <div className="flex items-center justify-between" style={{ marginBottom: '6px' }}>
          <span className="text-xs text-(--color-text)">Target {index + 1}</span>
          {!hasQuantity && share === null && removeButton}
        </div>
        <SpinnerInput
          value={displayVal}
          onChange={(val) => {
            const floor = unitMode === 'ticks' ? 1 / tpp : unitMode === 'pct' ? 0 : minPts;
            const pts = fromDisplay(val, unitMode, tpp, refPrice, perPoint);
            onChange({ ...tp, points: Math.max(floor, pts) });
          }}
          min={unitMode === 'ticks' ? 1 : 0.001}
          step={step}
          fullWidth
          height={34}
          textAlign="left"
          prefix={money ? sign : undefined}
          suffix={unit}
          commitOnBlur={money}
        />
      </div>

      {/* Share of the order — decimal sizes split between targets */}
      {share !== null && (
        <div>
          <div className="flex items-center justify-between" style={{ marginBottom: '6px' }}>
            <span className="text-xs text-(--color-text)">Share of order</span>
            {removeButton}
          </div>
          <SpinnerInput
            value={+share.toFixed(2)}
            onChange={(val) => onChange({ ...tp, percent: Math.min(100, Math.max(1, val)) })}
            min={1}
            step={5}
            fullWidth
            height={34}
            textAlign="left"
            suffix="%"
            commitOnBlur
          />
        </div>
      )}

      {/* Quantity field — contracts only */}
      {hasQuantity && (
        <div>
          <div className="flex items-center justify-between" style={{ marginBottom: '6px' }}>
            <span className="text-xs text-(--color-text)">Quantity</span>
            {removeButton}
          </div>
          <SpinnerInput
            value={tp.size}
            onChange={(val) => {
              const size = Math.max(1, val);
              // In money the amount stays and the distance follows the new quantity
              const points = money
                ? fromDisplay(displayVal, unitMode, tpp, refPrice, (perPoint / tp.size) * size)
                : tp.points;
              onChange({ ...tp, size, points });
            }}
            min={1}
            step={1}
            fullWidth
            height={34}
            textAlign="left"
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Conditions (Automation)
// ---------------------------------------------------------------------------

function ConditionList({
  conditions,
  tpCount,
  onChange,
  unitMode,
  tpp,
  refPrice,
  perPoint,
  minPts,
}: {
  conditions: BracketCondition[];
  tpCount: number;
  onChange: (conditions: BracketCondition[]) => void;
  unitMode: UnitMode;
  tpp: number;
  refPrice: number;
  perPoint: number;
  minPts: number;
}) {
  function updateCondition(index: number, updated: BracketCondition) {
    const next = [...conditions];
    next[index] = updated;
    onChange(next);
  }

  function removeCondition(index: number) {
    onChange(conditions.filter((_, i) => i !== index));
  }

  if (conditions.length === 0) {
    return (
      <div className="text-xs text-(--color-text-dim) text-center" style={{ padding: '8px 0' }}>
        No rules added yet
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {conditions.map((cond, i) => (
        <ConditionRow
          key={cond.id}
          condition={cond}
          tpCount={tpCount}
          onChange={(updated) => updateCondition(i, updated)}
          onRemove={() => removeCondition(i)}
          unitMode={unitMode}
          tpp={tpp}
          refPrice={refPrice}
          perPoint={perPoint}
          minPts={minPts}
        />
      ))}
    </div>
  );
}

function ConditionRow({
  condition,
  tpCount,
  onChange,
  onRemove,
  unitMode,
  tpp,
  refPrice,
  perPoint,
  minPts,
}: {
  condition: BracketCondition;
  tpCount: number;
  onChange: (updated: BracketCondition) => void;
  onRemove: () => void;
  unitMode: UnitMode;
  tpp: number;
  refPrice: number;
  perPoint: number;
  minPts: number;
}) {
  const sign = useCurrencySymbol();
  const money = unitMode === 'money';
  const triggerKind = condition.trigger.kind;
  const actionKind = condition.action.kind;
  const unit = unitLabel(unitMode);
  const step = unitStep(unitMode);

  // Build action options (skip "Move SL to Target N" self-reference for tpFilled triggers)
  const actionOptions: { value: string; label: string }[] = [
    { value: 'moveSLToBreakeven', label: 'Move SL to Breakeven' },
  ];
  for (let i = 0; i < tpCount; i++) {
    if (!(triggerKind === 'tpFilled' && i === condition.trigger.tpIndex)) {
      actionOptions.push({ value: `moveSLToTP:${i}`, label: `Move SL to Target ${i + 1} price` });
    }
  }
  actionOptions.push(
    { value: 'customOffset', label: 'Move SL to custom offset' },
    { value: 'cancelRemainingTPs', label: 'Cancel remaining targets' },
  );

  function encodeAction(): string {
    if (actionKind === 'moveSLToTP') return `moveSLToTP:${(condition.action as { kind: 'moveSLToTP'; tpIndex: number }).tpIndex}`;
    if (actionKind === 'moveSLToPrice') return 'customOffset';
    return actionKind;
  }

  function decodeAction(val: string): ConditionAction {
    if (val.startsWith('moveSLToTP:')) return { kind: 'moveSLToTP', tpIndex: parseInt(val.split(':')[1], 10) };
    if (val === 'customOffset') return { kind: 'customOffset', points: actionKind === 'customOffset' ? (condition.action as { kind: 'customOffset'; points: number }).points : 10 };
    if (val === 'cancelRemainingTPs') return { kind: 'cancelRemainingTPs' };
    return { kind: 'moveSLToBreakeven' };
  }

  // Profit reached trigger display value
  const profitDisplayVal = triggerKind === 'profitReached'
    ? toDisplay((condition.trigger as { kind: 'profitReached'; points: number }).points, unitMode, tpp, refPrice, perPoint)
    : 0;

  // Custom offset action display value
  const offsetDisplayVal = actionKind === 'customOffset'
    ? toDisplay((condition.action as { kind: 'customOffset'; points: number }).points, unitMode, tpp, refPrice, perPoint)
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* When — trigger kind selector + sub-input */}
      <div className="flex items-center" style={{ gap: '10px' }}>
        <span className="text-xs text-(--color-text) shrink-0" style={{ width: '36px' }}>When</span>
        <div className="flex-1 flex items-center" style={{ gap: '8px' }}>
          {/* Trigger type dropdown */}
          <CustomSelect
            value={triggerKind}
            options={[
              ...(tpCount > 0 ? [{ value: 'tpFilled', label: 'Target filled' }] : []),
              { value: 'profitReached', label: 'Profit reached' },
            ]}
            onChange={(v) => {
              const kind = v as 'tpFilled' | 'profitReached';
              if (kind === 'tpFilled') {
                onChange({ ...condition, trigger: { kind: 'tpFilled', tpIndex: 0 } });
              } else {
                onChange({ ...condition, trigger: { kind: 'profitReached', points: 10 } });
              }
            }}
            style={{ flex: 1 }}
          />

          {/* Sub-input: TP index or profit value */}
          {triggerKind === 'tpFilled' && (
            <CustomSelect
              value={String(condition.trigger.tpIndex)}
              options={Array.from({ length: tpCount }, (_, i) => ({ value: String(i), label: `Target ${i + 1}` }))}
              onChange={(v) => onChange({ ...condition, trigger: { kind: 'tpFilled', tpIndex: +v } })}
              style={{ flex: 1 }}
            />
          )}
          {triggerKind === 'profitReached' && (
            <div className="flex items-center flex-1" style={{ gap: '6px' }}>
              <SpinnerInput
                value={profitDisplayVal}
                onChange={(val) => {
                  const pts = fromDisplay(val, unitMode, tpp, refPrice, perPoint);
                  onChange({ ...condition, trigger: { kind: 'profitReached', points: Math.max(minPts, pts) } });
                }}
                min={money ? 0.01 : step}
                step={step}
                inputWidth={52}
                height={30}
                textAlign="left"
                prefix={money ? sign : undefined}
                suffix={unit}
                commitOnBlur={money}
              />
              <span className="text-xs text-(--color-text) shrink-0">profit</span>
            </div>
          )}
        </div>
        <button
          onClick={onRemove}
          className="text-(--color-text) hover:text-(--color-error) transition-colors shrink-0"
          style={{ padding: '4px' }}
          title="Delete"
        >
          <TrashIcon size={17} />
        </button>
      </div>

      {/* Then */}
      <div className="flex items-center" style={{ gap: '10px' }}>
        <span className="text-xs text-(--color-text) shrink-0" style={{ width: '36px' }}>Then</span>
        <CustomSelect
          value={encodeAction()}
          options={actionOptions.map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) => onChange({ ...condition, action: decodeAction(v) })}
          style={{ flex: 1 }}
        />
        <span className="shrink-0" style={{ width: '22px' }} />
      </div>

      {/* Custom offset input */}
      {actionKind === 'customOffset' && (
        <div className="flex items-center" style={{ marginLeft: '46px', gap: '8px' }}>
          <SpinnerInput
            value={offsetDisplayVal}
            onChange={(val) => {
              const pts = fromDisplay(val, unitMode, tpp, refPrice, perPoint);
              onChange({ ...condition, action: { kind: 'customOffset', points: Math.max(minPts, pts) } });
            }}
            min={money ? 0.01 : step}
            step={step}
            inputWidth={64}
            height={30}
            textAlign="left"
            prefix={money ? sign : undefined}
            suffix={unit}
            commitOnBlur={money}
          />
          <span className="text-xs text-(--color-text)">past entry</span>
        </div>
      )}
    </div>
  );
}
