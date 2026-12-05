import { useCallback, useMemo, useRef, useState } from 'react';
import type { Trade } from '../../services/tradeService';
import { Z } from '../../constants/layout';
import { RESULT_HOVER_CELL, RESULT_HOVER_VALUE, TABLE_ROW_STRIPE } from '../../constants/styles';
import { formatTime, formatDuration } from '../../utils/formatters';
import { heldDurationMs } from '../../utils/tradeMatching';
import { averageMove, movePercent, netResult, tradePoints } from '../../utils/priceMove';
import { PnlPercent } from './PnlPercent';
import { useStore } from '../../store/useStore';
import { useCurrencySymbol } from '../../utils/money';
import { roundSize } from '../../utils/sizing';
import { useContracts } from '../../hooks/useContracts';
import { contractSymbol } from '../../utils/contractSymbol';
import { ContractSymbol } from './ContractSymbol';
import { priceDigits } from '../../utils/formatters';

export interface TradeRowInput {
  entryId: string;
  entry: Trade | null;
  exits: Trade[];
  isLong: boolean;
}

type SortCol = 'time' | 'side' | 'symbol' | 'qty' | 'entry' | 'exit' | 'pnl' | 'fees' | 'commissions' | 'net' | 'duration';
type SortDir = 'asc' | 'desc';

interface AugGroup extends TradeRowInput {
  totalQty: number;
  totalPnl: number;
  totalPts: number | null;
  pnlPercent: number | null;
  totalFees: number;
  totalCommissions: number;
  totalNet: number;
  earliestTime: string;
  latestTime: string;
}

interface Props {
  groups: TradeRowInput[];
  showDate?: boolean;
  contentWidth?: string;
  stickyBg?: string;
  stickyHeader?: boolean;
  onSingleClick?: (tradeId: string) => void;
  onGroupClick?: (exitIds: string[]) => void;
  selectedIds?: string[];
  headerExtra?: React.ReactNode;
}

const COLS = 'grid-cols-[1.2fr_0.7fr_1fr_0.5fr_1.2fr_1.2fr_0.9fr_1.5fr_0.7fr_0.7fr_1.5fr]';
const RENDER_LIMIT = 50;

function augment(g: TradeRowInput): AugGroup {
  const { exits, entry } = g;
  const totalQty = roundSize(exits.reduce((s, t) => s + t.size, 0));
  const totalPnl = exits.reduce((s, t) => s + (t.profitAndLoss ?? 0), 0);
  const totalPts = entry ? tradePoints(entry.contractId, entry.price, exits, g.isLong) : null;
  const pnlPercent = entry ? movePercent(entry.price, averageMove(entry.price, exits, g.isLong)) : null;
  const totalFees = exits.reduce((s, t) => s + t.fees, 0) + (entry?.fees ?? 0);
  const totalCommissions = exits.reduce((s, t) => s + t.commissions, 0) + (entry?.commissions ?? 0);
  const totalNet = totalPnl - totalFees - totalCommissions;
  const earliestTime = exits[0]?.creationTimestamp ?? '';
  const latestTime = exits[exits.length - 1]?.creationTimestamp ?? '';
  return { ...g, totalQty, totalPnl, totalPts, pnlPercent, totalFees, totalCommissions, totalNet, earliestTime, latestTime };
}

