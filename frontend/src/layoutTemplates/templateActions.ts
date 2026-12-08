import { useStore } from '../store/useStore';
import type { LayoutTemplate } from '../store/slices/layoutTemplatesSlice';
import { layoutTemplateService, type RemoteTemplate } from '../services/layoutTemplateService';
import { LAYOUT_SYNC_DEFAULTS, newPane } from '../store/slices/chartPanesSlice';
import { SINGLE_LAYOUT_ID } from '../constants/chartLayouts';
import { selectActivePane } from '../store/chartSelectors';
import {
  TEMPLATE_SCHEMA_VERSION, captureSnapshot, isRollingContract, resolveFrontMonths,
  snapshotsEqual, upgradeSnapshot, type LayoutSnapshot,
} from './snapshot';

// ---------------------------------------------------------------------------
// Everything that changes templates: keeps the store, the charts and the
// account (signed-in users) in step. Guests' templates stay in the browser.
// ---------------------------------------------------------------------------

const get = () => useStore.getState();
const signedIn = () => get().user !== null;

function reportError(title: string, err: unknown) {
  get().addToast({ kind: 'error', title, detail: err instanceof Error ? err.message : String(err), duration: null });
}

function pushRemote(t: LayoutTemplate) {
  if (!signedIn()) return;
  layoutTemplateService.save(t).catch((err) => reportError(`Couldn't save "${t.name}" to your account`, err));
}

function newId(): string {
  return crypto.randomUUID();
}

/** Server/cached template → current shape. */
export function upgradeTemplate(raw: RemoteTemplate | LayoutTemplate): LayoutTemplate {
  return {
    ...raw,
    snapshot: upgradeSnapshot(raw.snapshot, raw.schemaVersion ?? 1),
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    shareToken: raw.shareToken ?? null,
  };
}

export function getActiveTemplate(): LayoutTemplate | null {
  const s = get();
  return s.layoutTemplates.find((t) => t.id === s.activeLayoutTemplateId) ?? null;
}

export function isActiveModified(): boolean {
  const active = getActiveTemplate();
  return !!active && !snapshotsEqual(captureSnapshot(get()), active.snapshot);
}

/** Unique "Layout N" name. */
export function nextDefaultName(): string {
  const names = new Set(get().layoutTemplates.map((t) => t.name));
  let n = 1;
  while (names.has(`Layout ${n}`)) n++;
  return `Layout ${n}`;
}

// ---------------------------------------------------------------------------
// Applying to the charts
// ---------------------------------------------------------------------------

/** Puts a snapshot on screen. Futures roll to the current front month afterwards. */
export function applySnapshot(snapshot: LayoutSnapshot, opts: { dropFutures?: boolean } = {}): void {
  const panes = opts.dropFutures
    ? snapshot.chartPanes.map((p) => (isRollingContract(p.contract) ? { ...p, contract: null } : p))
    : snapshot.chartPanes;
  useStore.setState((s) => ({
    layoutId: snapshot.layoutId,
    chartPanes: panes,
    layoutSizes: { ...s.layoutSizes, [snapshot.layoutId]: snapshot.splitSizes },
    layoutSync: snapshot.layoutSync,
    chartSettings: snapshot.chartSettings,
    selectedChart: 0,
  }));
}

/**
 * Rolls the on-screen futures to their front month. When the charts still show `templateId`,
 * the template is updated too so it doesn't read as "modified" just because a contract expired.
 */
async function rollFrontMonths(templateId: string | null): Promise<void> {
  const before = get().chartPanes;
  const resolved = await resolveFrontMonths(before);
  if (resolved === before || resolved.every((p, i) => p === before[i])) return;
  const s = get();
  if (s.chartPanes !== before) return; // user changed something meanwhile — leave it
  const wasClean = templateId !== null && s.activeLayoutTemplateId === templateId && !isActiveModified();
  useStore.setState({ chartPanes: resolved });
  if (wasClean) {
    const t = getActiveTemplate();
    if (t) {
      const updated = { ...t, snapshot: captureSnapshot(get()), updatedAt: Date.now() };
      get().upsertLayoutTemplate(updated);
      pushRemote(updated);
    }
  }
}

// ---------------------------------------------------------------------------
// Template operations
// ---------------------------------------------------------------------------

