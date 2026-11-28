import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { TIMEFRAMES } from '../../store/slices/instrumentSlice';
import type { Contract } from '../../services/marketDataService';
import { alertService, type AlertConditionType, type AlertRepeat } from '../../services/alertService';
import {
  ALERT_CONDITIONS, ALERT_CONDITION_LABELS, ALERT_FALLBACK_TIMEFRAME, ALERT_REPEATS, ALERT_REPEAT_LABELS,
  isAlertTimeframe, isCrossCondition,
} from '../../constants/alerts';
import { INPUT_DARK, SECTION_LABEL } from '../../constants/styles';
import { snapToTickSize } from '../chart/barUtils';
import { showToast, errorMessage } from '../../utils/toast';
import { CustomSelect } from '../shared/CustomSelect';
import { Button } from '../shared/Button';

const ALERT_TIMEFRAMES = TIMEFRAMES.filter(isAlertTimeframe);
const LABEL_MAX = 200;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col" style={{ gap: 4 }}>
      <span className={SECTION_LABEL}>{label}</span>
      {children}
    </div>
  );
}

/**
 * "New alert" form for one instrument. Used inline at the top of the alerts panel
 * (`variant="panel"`) and inside the chart's "Create alert" modal (`variant="modal"`).
 * Created immediately on the server; the list updates from the store.
 */
export function AlertCreateForm({
  contract, chartTimeframe, onDone, initialPrice = '', initialCondition = ALERT_CONDITIONS[0], variant = 'panel',
}: {
  contract: Contract;
  /** The selected chart's timeframe label — default for the alert's timeframe. */
  chartTimeframe: string;
  onDone: () => void;
  /** Prefilled price text (e.g. the right-clicked price on the chart). */
  initialPrice?: string;
  initialCondition?: AlertConditionType;
  /** "modal" drops the inline heading and divider — the modal header names the instrument. */
  variant?: 'panel' | 'modal';
}) {
  const repeatDefault = useStore((s) => s.alertRepeat);
  const setRepeatDefault = useStore((s) => s.setAlertRepeat);
  const isModal = variant === 'modal';

  const [condition, setCondition] = useState<AlertConditionType>(initialCondition);
  const [priceText, setPriceText] = useState(initialPrice);
  const [timeframe, setTimeframe] = useState(
    ALERT_TIMEFRAMES.some((t) => t.label === chartTimeframe) ? chartTimeframe : ALERT_FALLBACK_TIMEFRAME,
  );
  const [repeat, setRepeat] = useState<AlertRepeat>(repeatDefault);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);

  const price = Number(priceText.replace(/,/g, ''));
  const priceValid = priceText.trim() !== '' && Number.isFinite(price) && price > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!priceValid || saving) return;
    setSaving(true);
    try {
      const created = await alertService.create({
        contractId: String(contract.id),
        contractName: contract.name,
        conditionType: condition,
        triggerPrice: contract.tickSize ? snapToTickSize(price, contract.tickSize) : price,
        timeframe,
        repeat,
        label: label.trim() || undefined,
      });
      useStore.getState().upsertAlert(created);
      setRepeatDefault(repeat);
      onDone();
    } catch (err) {
      showToast('error', 'Failed to create alert', errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className={`flex flex-col ${isModal ? '' : 'border-b border-(--color-border)'}`}
      style={{ padding: isModal ? '14px 16px 16px' : '10px 12px 12px', gap: isModal ? 12 : 10 }}
    >
      {!isModal && (
        <div className="text-xs text-(--color-text-muted)">
          New alert on <span className="text-(--color-text) font-medium">{contract.name}</span>
        </div>
      )}

      <Field label="Condition">
        <CustomSelect
          value={condition}
          options={ALERT_CONDITIONS.map((c) => ({ value: c, label: ALERT_CONDITION_LABELS[c] }))}
          onChange={(v) => setCondition(v as AlertConditionType)}
        />
      </Field>

      <Field label="Price">
        <input
          className={INPUT_DARK}
          style={{ padding: '6px 10px', fontSize: 12 }}
          inputMode="decimal"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          placeholder="e.g. 65000"
          value={priceText}
          onChange={(e) => setPriceText(e.target.value)}
        />
      </Field>

      <div className="flex" style={{ gap: 8 }}>
        <div className="flex-1 min-w-0">
          <Field label={isCrossCondition(condition) ? 'Repeat window' : 'Timeframe'}>
            <CustomSelect
              value={timeframe}
              options={ALERT_TIMEFRAMES.map((t) => ({ value: t.label, label: t.label }))}
              onChange={setTimeframe}
              title={isCrossCondition(condition)
                ? '"Every time" alerts fire at most once per bar of this timeframe'
                : 'Checked when a bar of this timeframe closes'}
            />
          </Field>
        </div>
        <div className="flex-1 min-w-0">
          <Field label="Repeat">
            <CustomSelect
              value={repeat}
              options={ALERT_REPEATS.map((r) => ({ value: r, label: ALERT_REPEAT_LABELS[r] }))}
              onChange={(v) => setRepeat(v as AlertRepeat)}
            />
          </Field>
        </div>
      </div>

      <Field label="Note (optional)">
        <input
          className={INPUT_DARK}
          style={{ padding: '6px 10px', fontSize: 12 }}
          maxLength={LABEL_MAX}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </Field>

      <div className="flex justify-end" style={{ gap: 6 }}>
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="filled" disabled={!priceValid || saving}>
          {saving ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  );
}
