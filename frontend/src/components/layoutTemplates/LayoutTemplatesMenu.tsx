import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import { useClickOutside } from '../../hooks/useClickOutside';
import { Dropdown } from '../shared/Dropdown';
import { Button } from '../shared/Button';
import { MenuItem } from '../shared/MenuItem';
import { Toggle } from '../shared/Toggle';
import { ChevronDown } from '../icons/ChevronDown';
import { PlusIcon } from '../icons/PlusIcon';
import { SaveIcon } from '../icons/SaveIcon';
import { CopyIcon } from '../icons/CopyIcon';
import { PencilIcon } from '../icons/PencilIcon';
import { DownloadIcon } from '../icons/DownloadIcon';
import { FolderIcon } from '../icons/FolderIcon';
import { RefreshIcon } from '../icons/RefreshIcon';
import { SECTION_LABEL, SELECTED_TEXT } from '../../constants/styles';
import { formatKeyCombo, getEffectiveShortcuts, matchesShortcut } from '../../constants/shortcuts';
import { captureSnapshot, snapshotsEqual, summarizeSnapshot } from '../../layoutTemplates/snapshot';
import {
  createBlankTemplate, isActiveModified, nextDefaultName, openTemplate, renameTemplate, saveActiveTemplate,
  saveAsNewTemplate, shareTemplate, shareUrl, unshareTemplate,
} from '../../layoutTemplates/templateActions';
import { downloadChartData } from '../../layoutTemplates/downloadChartData';
import { NameModal } from '../shared/NameModal';
import { isTyping } from '../../utils/dom';
import { OpenLayoutModal } from './OpenLayoutModal';
import { UnsavedChangesModal } from './UnsavedChangesModal';
import { ShareLinkRow } from './ShareLinkRow';
import { useFlash } from '../../hooks/useFlash';

const RECENT_COUNT = 5;

type NameDialog = { kind: 'new' | 'copy' | 'saveAs' } | { kind: 'rename'; id: string };

/** True when the charts differ from the active template's saved version. */
function useActiveModified(): boolean {
  const parts = useStore(useShallow((s) => ({
    layoutId: s.layoutId,
    chartPanes: s.chartPanes,
    layoutSizes: s.layoutSizes,
    layoutSync: s.layoutSync,
    chartSettings: s.chartSettings,
    active: s.layoutTemplates.find((t) => t.id === s.activeLayoutTemplateId),
  })));
  return useMemo(
    () => !!parts.active && !snapshotsEqual(captureSnapshot(parts), parts.active.snapshot),
    [parts],
  );
}