export function openTemplate(id: string): void {
  const t = get().layoutTemplates.find((x) => x.id === id);
  if (!t) return;
  applySnapshot(t.snapshot);
  const used = { ...t, lastUsedAt: Date.now() };
  get().upsertLayoutTemplate(used);
  get().setActiveLayoutTemplate(id);
  pushRemote(used);
  void rollFrontMonths(id);
}

function addTemplate(name: string, snapshot: LayoutSnapshot): LayoutTemplate {
  const now = Date.now();
  const t: LayoutTemplate = {
    id: newId(),
    name: name.trim() || nextDefaultName(),
    snapshot,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    lastUsedAt: now,
    shareToken: null,
  };
  get().upsertLayoutTemplate(t);
  get().setActiveLayoutTemplate(t.id);
  pushRemote(t);
  return t;
}

/** Saves what's on screen as a new template and makes it the active one. */
export function saveAsNewTemplate(name: string): LayoutTemplate {
  return addTemplate(name, captureSnapshot(get()));
}

/** A fresh single-chart layout on the selected chart's instrument + timeframe. */
export function createBlankTemplate(name: string): LayoutTemplate {
  const s = get();
  const active = selectActivePane(s);
  const snapshot: LayoutSnapshot = {
    layoutId: SINGLE_LAYOUT_ID,
    chartPanes: [newPane({ contract: active.contract, timeframe: active.timeframe })],
    splitSizes: {},
    layoutSync: LAYOUT_SYNC_DEFAULTS,
    chartSettings: s.chartSettings,
  };
  applySnapshot(snapshot);
  return addTemplate(name, snapshot);
}

/** Saves the charts into the active template (or a new one when none is active). */
export function saveActiveTemplate(): void {
  const t = getActiveTemplate();
  if (!t) {
    saveAsNewTemplate(nextDefaultName());
    return;
  }
  const updated: LayoutTemplate = { ...t, snapshot: captureSnapshot(get()), schemaVersion: TEMPLATE_SCHEMA_VERSION, updatedAt: Date.now() };
  get().upsertLayoutTemplate(updated);
  pushRemote(updated);
}

export function renameTemplate(id: string, name: string): void {
  const t = get().layoutTemplates.find((x) => x.id === id);
  const trimmed = name.trim();
  if (!t || !trimmed || trimmed === t.name) return;
  const updated = { ...t, name: trimmed, updatedAt: Date.now() };
  get().upsertLayoutTemplate(updated);
  pushRemote(updated);
}

export function deleteTemplate(id: string): void {
  get().removeLayoutTemplate(id);
  if (signedIn()) layoutTemplateService.remove(id).catch((err) => reportError("Couldn't delete the layout", err));
}

// ---------------------------------------------------------------------------
// Sharing (signed-in only)
// ---------------------------------------------------------------------------

export function shareUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}?layout=${encodeURIComponent(token)}`;
}

/** Turns sharing on, or refreshes the shared copy to the template's saved version. */
export async function shareTemplate(id: string): Promise<string | null> {
  const t = get().layoutTemplates.find((x) => x.id === id);
  if (!t || !signedIn()) return null;
  try {
    await layoutTemplateService.save(t); // the link copies the server's saved version
    const token = await layoutTemplateService.share(id);
    get().upsertLayoutTemplate({ ...t, shareToken: token });
    return token;
  } catch (err) {
    reportError("Couldn't share the layout", err);
    return null;
  }
}

export async function unshareTemplate(id: string): Promise<void> {
  const t = get().layoutTemplates.find((x) => x.id === id);
  if (!t) return;
  try {
    await layoutTemplateService.unshare(id);
    get().upsertLayoutTemplate({ ...t, shareToken: null });
  } catch (err) {
    reportError("Couldn't stop sharing the layout", err);
  }
}

/** Opens a layout someone shared without saving it (no active template afterwards). */
export function viewSharedSnapshot(snapshot: LayoutSnapshot): void {
  applySnapshot(snapshot, { dropFutures: !get().connected });
  get().setActiveLayoutTemplate(null);
  void rollFrontMonths(null);
}

/** Saves a shared layout as the user's own template and opens it. */
export function copySharedSnapshot(name: string, snapshot: LayoutSnapshot): void {
  const t = addTemplate(name, snapshot);
  applySnapshot(snapshot, { dropFutures: !get().connected });
  void rollFrontMonths(t.id);
}
