import { useState, useEffect, useRef } from 'react';
import { RADIUS, SHADOW } from '../../constants/layout';
import { Modal } from './Modal';
import { SearchIcon } from '../icons/SearchIcon';
import { OPTION_SELECTED_BG, OPTION_HOVER } from '../../constants/styles';

export interface SymbolItem {
  key: string;
  name: string;
  exchange: string;
  description?: string;
}

interface Props {
  items: SymbolItem[];
  selectedKey?: string;
  onSelect: (item: SymbolItem) => void;
  onClose: () => void;
  emptyMessage?: string;
}

export function SymbolPickerModal({ items, selectedKey, onSelect, onClose, emptyMessage }: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  const filtered = query.trim()
    ? items.filter((i) =>
        i.name.toLowerCase().includes(query.toLowerCase()) ||
        i.exchange.toLowerCase().includes(query.toLowerCase()),
      )
    : items;

  return (
    <Modal
      title="Symbol search"
      onClose={onClose}
      className="bg-(--color-surface) border border-(--color-border) rounded-xl flex flex-col"
      style={{ boxShadow: SHADOW.XL, width: 620, maxHeight: '90vh', minHeight: 360 }}
    >
      {/* Search */}
      <div style={{ padding: '12px 20px' }}>
        <div
          className="flex items-center gap-2 bg-(--color-input) border border-(--color-border) focus-within:border-(--color-text-dim) transition-colors"
          style={{ padding: '8px 12px', borderRadius: RADIUS.XL }}
        >
          <SearchIcon className="text-(--color-text-muted)" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol..."
            className="bg-transparent border-none text-sm flex-1 focus:outline-none placeholder-(--color-text-muted)"
            style={{ color: 'var(--color-text)' }}
          />
        </div>
      </div>

      <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: '0 5%' }} />

      {/* List */}
      <div className="overflow-y-auto scrollbar-thin" style={{ flex: 1, padding: '6px 12px 10px' }}>
        {filtered.length === 0 && (
          <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">
            {query ? 'No results' : (emptyMessage ?? 'No symbols available')}
          </div>
        )}
        {filtered.map((item) => {
          const active = item.key === selectedKey;
          return (
            <div
              key={item.key}
              className={`flex items-center transition-colors cursor-pointer ${active ? OPTION_SELECTED_BG : OPTION_HOVER}`}
              style={{ padding: '10px 12px', borderRadius: RADIUS.LG }}
              onClick={() => { onSelect(item); onClose(); }}
            >
              <div className="flex-1 min-w-0">
                <div className={`text-sm font-medium ${active ? 'text-(--color-warning)' : 'text-(--color-text)'}`}>
                  {item.name}
                </div>
                {item.description && (
                  <div className="text-xs text-(--color-text-muted) truncate">{item.description}</div>
                )}
              </div>
              <div className="text-xs text-(--color-text-muted)" style={{ marginLeft: 12, flexShrink: 0 }}>
                {item.exchange}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
