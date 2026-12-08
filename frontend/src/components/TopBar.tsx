import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { brokerForContract, getBroker,groupByBroker } from '../constants/brokers';
import { selectActiveContract } from '../store/chartSelectors';
import { followedContract } from '../utils/accountFollow';
import { downAccountLink, isComingBack } from '../utils/brokerLink';
import { selectAccount } from '../services/selectAccount';
import { useOpenElsewhere } from '../hooks/useOpenElsewhere';
import { exposureText } from '../utils/openExposure';
import { Toggle } from './shared/Toggle';
import { UnlinkIcon } from './icons/UnlinkIcon';
import { BrokerHeading } from './shared/BrokerHeading';
import { SymbolLogo } from './shared/SymbolLogo';
import { TestnetTag } from './shared/TestnetTag';
import { ConnectionStatus } from './ConnectionStatus';
import { Button } from './shared/Button';
import { useMissingBroker } from '../hooks/useMissingBroker';
import { reconnect } from '../services/reconnect';
import { openConnectionSettings } from '../utils/openConnectionSettings';
import { LockoutButton } from './LockoutButton';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown } from './icons/ChevronDown';
import { realtimeService } from '../services/realtimeService';
import type { RealtimeAccount } from '../services/realtimeService';
import { getPnlColorClass, formatAccountName } from '../utils/formatters';
import type { AccountType } from '../utils/formatters';
import { Dropdown } from './shared/Dropdown';
import { SettingsIcon } from './icons/SettingsIcon';
import { AccountMenu } from './auth/AccountMenu';
import { useAccountUpnl } from '../hooks/useAccountUpnl';
import { useAwaitingBroker } from '../hooks/useShellLayout';
import { useClickOutside } from '../hooks/useClickOutside';
import type { Trade } from '../services/tradeService';
import { useStore } from '../store/useStore';
import api from '../services/api';
import { metricCollector } from '../services/monitor/metricCollector';
import { MonitorPanel } from './monitor/MonitorPanel';
import type { NodeState } from '../services/monitor/types';
import { optionState } from '../constants/styles';
import { useCurrencySymbol } from '../utils/money';

function EyeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}




function FollowIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 46.032 46.033" fill="currentColor">
      <path d="M45.973,31.64c-1.396-5.957-5.771-14.256-18.906-16.01v-5.252c0-1.095-0.664-2.082-1.676-2.5c-0.334-0.138-0.686-0.205-1.033-0.205c-0.705,0-1.398,0.276-1.917,0.796L10.49,20.479c-1.396,1.402-1.396,3.669-0.001,5.073l11.95,12.009c0.517,0.521,1.212,0.797,1.92,0.797c0.347,0,0.697-0.066,1.031-0.205c1.012-0.418,1.676-1.404,1.676-2.5V30.57c4.494,0.004,10.963,0.596,15.564,3.463c0.361,0.225,0.77,0.336,1.176,0.336c0.457,0,0.91-0.139,1.297-0.416C45.836,33.429,46.18,32.515,45.973,31.64z" />
    </svg>
  );
}

function accountTypeColor(type: AccountType): string {
  if (type === 'practice') return '#60a5fa';
  if (type === 'express') return 'var(--color-warning)';
  return 'var(--color-text)';
}

function aggregatePnl(trades: Trade[]): { pnl: number; fees: number } {
  let pnl = 0;
  let fees = 0;
  for (const t of trades) {
    if (!t.voided) {
      pnl += t.profitAndLoss ?? 0;
      fees += (t.fees ?? 0) + (t.commissions ?? 0);
    }
  }
  return { pnl, fees };
}

/** The account's connection has dropped. */
function DownDot() {
  return <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-(--color-error)" title="Disconnected" />;
}

