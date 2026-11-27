import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { StarIcon } from '../icons/StarIcon';
import { PencilIcon } from '../icons/PencilIcon';
import { TrashIcon } from '../icons/TrashIcon';
import { LayoutIcon } from '../icons/LayoutIcon';
import { getLayout } from '../../constants/chartLayouts';
import { INPUT_SURFACE } from '../../constants/styles';
import { summarizeSnapshot } from '../../layoutTemplates/snapshot';
import { deleteTemplate } from '../../layoutTemplates/templateActions';
import { LAYOUT_MODAL_CLASS } from './LayoutNameModal';

interface Props {
  onOpen: (id: string) => void;
  onRename: (id: string) => void;
  onClose: () => void;
}

const ICON_BTN = 'flex items-center justify-center rounded-md text-(--color-text-muted) hover:text-(--color-text) hover:bg-(--color-border) transition-colors';
const ICON_BTN_STYLE: React.CSSProperties = { width: 28, height: 28, padding: 0, border: 'none' };

/** Every saved layout: search, open, set as default, rename, delete. */
export function OpenLayoutModal({ onOpen, onRename, onClose }: Props) {
  const templates = useStore((s) => s.layoutTemplates);
  const activeId = useStore((s) => s.activeLayoutTemplateId);
  const defaultId = useStore((s) => s.defaultLayoutTemplateId);
  const setDefault = useStore((s) => s.setDefaultLayoutTemplate);
  const [query, setQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...templates]
      .map((t) => ({ t, summary: summarizeSnapshot(t.snapshot) }))
      .filter(({ t, summary }) => !q || t.name.toLowerCase().includes(q) || summary.toLowerCase().includes(q))
      .sort((a, b) => a.t.name.localeCompare(b.t.name, undefined, { numeric: true }));
  }, [templates, query]);

  return (
    <Modal onClose={onClose} title="Open layout" className={`${LAYOUT_MODAL_CLASS} w-[520px] max-h-[75vh]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '12px 20px 8px' }}>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search layouts"
          className={INPUT_SURFACE}
          style={{ padding: '8px 12px' }}
        />
      </div>
      <div className="overflow-y-auto" style={{ padding: '4px 12px 12px' }}>
        {rows.length === 0 && (
          <div className="text-center text-(--color-text-muted)" style={{ padding: '24px 0', fontSize: 13 }}>No layouts</div>
        )}
        {rows.map(({ t, summary }) => {
          const isDefault = t.id === defaultId;
          const deleting = confirmDelete === t.id;
          return (
            <div
              key={t.id}
              onClick={() => { if (!deleting) { onOpen(t.id); } }}
              className={`group flex items-center rounded-lg cursor-pointer transition-colors hover:bg-(--color-hover-row) ${t.id === activeId ? 'bg-(--color-hover-row)' : ''}`}
              style={{ padding: '8px 8px 8px 10px', gap: 10 }}
            >
              <span className="text-(--color-text-muted) shrink-0 flex"><LayoutIcon layout={getLayout(t.snapshot.layoutId)} size={18} /></span>
              <div className="flex-1 min-w-0">
                <div className="text-(--color-text) font-medium truncate" style={{ fontSize: 13 }}>{t.name}</div>
                <div className="text-(--color-text-muted) truncate" style={{ fontSize: 12 }}>{summary}</div>
              </div>
              {deleting ? (
                <div className="flex items-center shrink-0" style={{ gap: 6 }} onClick={(e) => e.stopPropagation()}>
                  <Button variant="ghost" onClick={() => setConfirmDelete(null)}>Cancel</Button>
                  <Button variant="filled" tone="danger" onClick={() => { deleteTemplate(t.id); setConfirmDelete(null); }}>Delete</Button>
                </div>
              ) : (
                <div className="flex items-center shrink-0" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    className={`${ICON_BTN} ${isDefault ? 'text-(--color-accent) [&_path]:fill-current' : 'opacity-0 group-hover:opacity-100'}`}
                    style={ICON_BTN_STYLE}
                    title={isDefault ? 'Opens on startup — click to unset' : 'Open this layout on startup'}
                    onClick={() => setDefault(isDefault ? null : t.id)}
                  >
                    <StarIcon size={15} />
                  </Button>
                  <Button variant="ghost" className={`${ICON_BTN} opacity-0 group-hover:opacity-100`} style={ICON_BTN_STYLE} title="Rename" onClick={() => onRename(t.id)}>
                    <PencilIcon size={15} />
                  </Button>
                  <Button variant="ghost" className={`${ICON_BTN} opacity-0 group-hover:opacity-100 hover:text-(--color-error)`} style={ICON_BTN_STYLE} title="Delete" onClick={() => setConfirmDelete(t.id)}>
                    <TrashIcon size={15} />
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
