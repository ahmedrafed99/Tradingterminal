import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { selectActiveContract, selectActiveTimeframe } from '../../store/chartSelectors';
import type { AlertsListScope } from '../../store/slices/layoutSlice';
import { alertService, type AlertStatus, type PriceAlert } from '../../services/alertService';
import { marketDataService } from '../../services/marketDataService';
import { exchangeLogoUrl } from '../../constants/viewOnly';
import { RADIUS } from '../../constants/layout';
import { showToast, errorMessage } from '../../utils/toast';
import { useAlertsAvailable } from '../../hooks/useAlertsAvailable';
import { useShellPart } from '../../hooks/useShellLayout';
import { AlertCreateForm } from './AlertCreateForm';
import {
  ALERT_CONDITION_LABELS, ALERT_REPEAT_LABELS, ALERT_STATUS_COLORS, ALERT_STATUS_LABELS,
  BROKER_EXCHANGE_LABEL, alertExchangeId, alertSymbol, formatAlertPrice,
} from '../../utils/alertDisplay';
import { SymbolLogo } from '../shared/SymbolLogo';
import { Button } from '../shared/Button';
import { ChevronRight } from '../icons/ChevronRight';
import { XIcon } from '../icons/XIcon';
import { SidePanelShell } from '../side-panel/SidePanelShell';
import { optionState } from '../../constants/styles';

/** Live alerts first, then most recently changed. */
const STATUS_ORDER: Record<AlertStatus, number> = { active: 0, paused: 1, triggered: 2, expired: 3 };

function sortAlerts(a: PriceAlert, b: PriceAlert): number {
  return STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.updatedAt.localeCompare(a.updatedAt);
}

/** View-only exchange labels (binance → Binance), fetched once per page load. */
let exchangeLabelsPromise: Promise<Record<string, string>> | null = null;
function loadExchangeLabels(): Promise<Record<string, string>> {
  exchangeLabelsPromise ??= marketDataService
    .listViewOnlyExchanges()
    .then((list) => Object.fromEntries(list.map((x) => [x.id, x.label])))
    .catch(() => {
      exchangeLabelsPromise = null; // retry next time the panel opens
      return {};
    });
  return exchangeLabelsPromise;
}

function AlertRow({ alert, exchangeLabel, busy, onToggle, onCancel }: {
  alert: PriceAlert;
  exchangeLabel: string;
  busy: boolean;
  /** Pause an active alert, or re-arm a paused / triggered / expired one. */
  onToggle: () => void;
  onCancel: () => void;
}) {
  const exchangeId = alertExchangeId(alert);
  const live = alert.status === 'active' || alert.status === 'paused';
  const symbol = alertSymbol(alert);

  return (
    <div
      className={`group relative hover:bg-(--color-hover-soft) transition-colors ${live ? '' : 'opacity-60'}`}
      style={{ padding: '8px 12px' }}
    >
      {/* Line 1: symbol · exchange ……… status */}
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-xs font-medium text-(--color-text) truncate" title={alert.contractId}>{symbol}</span>
        <span className="flex items-center gap-1 text-xs text-(--color-text-muted) min-w-0">
          {exchangeId && <SymbolLogo src={exchangeLogoUrl(exchangeId)} label={exchangeLabel} size={12} round={false} />}
          <span className="truncate">{exchangeLabel}</span>
        </span>
        <span className={`ml-auto text-xs shrink-0 ${ALERT_STATUS_COLORS[alert.status]}`}>
          {ALERT_STATUS_LABELS[alert.status]}
        </span>
      </div>

      {/* Line 2: condition value · timeframe · repeat */}
      <div className="flex items-center gap-1.5 text-xs text-(--color-text-muted) tabular-nums" style={{ marginTop: 3 }}>
        <span className="text-(--color-text-medium)">{ALERT_CONDITION_LABELS[alert.conditionType]}</span>
        <span className="text-(--color-text)">{formatAlertPrice(alert.triggerPrice)}</span>
        <span>·</span>
        <span>{alert.timeframe}</span>
        <span>·</span>
        <span>{ALERT_REPEAT_LABELS[alert.repeat]}</span>
        {alert.label && <span className="truncate" title={alert.label}>· {alert.label}</span>}
      </div>

      {/* Actions — appear on hover, over the status */}
      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
        <Button
          variant="ghost"
          onClick={onToggle}
          disabled={busy}
          title={alert.status === 'active' ? 'Pause alert' : 'Re-arm alert'}
          className="bg-(--color-surface)"
          style={{ padding: '3px 8px', border: 'none' }}
        >
          {alert.status === 'active' ? 'Pause' : 'Resume'}
        </Button>
        <Button
          variant="ghost"
          tone="danger"
          onClick={onCancel}
          disabled={busy}
          title="Cancel alert"
          className="bg-(--color-surface)"
          style={{ padding: 5, border: 'none' }}
        >
          <XIcon size={9} />
        </Button>
      </div>
    </div>
  );
}