/** Toolbar button + menu for saved layout templates (next to the layout picker). */
export function LayoutTemplatesMenu() {
  const templates = useStore((s) => s.layoutTemplates);
  const activeId = useStore((s) => s.activeLayoutTemplateId);
  const autosave = useStore((s) => s.layoutAutosave);
  const setAutosave = useStore((s) => s.setLayoutAutosave);
  const customShortcuts = useStore((s) => s.customShortcuts);
  const addToast = useStore((s) => s.addToast);
  const changed = useActiveModified();
  // While a page load is restoring, the charts aren't settled yet: nothing to call unsaved
  const restoring = useStore((s) => s.restoringSession);
  const modified = changed && !restoring;

  const [open, setOpen] = useState(false);
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null);
  const [openDialog, setOpenDialog] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [copyRequest, setCopyRequest] = useState(0);
  const [shareUpdated, flashShareUpdated] = useFlash();
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  const active = templates.find((t) => t.id === activeId) ?? null;
  const shortcuts = getEffectiveShortcuts(customShortcuts);
  const recent = useMemo(
    () => [...templates].sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, RECENT_COUNT),
    [templates],
  );

  /** Runs `action` after dealing with unsaved changes on the current layout. */
  function leaveCurrent(action: () => void) {
    setOpen(false);
    if (!isActiveModified()) { action(); return; }
    if (useStore.getState().layoutAutosave) { saveActiveTemplate(); action(); return; }
    setPending(() => action);
  }

  function save() {
    setOpen(false);
    if (active) saveActiveTemplate();
    else setNameDialog({ kind: 'saveAs' });
  }

  async function toggleShare(on: boolean) {
    if (!active) return;
    if (!on) { await unshareTemplate(active.id); return; }
    const token = await shareTemplate(active.id);
    if (token) setCopyRequest((n) => n + 1); // the link row copies it and shows "Copied"
  }

  async function refreshShare() {
    if (!active) return;
    const token = await shareTemplate(active.id);
    if (token) flashShareUpdated();
  }

  function download() {
    setOpen(false);
    const n = downloadChartData();
    if (n === 0) addToast({ kind: 'warning', title: 'No chart data loaded yet', duration: 3000 });
  }

  // Keyboard: save + open
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (matchesShortcut(e, shortcuts['layout.save'])) {
        e.preventDefault();
        save();
      } else if (!isTyping(e.target) && matchesShortcut(e, shortcuts['layout.open'])) {
        e.preventDefault();
        setOpen(false);
        setOpenDialog(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const label = active?.name ?? 'Unsaved layout';

  return (
    <div ref={ref} className="relative self-stretch flex items-center">
      <Button
        variant="ghost"
        onClick={() => setOpen((o) => !o)}
        className="h-full"
        style={{ border: 'none', padding: '0 10px', gap: 6, color: 'var(--color-text)', background: open ? 'var(--color-border)' : undefined }}
        title={modified ? `${label} — unsaved changes` : label}
      >
        <span className="truncate" style={{ maxWidth: 140, fontSize: 13 }}>{label}</span>
        {modified && <span className="rounded-full bg-(--color-accent) shrink-0" style={{ width: 6, height: 6 }} />}
        <ChevronDown size={12} />
      </Button>

      {open && (
        <Dropdown align="right" offset={6} minWidth={280} className="rounded-xl animate-dropdown-in" style={{ padding: '6px 0' }}>
          <MenuItem icon={<SaveIcon />} onClick={save} disabled={!!active && !modified} hint={formatKeyCombo(shortcuts['layout.save'][0])}>
            Save layout
          </MenuItem>
          <div style={{ padding: '8px 16px' }}>
            <Toggle value={autosave} onChange={setAutosave} label={<span style={{ fontSize: 13 }}>Autosave</span>} />
          </div>
          <div style={{ padding: '8px 16px' }} title="Signed-in users with the link can open a read-only copy of the saved version">
            <Toggle
              value={!!active?.shareToken}
              onChange={(v) => { void toggleShare(v); }}
              disabled={!active}
              label={<span style={{ fontSize: 13 }}>Share layout</span>}
            />
          </div>
          <ShareLinkRow url={active?.shareToken ? shareUrl(active.shareToken) : null} copyRequest={copyRequest} />
          {active?.shareToken && (
            <MenuItem
              icon={<RefreshIcon />}
              onClick={() => { void refreshShare(); }}
              hint={<span className={`text-(--color-buy) transition-opacity ${shareUpdated ? 'opacity-100' : 'opacity-0'}`}>Updated ✓</span>}
            >
              Update shared copy
            </MenuItem>
          )}
          <div className="border-t border-(--color-border) my-1" />
          <MenuItem icon={<CopyIcon />} onClick={() => { setOpen(false); setNameDialog({ kind: 'copy' }); }}>Make a copy…</MenuItem>
          <MenuItem icon={<PencilIcon />} disabled={!active} onClick={() => { setOpen(false); if (active) setNameDialog({ kind: 'rename', id: active.id }); }}>Rename…</MenuItem>
          <MenuItem icon={<DownloadIcon />} onClick={download}>Download chart data</MenuItem>
          <div className="border-t border-(--color-border) my-1" />
          <MenuItem icon={<PlusIcon />} onClick={() => leaveCurrent(() => setNameDialog({ kind: 'new' }))}>Create new layout…</MenuItem>

          {recent.length > 0 && (
            <>
              <div className="border-t border-(--color-border) my-1" />
              <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '6px 16px 4px' }}>Recently used</div>
              {recent.map((t) => (
                <MenuItem key={t.id} selected={t.id === activeId} onClick={() => { if (t.id !== activeId) leaveCurrent(() => openTemplate(t.id)); else setOpen(false); }}>
                  <div className={t.id === activeId ? SELECTED_TEXT : ''}>{t.name}</div>
                  <div className="text-(--color-text-muted) font-normal truncate" style={{ fontSize: 12, maxWidth: 300 }}>{summarizeSnapshot(t.snapshot)}</div>
                </MenuItem>
              ))}
            </>
          )}

          <div className="border-t border-(--color-border) my-1" />
          <MenuItem icon={<FolderIcon />} onClick={() => { setOpen(false); setOpenDialog(true); }} hint={formatKeyCombo(shortcuts['layout.open'][0])}>
            Open layout…
          </MenuItem>
        </Dropdown>
      )}

      {nameDialog && (
        <NameModal
          placeholder="Layout name"
          title={{ new: 'Create new layout', copy: 'Make a copy', saveAs: 'Save layout', rename: 'Rename layout' }[nameDialog.kind]}
          confirmLabel={nameDialog.kind === 'rename' ? 'Rename' : nameDialog.kind === 'new' ? 'Create' : 'Save'}
          initialName={
            nameDialog.kind === 'rename'
              ? templates.find((t) => t.id === nameDialog.id)?.name ?? ''
              : nameDialog.kind === 'copy' && active ? `${active.name} copy` : nextDefaultName()
          }
          onSubmit={(name) => {
            if (nameDialog.kind === 'rename') renameTemplate(nameDialog.id, name);
            else if (nameDialog.kind === 'new') createBlankTemplate(name);
            else saveAsNewTemplate(name);
          }}
          onClose={() => setNameDialog(null)}
        />
      )}

      {openDialog && (
        <OpenLayoutModal
          onOpen={(id) => {
            setOpenDialog(false);
            if (id !== activeId) leaveCurrent(() => openTemplate(id));
          }}
          onRename={(id) => setNameDialog({ kind: 'rename', id })}
          onClose={() => setOpenDialog(false)}
        />
      )}

      {pending && active && (
        <UnsavedChangesModal
          name={active.name}
          onSave={() => { saveActiveTemplate(); const run = pending; setPending(null); run(); }}
          onDiscard={() => { const run = pending; setPending(null); run(); }}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
