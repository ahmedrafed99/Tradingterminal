import { useEffect, useRef } from 'react';
import type { Contract } from '../../../services/marketDataService';
import { useStore } from '../../../store/useStore';
import { fetchEconomicEvents } from '../../../services/newsService';
import { fetchHolidays } from '../../../services/holidayService';
import { setHolidays } from '../../../utils/marketHours';
import type { ChartRefs } from './types';
import { COLOR_NEWS_EVENT } from '../../../constants/colors';
import type { Drawing, VLineDrawing } from '../../../types/drawing';
import { drawingAnalysisId, drawingScopeFields } from '../../../analyses/analysisScope';
import { NEWS_MARKER_RADIUS, NEWS_BOTTOM_OFFSET } from '../primitives/NewsEventsPrimitive';

/** News + holidays are shared by every chart in the layout — fetch them once per page load. */
let newsLoad: Promise<void> | null = null;
function loadNewsOnce(): void {
  if (newsLoad) return;
  newsLoad = Promise.allSettled([
    fetchEconomicEvents().then((events) => useStore.getState().setNewsEvents(events)),
    fetchHolidays().then((holidays) => setHolidays(holidays)),
  ]).then((results) => {
    // Allow a retry on a later chart mount if anything failed
    if (results.some((r) => r.status === 'rejected')) newsLoad = null;
  });
}

export function useNewsEvents(refs: ChartRefs, contract: Contract | null, analysisId: string | null): void {
  const analysisRef = useRef(analysisId);
  analysisRef.current = analysisId;
  // Latest instrument of this chart, read by the marker click handler
  const contractRef = useRef(contract);
  useEffect(() => { contractRef.current = contract; }, [contract]);

  // Fetch news events + holidays on mount
  useEffect(() => { loadNewsOnce(); }, []);

  // Sync events + visibility to the primitive
  useEffect(() => {
    const primitive = refs.newsEventsPrimitive.current;
    if (!primitive) return;

    function sync() {
      const { newsEvents, newsImpactFilter } = useStore.getState();
      const anyActive = newsImpactFilter.high || newsImpactFilter.medium || newsImpactFilter.low;
      primitive!.setEnabled(anyActive);
      primitive!.setEvents(newsEvents.filter(e => newsImpactFilter[e.impact]));
    }

    sync();

    const unsub = useStore.subscribe((s, prev) => {
      if (s.newsEvents !== prev.newsEvents || s.newsImpactFilter !== prev.newsImpactFilter) {
        sync();
      }
    });

    return () => {
      unsub();
      primitive.setEnabled(false);
    };
  }, []);

  // Wire news marker click → toggle vline
  useEffect(() => {
    const primitive = refs.newsEventsPrimitive.current;
    if (!primitive) return;

    primitive.setOnMarkerClick((timeUnixSec: number | null) => {
      const { drawings, addDrawing, removeDrawing } = useStore.getState();
      const contract = contractRef.current;
      if (!contract) return;
      const contractId = String(contract.id);
      const inChart = (d: Drawing) => drawingAnalysisId(d) === analysisRef.current;

      if (timeUnixSec === null) {
        drawings
          .filter(d => d.type === 'vline' && inChart(d) && d.color === COLOR_NEWS_EVENT)
          .forEach(d => removeDrawing(d.id));
        return;
      }

      const existing = drawings.find(
        (d): d is VLineDrawing =>
          d.type === 'vline' &&
          inChart(d) &&
          d.color === COLOR_NEWS_EVENT &&
          (d as VLineDrawing).time === timeUnixSec,
      );
      if (existing) {
        removeDrawing(existing.id);
      } else {
        addDrawing({
          id: crypto.randomUUID(),
          type: 'vline',
          time: timeUnixSec,
          color: COLOR_NEWS_EVENT,
          strokeWidth: 1,
          lineStyle: 'dashed',
          text: null,
          ...drawingScopeFields(contractId, analysisRef.current),
          bottomPad: NEWS_BOTTOM_OFFSET + NEWS_MARKER_RADIUS * 2,
        });
      }
    });

    return () => {
      primitive.setOnMarkerClick(null);
    };
  }, []);

  // Hide crosshair while a news marker is pinned
  useEffect(() => {
    const primitive = refs.newsEventsPrimitive.current;
    if (!primitive) return;

    primitive.setOnPinnedChange((pinned: boolean) => {
      const chart = refs.chart.current;
      if (!chart) return;
      if (pinned) {
        chart.applyOptions({ crosshair: { vertLine: { visible: false }, horzLine: { visible: false } } });
        refs.crosshairLabel.current?.suppress(true);
      } else {
        chart.applyOptions({ crosshair: { vertLine: { visible: true }, horzLine: { visible: true } } });
        refs.crosshairLabel.current?.suppress(false);
      }
    });

    return () => {
      primitive.setOnPinnedChange(null);
      // Restore crosshair on unmount in case it was hidden
      refs.chart.current?.applyOptions({ crosshair: { vertLine: { visible: true }, horzLine: { visible: true } } });
      refs.crosshairLabel.current?.suppress(false);
    };
  }, []);

  // Mouse move / leave for tooltip hit-testing
  useEffect(() => {
    const container = refs.container.current;
    const primitive = refs.newsEventsPrimitive.current;
    if (!container || !primitive) return;

    const getPos = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    let newsRafId = 0;
    const onMove = (e: MouseEvent) => {
      if (newsRafId) return;
      const mx = e.clientX;
      const my = e.clientY;
      newsRafId = requestAnimationFrame(() => {
        newsRafId = 0;
        const rect = container.getBoundingClientRect();
        primitive.handleMouseMove(mx - rect.left, my - rect.top);
      });
    };

    const onClick = (e: MouseEvent) => {
      const { x, y } = getPos(e);
      primitive.handleClick(x, y);
    };

    const onLeave = () => {
      primitive.handleMouseLeave();
    };

    container.addEventListener('mousemove', onMove);
    container.addEventListener('click', onClick);
    container.addEventListener('mouseleave', onLeave);

    return () => {
      if (newsRafId) cancelAnimationFrame(newsRafId);
      container.removeEventListener('mousemove', onMove);
      container.removeEventListener('click', onClick);
      container.removeEventListener('mouseleave', onLeave);
    };
  }, []);
}
