import { useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { marketDataService, type WatchlistImportResult } from '../../services/marketDataService';
import { INPUT_SURFACE, SECTION_LABEL } from '../../constants/styles';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';

import { DIALOG_PANEL_CLASS as MODAL_CLASS } from '../shared/NameModal';

const FALLBACK_LIST_NAME = 'Imported list';

interface Outcome {
  result: WatchlistImportResult;
  listName: string;
}

function errorMessage(err: unknown): string {
  const data = (err as { response?: { data?: { errorMessage?: string } } })?.response?.data;
  return data?.errorMessage ?? 'Import failed. Try again.';
}

function SymbolList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div className={SECTION_LABEL} style={{ marginBottom: 6 }}>{title}</div>
      <div className="text-xs text-(--color-text-muted) overflow-y-auto scrollbar-thin" style={{ maxHeight: 140, lineHeight: 1.7 }}>
        {items.map((s) => <div key={s}>{s}</div>)}
      </div>
    </div>
  );
}

/** Imports a TradingView watchlist (share link or exported .txt) as a new list and switches to it. */
export function WatchlistImportModal({ onClose }: { onClose: () => void }) {
  const createWatchlist = useStore((s) => s.createWatchlist);
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /** `fileName` names the list for uploads; share links carry their own name. */
  async function runImport(text: string, fileName?: string) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await marketDataService.importTradingViewWatchlist(text.trim());
      if (result.imported.length === 0) {
        setError(`None of the ${result.skipped.length} symbols are available here.`);
        return;
      }
      const listName = result.name || fileName?.replace(/\.[^.]+$/, '') || FALLBACK_LIST_NAME;
      createWatchlist(listName, result.imported.map((i) => i.contract));
      setOutcome({ result, listName });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await runImport(await file.text(), file.name);
  }

  if (outcome) {
    const { result, listName } = outcome;
    const count = result.imported.length;
    const swapped = result.imported
      .filter((i) => i.substituted)
      .map((i) => `${i.source} → ${i.contract.exchangeLabel} ${i.contract.name}`);
    return (
      <Modal onClose={onClose} title="Watchlist imported" className={`${MODAL_CLASS} w-[400px]`} headerStyle={{ padding: '12px 20px' }}>
        <div style={{ padding: '16px 20px 20px' }}>
          <div className="text-sm text-(--color-text)">
            Created <b>{listName}</b> with {count} symbol{count === 1 ? '' : 's'}
          </div>
          <SymbolList title="Taken from another exchange" items={swapped} />
          <SymbolList title="Not available (skipped)" items={result.skipped} />
          <div className="flex justify-end" style={{ marginTop: 16 }}>
            <Button variant="filled" onClick={onClose}>Done</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} title="Import list from TradingView" className={`${MODAL_CLASS} w-[400px]`} headerStyle={{ padding: '12px 20px' }}>
      <form onSubmit={(e) => { e.preventDefault(); void runImport(source); }} style={{ padding: '16px 20px 20px' }}>
        <div className="text-xs text-(--color-text-muted)" style={{ marginBottom: 10, lineHeight: 1.5 }}>
          Paste a shared watchlist link, or upload the .txt file from TradingView's "Export list". It's added as a new list.
        </div>
        <input
          autoFocus
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="https://www.tradingview.com/watchlists/…"
          className={INPUT_SURFACE}
          style={{ padding: '8px 12px' }}
          disabled={busy}
        />
        {error && <div className="text-xs text-(--color-error)" style={{ marginTop: 8 }}>{error}</div>}
        <input ref={fileRef} type="file" accept=".txt,text/plain" className="hidden" onChange={onFile} />
        <div className="flex items-center" style={{ gap: 8, marginTop: 16 }}>
          <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>Upload .txt</Button>
          <div className="flex-1" />
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="filled" disabled={busy || !source.trim()}>{busy ? 'Importing…' : 'Import'}</Button>
        </div>
      </form>
    </Modal>
  );
}