/** A result in money or points (click switches, everywhere at once), with its percent beside it. */
function ResultCell({ value, percent, digits, className = '' }: {
  value: number | null;
  percent: number | null;
  digits: number;
  className?: string;
}) {
  const pnlMode = useStore((s) => s.pnlMode);
  const setPnlMode = useStore((s) => s.setPnlMode);
  const cur = useCurrencySymbol();
  const color = value != null && value > 0 ? 'text-(--color-buy)' : value != null && value < 0 ? 'text-(--color-sell)' : 'text-(--color-text-muted)';
  return (
    <div
      className={`${RESULT_HOVER_CELL} px-3 text-center whitespace-nowrap`}
      onClick={(e) => { e.stopPropagation(); setPnlMode(pnlMode === '$' ? 'points' : '$'); }}
      title={pnlMode === '$' ? 'Switch to points' : `Switch to ${cur}`}
    >
      <span className={`${RESULT_HOVER_VALUE} ${color} ${className}`}>
        <span>{value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(digits)}`}</span>
        <span className="font-normal">{pnlMode === '$' ? cur : 'pt'}</span>
      </span>
      <PnlPercent value={percent} className="ml-2" />
    </div>
  );
}

export function TradesTable({
  groups,
  showDate = false,
  contentWidth = '70%',
  stickyBg = 'var(--color-panel)',
  stickyHeader = true,
  onSingleClick,
  onGroupClick,
  selectedIds = [],
  headerExtra,
}: Props) {
  const pnlMode = useStore((s) => s.pnlMode);
  const [sortCol, setSortCol] = useState<SortCol>('time');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);

  // Reset showAll when underlying data changes
  const prevGroupsRef = useRef(groups);
  if (groups !== prevGroupsRef.current) {
    prevGroupsRef.current = groups;
    if (showAll) setShowAll(false);
  }

  const augmented = useMemo(() => groups.map(augment), [groups]);

  const toggleSort = useCallback((col: SortCol) => {
    setSortCol((prev) => {
      if (prev === col) {
        setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
        return prev;
      }
      setSortDir('desc');
      return col;
    });
  }, []);

  const toggleExpand = useCallback((entryId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  }, []);

  const contractOf = useContracts(groups.flatMap((g) => g.exits.map((t) => t.contractId)));

  /** Money always has 2 decimals; points follow the instrument's price decimals. */
  const pointsDigits = (g: AugGroup) => (pnlMode === '$' ? 2 : priceDigits(contractOf(g.exits[0].contractId)));

  /** The Net cell's figures in the current mode. */
  const netCell = (g: AugGroup, size: number, net: number) => {
    const { contractId } = g.exits[0];
    const result = g.entry ? netResult(contractId, contractOf(contractId), g.entry.price, size, net) : null;
    return { value: pnlMode === '$' ? net : result?.points ?? null, percent: result?.percent ?? null };
  };

  const sortedGroups = useMemo(() => {
    const arr = [...augmented];
    const dir = sortDir === 'asc' ? 1 : -1;
    const getValue = (g: AugGroup): number | string => {
      switch (sortCol) {
        case 'time': return g.earliestTime;
        case 'side': return g.isLong ? 'Long' : 'Short';
        case 'symbol': return g.exits[0] ? contractSymbol(contractOf(g.exits[0].contractId), g.exits[0].contractId) : '';
        case 'qty': return g.totalQty;
        case 'entry': return g.entry?.price ?? 0;
        case 'exit': return g.exits.length === 1 ? g.exits[0].price : g.exits.length;
        case 'duration': return g.entry ? heldDurationMs(g.entry.contractId, g.entry.creationTimestamp, g.latestTime) : 0;
        case 'pnl': return g.totalPnl;
        case 'fees': return g.totalFees;
        case 'commissions': return g.totalCommissions;
        case 'net': return g.totalNet;
      }
    };
    arr.sort((a, b) => {
      const va = getValue(a);
      const vb = getValue(b);
      if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
      return ((va as number) - (vb as number)) * dir;
    });
    return arr;
  }, [augmented, sortCol, sortDir, contractOf]);

  const displayed = showAll ? sortedGroups : sortedGroups.slice(0, RENDER_LIMIT);

  const headerStyle = stickyHeader
    ? { position: 'sticky' as const, top: 0, zIndex: Z.HEADER, background: stickyBg }
    : {};

  let rowIdx = 0;

  return (
    <div className="text-xs" style={{ fontFeatureSettings: '"tnum"' }}>
      {/* Header */}
      <div
        className="border-b border-(--color-border)"
        style={headerStyle}
      >
        <div className="flex items-center h-8 relative">
          <div className={`grid ${COLS} items-center h-8 text-(--color-text-muted) pl-4`} style={{ width: contentWidth }}>
            {([
              ['Time', 'time'],
              ['Side', 'side'],
              ['Symbol', 'symbol'],
              ['Qty', 'qty'],
              ['Entry', 'entry'],
              ['Exit', 'exit'],
              ['Duration', 'duration'],
              ['P&L', 'pnl'],
              ['Fees', 'fees'],
              ['Comm.', 'commissions'],
              ['Net', 'net'],
            ] as const).map(([label, col]) => {
              const active = sortCol === col;
              return (
                <div
                  key={col}
                  className={`px-3 text-center cursor-pointer select-none hover:text-(--color-text) transition-colors ${active ? 'text-(--color-text)' : ''}`}
                  onClick={() => toggleSort(col)}
                >
                  {label}
                  {active && (
                    <span className="ml-0.5 text-[10px]">{sortDir === 'asc' ? ' ▲' : ' ▼'}</span>
                  )}
                </div>
              );
            })}
          </div>
          {headerExtra && (
            <div className="ml-auto flex items-center gap-2" style={{ paddingRight: 16 }}>
              {headerExtra}
            </div>
          )}
        </div>
      </div>

      {/* Rows */}
      {displayed.map((group) => {
        const isMulti = group.exits.length > 1;
        const isExpanded = expandedGroups.has(group.entryId);
        const exitIds = group.exits.map((t) => t.id);
        const anyVisible = selectedIds.length > 0 && exitIds.some((id) => selectedIds.includes(id));

        if (!isMulti) {
          const trade = group.exits[0];
          const isVisible = selectedIds.includes(trade.id);
          const stripe = rowIdx++ % 2 === 1 ? TABLE_ROW_STRIPE : '';
          const selected = isVisible ? 'bg-(--color-warning)/10 border border-(--color-warning)/60' : 'border border-transparent';
          const pnlVal = pnlMode === 'points' ? group.totalPts : trade.profitAndLoss!;

          return (
            <div
              key={trade.id}
              className={`${stripe} ${selected} row-hover`}
              style={{ contentVisibility: 'auto', containIntrinsicSize: '0 28px' }}
              onClick={onSingleClick ? () => onSingleClick(trade.id) : undefined}
            >
              <div className={`grid ${COLS} items-center h-7 pl-4`} style={{ width: contentWidth }}>
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {trade.creationTimestamp ? formatTime(trade.creationTimestamp, showDate) : '—'}
                </div>
                <div className="px-3 text-center whitespace-nowrap">
                  <span className={group.isLong ? 'text-(--color-buy)' : 'text-(--color-sell)'}>
                    {group.isLong ? 'Long' : 'Short'}
                  </span>
                </div>
                <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
                  <ContractSymbol contract={contractOf(trade.contractId)} contractId={trade.contractId} />
                </div>
                <div className="px-3 text-center text-(--color-text)">{trade.size}</div>
                <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
                  {group.entry ? group.entry.price.toFixed(priceDigits(contractOf(group.entry.contractId))) : '—'}
                </div>
                <div className="px-3 text-center text-(--color-text) whitespace-nowrap">{trade.price.toFixed(priceDigits(contractOf(trade.contractId)))}</div>
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.entry ? formatDuration(heldDurationMs(trade.contractId, group.entry.creationTimestamp, trade.creationTimestamp)) : '—'}
                </div>
                <ResultCell value={pnlVal} percent={group.pnlPercent} digits={pointsDigits(group)} />
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.totalFees.toFixed(2)}
                </div>
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.totalCommissions.toFixed(2)}
                </div>
                <ResultCell {...netCell(group, group.totalQty, group.totalNet)} digits={pointsDigits(group)} className="font-medium" />
              </div>
            </div>
          );
        }

        // Multi-exit group
        const parentStripe = rowIdx++ % 2 === 1 ? TABLE_ROW_STRIPE : '';
        const parentSelected = anyVisible ? 'bg-(--color-warning)/10 border border-(--color-warning)/60' : 'border border-transparent';
        const groupPnlVal = pnlMode === 'points' ? group.totalPts : group.totalPnl;

        return (
          <div key={`group-${group.entryId}`} style={{ contentVisibility: 'auto', containIntrinsicSize: '0 28px' }}>
            {/* Parent row */}
            <div
              className={`${parentStripe} ${parentSelected} row-hover`}
              onClick={onGroupClick ? () => onGroupClick(exitIds) : undefined}
            >
              <div className={`grid ${COLS} items-center h-7 pl-4`} style={{ width: contentWidth }}>
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.entry ? formatTime(group.entry.creationTimestamp, showDate) : formatTime(group.earliestTime, showDate)}
                </div>
                <div className="px-3 text-center whitespace-nowrap">
                  <span className={group.isLong ? 'text-(--color-buy)' : 'text-(--color-sell)'}>
                    {group.isLong ? 'Long' : 'Short'}
                  </span>
                </div>
                <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
                  <ContractSymbol contract={contractOf(group.exits[0].contractId)} contractId={group.exits[0].contractId} />
                </div>
                <div className="px-3 text-center text-(--color-text)">{group.totalQty}</div>
                <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
                  {group.entry ? group.entry.price.toFixed(priceDigits(contractOf(group.entry.contractId))) : '—'}
                </div>
                <div
                  className="px-3 text-center text-(--color-text-muted) whitespace-nowrap cursor-pointer select-none hover:text-(--color-text) transition-colors"
                  onClick={(e) => { e.stopPropagation(); toggleExpand(group.entryId); }}
                >
                  {group.exits.length} exits {isExpanded ? '▾' : '▸'}
                </div>
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.entry ? formatDuration(heldDurationMs(group.entry.contractId, group.entry.creationTimestamp, group.latestTime)) : '—'}
                </div>
                <ResultCell value={groupPnlVal} percent={group.pnlPercent} digits={pointsDigits(group)} />
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.totalFees.toFixed(2)}
                </div>
                <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">
                  {group.totalCommissions.toFixed(2)}
                </div>
                <ResultCell {...netCell(group, group.totalQty, group.totalNet)} digits={pointsDigits(group)} className="font-medium" />
              </div>
            </div>

            {/* Sub-rows (expanded) */}
            {isExpanded && group.exits.map((trade) => {
              const tradeFees = trade.fees;
              const tradeComm = trade.commissions;
              const net = (trade.profitAndLoss ?? 0) - tradeFees - tradeComm;
              const subNet = netCell(group, trade.size, net);
              const isVisible = selectedIds.includes(trade.id);
              const subStripe = rowIdx++ % 2 === 1 ? TABLE_ROW_STRIPE : '';
              const subSelected = isVisible ? 'bg-(--color-warning)/10 border border-(--color-warning)/60' : 'border border-transparent';
              const subVal = pnlMode === '$' ? trade.profitAndLoss!
                : group.entry ? tradePoints(trade.contractId, group.entry.price, [trade], group.isLong) : null;
              const subPercent = group.entry
                ? movePercent(group.entry.price, averageMove(group.entry.price, [trade], group.isLong)) : null;

              return (
                <div
                  key={trade.id}
                  className={`${subStripe} ${subSelected} row-hover`}
                  onClick={onSingleClick ? (e) => { e.stopPropagation(); onSingleClick(trade.id); } : undefined}
                >
                  <div className={`grid ${COLS} items-center h-7`} style={{ width: contentWidth, paddingLeft: 'calc(1rem + 20px)' }}>
                    <div className="px-3 text-center text-(--color-text-muted)/60 whitespace-nowrap">
                      {formatTime(trade.creationTimestamp, showDate)}
                    </div>
                    <div className="px-3 text-center" />
                    <div className="px-3 text-center" />
                    <div className="px-3 text-center text-(--color-text-muted)">{trade.size}</div>
                    <div className="px-3 text-center" />
                    <div className="px-3 text-center text-(--color-text-muted) whitespace-nowrap">{trade.price.toFixed(priceDigits(contractOf(trade.contractId)))}</div>
                    <div className="px-3 text-center text-(--color-text-muted)/60 whitespace-nowrap">
                      {group.entry ? formatDuration(heldDurationMs(trade.contractId, group.entry.creationTimestamp, trade.creationTimestamp)) : '—'}
                    </div>
                    <div className="px-3 text-center whitespace-nowrap">
                      <span className={subVal != null && subVal > 0 ? 'text-(--color-buy)/70' : subVal != null && subVal < 0 ? 'text-(--color-sell)/70' : 'text-(--color-text-muted)'}>
                        {subVal == null ? '—' : `${subVal > 0 ? '+' : ''}${subVal.toFixed(pointsDigits(group))}`}
                      </span>
                      <PnlPercent value={subPercent} className="ml-1 opacity-70" />
                    </div>
                    <div className="px-3 text-center text-(--color-text-muted)/60 whitespace-nowrap">
                      {tradeFees.toFixed(2)}
                    </div>
                    <div className="px-3 text-center text-(--color-text-muted)/60 whitespace-nowrap">
                      {tradeComm.toFixed(2)}
                    </div>
                    <div className="px-3 text-center whitespace-nowrap">
                      <span className={net > 0 ? 'text-(--color-buy)/70' : net < 0 ? 'text-(--color-sell)/70' : 'text-(--color-text-muted)'}>
                        {subNet.value == null ? '—' : `${subNet.value > 0 ? '+' : ''}${subNet.value.toFixed(pointsDigits(group))}`}
                      </span>
                      <PnlPercent value={subNet.percent} className="ml-1 opacity-70" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}

      {!showAll && sortedGroups.length > RENDER_LIMIT && (
        <div
          className="flex items-center justify-center text-xs text-(--color-text-muted) hover:text-(--color-text) transition-colors cursor-pointer"
          style={{ padding: '6px 0' }}
          onClick={() => setShowAll(true)}
        >
          Show all {sortedGroups.length} trades
        </div>
      )}
    </div>
  );
}
