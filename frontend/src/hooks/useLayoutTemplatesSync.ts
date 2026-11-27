import { useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { layoutTemplateService } from '../services/layoutTemplateService';
import {
  getActiveTemplate, isActiveModified, openTemplate, saveActiveTemplate, saveAsNewTemplate, upgradeTemplate,
} from '../layoutTemplates/templateActions';
import { debugLog } from '../utils/debugLog';

const AUTOSAVE_DELAY_MS = 1500;

/**
 * Loads the layout templates for the signed-in user (or the guest's browser copy) and:
 *  - first run: saves the current charts as "Layout 1", so nobody loses their setup
 *  - guest → sign-in: moves the guest's templates into the account
 *  - startup: opens the default template, if one is set
 *  - autosave: saves the active template shortly after the charts change
 *  - tab refocus: picks up changes made on another device
 */
export function useLayoutTemplatesSync() {
  const identityLoaded = useStore((s) => s.identityLoaded);
  const userId = useStore((s) => s.user?.id ?? null);
  const settingsHydrated = useStore((s) => s.settingsHydrated);
  const loaded = useStore((s) => s.layoutTemplatesLoaded);
  const loadOk = useRef(false);
  const bootstrappedFor = useRef<string | null>(null);

  // Load the list
  useEffect(() => {
    if (!identityLoaded) return;
    const s = useStore.getState();
    s.setLayoutTemplatesLoaded(false);
    loadOk.current = false;

    if (userId === null) {
      // Guest: keep this browser's guest templates; never show a signed-out account's
      const list = s.layoutTemplatesOwner === null ? s.layoutTemplates.map(upgradeTemplate) : [];
      s.setLayoutTemplates(list, null);
      if (s.layoutTemplatesOwner !== null) s.setActiveLayoutTemplate(null);
      loadOk.current = true;
      s.setLayoutTemplatesLoaded(true);
      return;
    }

    let cancelled = false;
    layoutTemplateService
      .list()
      .then((remote) => {
        if (cancelled) return;
        const st = useStore.getState();
        if (remote.length === 0 && st.layoutTemplatesOwner === null && st.layoutTemplates.length > 0) {
          // Guest templates move into the account
          const list = st.layoutTemplates.map(upgradeTemplate);
          st.setLayoutTemplates(list, userId);
          for (const t of list) layoutTemplateService.save(t).catch((err) => debugLog.log('layoutTemplates', { uploadFailed: t.id, err: String(err) }));
        } else {
          st.setLayoutTemplates(remote.map(upgradeTemplate), userId);
        }
        loadOk.current = true;
        st.setLayoutTemplatesLoaded(true);
      })
      .catch((err) => {
        if (cancelled) return;
        debugLog.log('layoutTemplates', { loadFailed: String(err) });
        const st = useStore.getState();
        // Offline: this account's cached list still works, but don't create templates that may already exist
        if (st.layoutTemplatesOwner !== userId) st.setLayoutTemplates([], userId);
        st.setLayoutTemplatesLoaded(true);
      });
    return () => { cancelled = true; };
  }, [identityLoaded, userId]);

  // First run / default template — once per user per session, after the charts' own settings loaded
  useEffect(() => {
    if (!loaded || !settingsHydrated) return;
    const key = String(userId);
    if (bootstrappedFor.current === key) return;
    bootstrappedFor.current = key;
    const s = useStore.getState();

    if (s.layoutTemplates.length === 0) {
      if (loadOk.current) saveAsNewTemplate('Layout 1');
      return;
    }
    const ids = new Set(s.layoutTemplates.map((t) => t.id));
    if (s.defaultLayoutTemplateId && !ids.has(s.defaultLayoutTemplateId)) s.setDefaultLayoutTemplate(null);
    if (s.activeLayoutTemplateId && !ids.has(s.activeLayoutTemplateId)) s.setActiveLayoutTemplate(null);

    const def = useStore.getState().defaultLayoutTemplateId;
    if (def) openTemplate(def);
  }, [loaded, settingsHydrated, userId]);

  // Autosave
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = useStore.subscribe((s, prev) => {
      if (!s.layoutAutosave || !s.layoutTemplatesLoaded || !s.activeLayoutTemplateId) return;
      if (
        s.layoutId === prev.layoutId && s.chartPanes === prev.chartPanes && s.layoutSizes === prev.layoutSizes
        && s.layoutSync === prev.layoutSync && s.chartSettings === prev.chartSettings
        && s.layoutAutosave === prev.layoutAutosave
      ) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (getActiveTemplate() && isActiveModified()) saveActiveTemplate();
      }, AUTOSAVE_DELAY_MS);
    });
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, []);

  // Coming back to the tab: pick up templates saved on another device
  useEffect(() => {
    if (userId === null) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !useStore.getState().layoutTemplatesLoaded) return;
      layoutTemplateService.list().then((remote) => {
        const st = useStore.getState();
        if (st.user?.id !== userId) return;
        st.setLayoutTemplates(remote.map(upgradeTemplate), userId);
      }).catch(() => { /* keep the cached list */ });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [userId]);
}