/**
 * Price alerts side panel (right edge). Shows the alerts for the selected chart's
 * instrument by default, or every alert across all exchanges.
 * Data: store.alerts, kept live from the server alert engine.
 */
export function AlertsPanel() {
  const open = useStore((s) => s.alertsPanelOpen);
  const setOpen = useStore((s) => s.setAlertsPanelOpen);
  const scope = useStore((s) => s.alertsListScope);
  const setScope = useStore((s) => s.setAlertsListScope);
  const alerts = useStore((s) => s.alerts);
  const removeAlert = useStore((s) => s.removeAlert);
  const upsertAlert = useStore((s) => s.upsertAlert);
  const contract = useStore(selectActiveContract);
  const chartTimeframe = useStore((s) => selectActiveTimeframe(s).label);
  const available = useAlertsAvailable();
  const shown = useShellPart('alerts', available);

  const [exchangeLabels, setExchangeLabels] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (open) loadExchangeLabels().then(setExchangeLabels);
  }, [open]);

  const visible = useMemo(
    () => (scope === 'all' ? alerts : alerts.filter((a) => a.contractId === contract?.id)).slice().sort(sortAlerts),
    [alerts, scope, contract?.id],
  );
  const activeCount = alerts.filter((a) => a.status === 'active').length;

  function exchangeLabelOf(a: PriceAlert): string {
    const id = alertExchangeId(a);
    if (!id) return BROKER_EXCHANGE_LABEL;
    return exchangeLabels[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
  }

  async function run(a: PriceAlert, failTitle: string, action: () => Promise<void>) {
    setBusyId(a.id);
    try {
      await action();
    } catch (err) {
      showToast('error', failTitle, errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const cancel = (a: PriceAlert) =>
    run(a, 'Could not cancel alert', async () => {
      await alertService.remove(a.id);
      removeAlert(a.id);
    });

  const toggle = (a: PriceAlert) =>
    run(a, a.status === 'active' ? 'Could not pause alert' : 'Could not re-arm alert', async () => {
      upsertAlert(a.status === 'active' ? await alertService.pause(a.id) : await alertService.resume(a.id));
    });

  if (!open || !shown) return null;

  // Held from last time while the sign-in is restored: the panel's place, no list yet
  if (!available) {
    return (
      <SidePanelShell>
        <span className="text-sm font-semibold text-(--color-text)" style={{ padding: '10px 12px' }}>Alerts</span>
      </SidePanelShell>
    );
  }

  const scopeOptions: Array<{ id: AlertsListScope; label: string }> = [
    { id: 'symbol', label: contract?.name ?? 'This symbol' },
    { id: 'all', label: 'All' },
  ];

  return (
    <SidePanelShell>
      {/* Header */}
      <div className="flex items-center" style={{ padding: '10px 12px', gap: 4 }}>
        <span className="text-sm font-semibold text-(--color-text) flex-1">
          Alerts
          {activeCount > 0 && <span className="font-normal text-(--color-text-muted)" style={{ marginLeft: 6 }}>{activeCount} active</span>}
        </span>
        {contract && !creating && (
          <Button variant="ghost" onClick={() => setCreating(true)} title={`New alert on ${contract.name}`} style={{ padding: '4px 8px', border: 'none' }}>
            + New
          </Button>
        )}
        <Button variant="ghost" onClick={() => setOpen(false)} title="Collapse alerts" style={{ padding: 6, border: 'none' }}>
          <ChevronRight size={12} />
        </Button>
      </div>

      {/* Scope chips */}
      <div className="flex items-center gap-1 border-b border-(--color-border)" style={{ padding: '0 12px 8px' }}>
        {scopeOptions.map((opt) => {
          const active = opt.id === scope;
          return (
            <Button
              key={opt.id}
              variant="ghost"
              onClick={() => setScope(opt.id)}
              title={opt.id === 'symbol' ? 'Only alerts for the symbol on the chart' : 'Alerts for every symbol and exchange'}
              className={`truncate ${optionState(active)}`}
              style={{
                padding: '4px 10px',
                borderRadius: RADIUS.XL,
                border: 'none',
                maxWidth: 180,
              }}
            >
              {opt.label}
            </Button>
          );
        })}
      </div>

      {creating && contract && (
        <AlertCreateForm
          key={contract.id}
          contract={contract}
          chartTimeframe={chartTimeframe}
          onDone={() => setCreating(false)}
        />
      )}

      {/* Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
        {visible.length === 0 ? (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '24px 16px', lineHeight: 1.5 }}>
            {scope === 'symbol' && alerts.length > 0
              ? <>No alerts for {contract?.name ?? 'this symbol'}.<br />Switch to All to see your other alerts.</>
              : <>No alerts yet.<br />Click + New, or right-click the chart.</>}
          </div>
        ) : (
          visible.map((a) => (
            <AlertRow
              key={a.id}
              alert={a}
              exchangeLabel={exchangeLabelOf(a)}
              busy={busyId === a.id}
              onToggle={() => toggle(a)}
              onCancel={() => cancel(a)}
            />
          ))
        )}
      </div>
    </SidePanelShell>
  );
}