export function TopBar() {
  const {
    connected,
    accounts,
    activeAccountId,
    setSettingsOpen,
    updateAccount,
    setLockout,
    clearLockout,
    sessionTrades,
    hideAccountName,
    hideBalance,
    hideRpnl,
    hideUpnl,
    mllShowDistance,
    setHideAccountName,
    setHideBalance,
    setHideRpnl,
    setHideUpnl,
    setMllShowDistance,
    copyEnabled,
    copyMasterAccountId,
    copyFollowerIds,
  } = useStore(useShallow((s) => ({
    connected: s.connected,
    accounts: s.accounts,
    activeAccountId: s.activeAccountId,
    setAccounts: s.setAccounts,
    setSettingsOpen: s.setSettingsOpen,
    updateAccount: s.updateAccount,
    setLockout: s.setLockout,
    clearLockout: s.clearLockout,
    sessionTrades: s.sessionTrades,
    hideAccountName: s.hideAccountName,
    hideBalance: s.hideBalance,
    hideRpnl: s.hideRpnl,
    hideUpnl: s.hideUpnl,
    mllShowDistance: s.mllShowDistance,
    setHideAccountName: s.setHideAccountName,
    setHideBalance: s.setHideBalance,
    setHideRpnl: s.setHideRpnl,
    setHideUpnl: s.setHideUpnl,
    setMllShowDistance: s.setMllShowDistance,
    copyEnabled: s.copyEnabled,
    copyMasterAccountId: s.copyMasterAccountId,
    copyFollowerIds: s.copyFollowerIds,
  })));

  const cur = useCurrencySymbol();

  function getCopyRole(accountId: string): 'master' | 'follower' | null {
    if (!copyEnabled) return null;
    if (accountId === copyMasterAccountId) return 'master';
    if (copyFollowerIds.includes(accountId)) return 'follower';
    return null;
  }

  const { pnl: realizedPnl, fees: realizedFees } = useMemo(() => aggregatePnl(sessionTrades), [sessionTrades]);

  // Clear accounts on disconnect (accounts are loaded by SettingsModal on connect
  // and by App on page refresh via getStatus + searchAccounts)
  // A failing broker keeps its accounts, so the selected one is still there when it returns
  const comingBack = useStore((s) => s.connections.some((c) => isComingBack(c.status)));
  useEffect(() => {
    if (!connected && !comingBack) useStore.getState().setAccounts([]);
  }, [connected, comingBack]);


  // Live balance updates via SignalR
  useEffect(() => {
    if (!connected) return;
    const handler = (account: RealtimeAccount) => {
      updateAccount({ id: account.id, balance: account.balance });
    };
    realtimeService.onAccount(handler);
    return () => { realtimeService.offAccount(handler); };
  }, [connected, updateAccount]);

  const activeAccount = accounts.find((a) => a.id === activeAccountId);
  // A testnet account shows its exchange's logo
  const activeBroker = activeAccount && groupByBroker([activeAccount])[0]?.broker;
  const privacyOn = hideAccountName;
  const missingBroker = useMissingBroker();
  // The selected account's connection, or any listed one, may have dropped
  const connections = useStore((s) => s.connections);
  const loaded = useStore((s) => s.connectionsLoaded);
  const downLink = (account: (typeof accounts)[number] | undefined) => (loaded ? downAccountLink(connections, account) : null);
  const activeDown = downLink(activeAccount);
  const reconnectLink = activeDown ?? missingBroker;
  // Figures of a dropped connection are the last known ones
  const stale = activeDown ? 'opacity-40' : '';
  // No account on the chart's broker: the selector says which one is missing
  const chartContract = useStore((s) => followedContract(selectActiveContract(s), s.orderContract));
  const accountSwitches = useStore((s) => s.accountSwitches);
  const [glowed, setGlowed] = useState(accountSwitches);
  const linkAccountChart = useStore((s) => s.linkAccountChart);
  const setLinkAccountChart = useStore((s) => s.setLinkAccountChart);
  const openElsewhere = useOpenElsewhere();
  const [acctOpen, setAcctOpen] = useState(false);
  const acctRef = useRef<HTMLDivElement>(null);
  const closeAcctDropdown = useCallback(() => setAcctOpen(false), []);
  useClickOutside(acctRef, acctOpen, closeAcctDropdown);

  // Latency ping (every 5s when connected)
  const [latency, setLatency] = useState<number | null>(null);
  useEffect(() => {
    setLatency(null); // another account may be another broker
    if (!connected) return;
    let cancelled = false;
    const measure = async () => {
      const ms = await realtimeService.ping();
      if (!cancelled && ms >= 0) setLatency(ms);
    };
    measure();
    const id = setInterval(measure, 5000);
    // A broker's socket may still be opening: look again shortly
    const first = setTimeout(measure, 1000);
    return () => { cancelled = true; clearInterval(id); clearTimeout(first); };
  }, [connected, activeAccountId, chartContract?.id]);

  // Monitor collector — start when connected, stop on disconnect
  useEffect(() => {
    if (connected) {
      metricCollector.start();
    } else {
      metricCollector.stop();
    }
    return () => { metricCollector.stop(); };
  }, [connected]);

  // Sync lockout state from exchange on connect / account switch
  useEffect(() => {
    if (!connected || !activeAccountId) return;
    api.get(`/lockout/active/${activeAccountId}`)
      .then((res) => {
        const { expiryMs } = res.data as { expiryMs: number | null };
        if (expiryMs && expiryMs > Date.now()) {
          setLockout(activeAccountId, expiryMs);
        } else {
          clearLockout(activeAccountId);
        }
      })
      .catch(() => { /* non-fatal — exchange may not be ProjectX */ });
  }, [connected, activeAccountId, setLockout, clearLockout]);

  // Monitor panel
  const [monitorOpen, setMonitorOpen] = useState(false);
  const latencyRef = useRef<HTMLDivElement>(null);

  const monitorSnapshot = useSyncExternalStore(
    (cb) => metricCollector.subscribe(cb),
    () => metricCollector.getSnapshot(),
  );

  const worstState: NodeState = monitorSnapshot.worstState ?? 'normal';
  const monitorDotColor = worstState === 'frozen' ? 'var(--color-sell)' : worstState === 'degraded' ? 'var(--color-warning)' : 'var(--color-buy)';

  const unrealizedPnl = useAccountUpnl();
  const awaitingBroker = useAwaitingBroker();

  return (
    <header className="h-10 bg-(--color-panel) border-b border-(--color-border) shrink-0" style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center' }}>
      {/* Left — account selector + privacy toggle */}
      <div className="flex items-center gap-2" style={{ marginLeft: '16px' }}>
        {accounts.length > 0 ? (
          <div ref={acctRef} className="relative">
            <button
              onClick={() => setAcctOpen((o) => !o)}
              className="group/acct flex items-center gap-1.5 rounded-md text-xs text-(--color-text) font-medium hover:bg-(--color-surface) transition-colors cursor-pointer"
              style={{ padding: '6px 10px' }}
            >
              {activeBroker && <SymbolLogo src={activeBroker.logo} label={activeBroker.label} size={16} round={false} />}
              <span style={{ display: 'inline-flex', gap: 4, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {!activeAccount ? (
                  <span className="text-(--color-text)">
                    {chartContract ? `No ${brokerForContract(String(chartContract.id)).label} account` : 'No account'}
                  </span>
                ) : (() => { const { label, id, type } = formatAccountName(activeAccount.name); return (<>
                  <span style={{ color: accountTypeColor(type) }}>{label}</span>
                  {id && <span style={{ transition: 'opacity var(--transition-normal) ease, filter var(--transition-normal) ease', opacity: privacyOn ? 0.4 : 1, filter: privacyOn ? 'blur(5px)' : 'none', userSelect: privacyOn ? 'none' : 'auto' }}>- {id}</span>}
                </>); })()}
              </span>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => { e.stopPropagation(); setHideAccountName(!hideAccountName); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setHideAccountName(!hideAccountName); } }}
                className="text-(--color-text-muted) hover:text-white transition-opacity p-0.5 rounded opacity-0 group-hover/acct:opacity-100 focus:opacity-100 inline-flex items-center"
                title={privacyOn ? 'Show full account info' : 'Hide account info'}
              >
                {privacyOn ? <EyeOffIcon /> : <EyeIcon />}
              </span>
              {activeDown && <DownDot />}
              {activeAccount?.ineligible && (
                <span className="text-xs font-semibold" style={{ color: 'var(--color-sell)', marginLeft: 8 }}>Blown</span>
              )}
              {activeAccount && getCopyRole(activeAccount.id) && (
                <span
                  className={`text-xs font-semibold flex items-center gap-1 ${
                    getCopyRole(activeAccount.id) === 'master' ? 'text-(--color-role-master)' : 'text-(--color-role-follower)'
                  }`}
                  style={{ marginLeft: 16 }}
                >
                  {getCopyRole(activeAccount.id) === 'master' ? 'Master' : 'Follower'}
                  {getCopyRole(activeAccount.id) === 'follower' && <FollowIcon />}
                </span>
              )}
              {!linkAccountChart && (
                <span className="inline-flex text-(--color-text-medium)" title="Account and chart are not linked">
                  <UnlinkIcon />
                </span>
              )}
              <ChevronDown />
            </button>
            {accountSwitches !== glowed && (
              <div
                key={accountSwitches}
                onAnimationEnd={() => setGlowed(accountSwitches)}
                className="absolute inset-0 rounded-md pointer-events-none animate-panel-glow"
                style={{ '--glow-size': '14px' } as React.CSSProperties}
              />
            )}
            {acctOpen && (
              <Dropdown className="animate-dropdown-in" style={{ padding: '4px 5px', whiteSpace: 'nowrap', display: 'grid', gridTemplateColumns: '1fr auto', columnGap: 20 }}>
                {groupByBroker(accounts).map(({ broker, items }, index) => (
                  <Fragment key={broker.id}>
                    <BrokerHeading
                      broker={broker}
                      size={16}
                      className={`text-xs ${index > 0 ? 'border-t border-(--color-border)' : ''}`}
                      style={{ gridColumn: '1 / -1', padding: '8px 10px 4px', marginTop: index > 0 ? 4 : 0 }}
                    />
                    {items.map((a) => {
                      const active = a.id === activeAccountId;
                      const role = getCopyRole(a.id);
                      const { label, id, type } = formatAccountName(a.name);
                      const exposure = openElsewhere.get(a.id);
                      const open = exposure && exposureText(exposure);
                      return (
                        <button
                          key={a.id}
                          onClick={active ? undefined : () => { void selectAccount(a.id); setAcctOpen(false); }}
                          className={`${active ? 'cursor-default' : ''} text-left text-xs font-medium transition-colors rounded-lg flex items-center gap-3 ${optionState(active)} ${
                            active ? '' : 'text-(--color-text)'
                          }`}
                          // Left padding lines the name up with the exchange name above it
                          style={{ padding: '7px 10px 7px 34px', gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'subgrid' }}
                        >
                          <span>
                            <span style={{ color: accountTypeColor(type) }}>{label}</span>
                            {id && <span style={{ transition: 'opacity var(--transition-normal) ease, filter var(--transition-normal) ease', opacity: privacyOn ? 0.4 : 1, filter: privacyOn ? 'blur(5px)' : 'none', userSelect: privacyOn ? 'none' : 'auto' }}> - {id}</span>}
                          </span>
                          <span className="flex items-center gap-2" style={{ marginLeft: 16 }}>
                            {open && (
                              <span className="text-xs text-(--color-warning)" title={open.title}>{open.label}</span>
                            )}
                            {getBroker(a.exchange)?.testnetOf &&<TestnetTag className="-my-1" name={getBroker(a.exchange)?.testnetName} />}
                            {downLink(a) && <DownDot />}
                            {a.ineligible && (
                              <span className="text-xs font-semibold" style={{ color: 'var(--color-sell)' }}>Blown</span>
                            )}
                            {role && (
                              <span
                                className={`text-xs font-semibold flex items-center gap-1 ${
                                  role === 'master' ? 'text-(--color-role-master)' : 'text-(--color-role-follower)'
                                }`}
                              >
                                {role === 'master' ? 'Master' : 'Follower'}
                                {role === 'follower' && <FollowIcon />}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </Fragment>
                ))}
                <div
                  className="border-t border-(--color-border)"
                  style={{ gridColumn: '1 / -1', marginTop: 4, padding: 10 }}
                  title="Account and chart switch brokers together"
                >
                  <Toggle value={linkAccountChart} onChange={setLinkAccountChart} label="Link account and chart" className="text-xs!" />
                </div>
              </Dropdown>
            )}
          </div>
        ) : !awaitingBroker && (
          <span className="text-xs text-(--color-text-dim)">No accounts</span>
        )}
        {reconnectLink && (
          <Button
            variant="toolbar"
            disabled={reconnectLink.status === 'connecting'}
            onClick={() => (reconnectLink.connection ? reconnect(reconnectLink.connection) : openConnectionSettings())}
          >
            {reconnectLink.status === 'connecting' ? 'Connecting…' : `${reconnectLink.connection ? 'Reconnect' : 'Connect'} ${reconnectLink.broker.label}`}
          </Button>
        )}
        {activeAccount && (
          <>
            <span
              className={`text-xs text-(--color-text) cursor-pointer select-none transition-colors hover:text-(--color-text-bright) ${stale}`}
              onClick={() => setHideBalance(!hideBalance)}
              title={hideBalance ? 'Show balance' : 'Hide balance'}
              style={{ marginLeft: 64 }}
            >
              Balance: <span className="text-(--color-text-muted)" style={{ display: 'inline-block', transition: 'opacity var(--transition-normal) ease, filter var(--transition-normal) ease', opacity: hideBalance ? 0.4 : 1, filter: hideBalance ? 'blur(5px)' : 'none', userSelect: hideBalance ? 'none' : 'auto' }}>
                {cur}{((activeAccount.balance ?? 0) + unrealizedPnl).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </span>
            {activeAccount.maximumLoss != null && (() => {
              const mll = activeAccount.maximumLoss;
              const liveEquity = (activeAccount.balance ?? 0) + unrealizedPnl;
              const distance = liveEquity - mll;
              const value = mllShowDistance ? distance : mll;
              const danger = mllShowDistance && distance <= 0;
              return (
                <span
                  className="text-xs text-(--color-text) cursor-pointer select-none transition-colors hover:text-(--color-text-bright)"
                  onClick={() => setMllShowDistance(!mllShowDistance)}
                  title={mllShowDistance ? `MLL floor: ${cur}${mll.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} — click to show floor` : `Distance to MLL: ${cur}${distance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} — click to show distance`}
                >
                  MLL: <span
                    className={danger ? 'text-(--color-sell)' : 'text-(--color-text-muted)'}
                    style={{ display: 'inline-block', transition: 'opacity var(--transition-normal) ease, filter var(--transition-normal) ease', opacity: hideBalance ? 0.4 : 1, filter: hideBalance ? 'blur(5px)' : 'none', userSelect: hideBalance ? 'none' : 'auto' }}
                  >
                    {value < 0 ? '-' : ''}{cur}{Math.abs(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </span>
              );
            })()}
          </>
        )}
      </div>

      {/* Centre — RP&L / UP&L (no LockoutButton — keeps metrics pinned to center) */}
      {activeAccount ? (
        <div className={`flex items-center gap-3 justify-center ${stale}`}>
          <span
            className="text-xs text-(--color-text) cursor-pointer select-none transition-colors hover:text-(--color-text-bright)"
            onClick={() => setHideRpnl(!hideRpnl)}
            title={hideRpnl ? 'Show RP&L' : 'Hide RP&L'}
          >
            RP&L: {(() => { const net = realizedPnl - realizedFees; return (
              <span className={getPnlColorClass(net)} style={{ display: 'inline-block', transition: 'opacity var(--transition-normal) ease, filter var(--transition-normal) ease', opacity: hideRpnl ? 0.4 : 1, filter: hideRpnl ? 'blur(5px)' : 'none', userSelect: hideRpnl ? 'none' : 'auto' }}>
                {net > 0 ? '+' : ''}{net.toFixed(2)} {cur}
              </span>
            ); })()}
          </span>
          <span
            className="text-xs text-(--color-text) cursor-pointer select-none transition-colors hover:text-(--color-text-bright)"
            onClick={() => setHideUpnl(!hideUpnl)}
            title={hideUpnl ? 'Show UP&L' : 'Hide UP&L'}
          >
            UP&L: <span className={getPnlColorClass(unrealizedPnl)} style={{ display: 'inline-block', transition: 'opacity var(--transition-normal) ease, filter var(--transition-normal) ease', opacity: hideUpnl ? 0.4 : 1, filter: hideUpnl ? 'blur(5px)' : 'none', userSelect: hideUpnl ? 'none' : 'auto' }}>
              {unrealizedPnl > 0 ? '+' : ''}{unrealizedPnl.toFixed(2)} {cur}
            </span>
          </span>
        </div>
      ) : <div />}

      {/* Right — lockout (left-anchored) + status + settings (right-anchored) */}
      <div className="flex items-center" style={{ marginRight: '16px', paddingLeft: 12 }}>
        {activeAccount && <div style={{ marginRight: 12 }}><LockoutButton /></div>}
        <div className="flex-1" />
        <div className="flex items-center gap-3">
        {/* Connection status pill */}
        <ConnectionStatus />

        {/* Latency + monitor entry point */}
        {(connected || awaitingBroker) && (
          <div
            ref={latencyRef}
            onClick={() => setMonitorOpen((o) => !o)}
            // Keeps its place while the connection is restored
            className={`flex items-center gap-1 cursor-pointer rounded ${connected ? '' : 'invisible'}`}
            style={{ padding: '3px 5px', transition: 'background var(--transition-fast)' }}
            title="Open system monitor"
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: monitorDotColor, transition: 'background-color 0.5s' }}
            />
            <span className="text-xs" style={{
              color: latency === null ? 'var(--color-text)' : latency < 50 ? 'var(--color-buy)' : latency < 150 ? 'var(--color-warning)' : 'var(--color-sell)',
            }}>
              {latency === null ? '– ms' : `${latency}ms`}
            </span>
            {worstState !== 'normal' && (
              <span style={{ fontSize: 10, color: 'var(--color-warning)', marginLeft: 1 }}>⚠</span>
            )}
          </div>
        )}
        {monitorOpen && connected && (
          <MonitorPanel
            anchorRef={latencyRef}
            onClose={() => setMonitorOpen(false)}
          />
        )}

        {/* App account (sign in / user menu) */}
        <AccountMenu className="text-(--color-text-muted) hover:text-white transition-colors p-1 rounded flex items-center" />

        {/* Settings icon */}
        <button
          onClick={() => setSettingsOpen(true)}
          className="text-(--color-text-muted) hover:text-white transition-colors p-1 rounded"
          title="API Settings"
        >
          <SettingsIcon />
        </button>
        </div>
      </div>
    </header>
  );
}
