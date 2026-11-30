import { useRef, useState } from 'react';
import { useStore } from '../../../store/useStore';
import type { StudyInstance } from '../../../store/slices/chartPanesSlice';
import { Popover } from '../../shared/Popover';
import { Button } from '../../shared/Button';
import { CustomSelect } from '../../shared/CustomSelect';
import { SpinnerInput } from '../../SpinnerInput';
import { ColorSwatchButton } from '../ColorPopover';
import { SOURCES, defaultColors, defaultParams, getStudyDef } from './studies/catalog';

const NO_STUDIES: StudyInstance[] = [];
const SOURCE_OPTIONS = SOURCES.map((s) => ({ value: s, label: /\d/.test(s) ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1) }));

const labelStyle: React.CSSProperties = { fontSize: 13, color: 'var(--color-text)', whiteSpace: 'nowrap' };
/** Every input (number box, dropdown) has this size, so the fields line up in one column. */
const FIELD_WIDTH = 130;
const FIELD_HEIGHT = 31;
const gridStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: `1fr ${FIELD_WIDTH}px`, rowGap: 14, columnGap: 12, alignItems: 'center' };

interface StudySettingsPopoverProps {
  chartIndex: number;
  uid: string;
  onClose: () => void;
  /** Dev dialog gallery: show this sample instead of a study from the store (edits are ignored). */
  preview?: StudyInstance;
}

/** Inputs and colours of one study on one chart. Built from the study's catalog entry. */
export function StudySettingsPopover({ chartIndex, uid, onClose, preview }: StudySettingsPopoverProps) {
  const studies = useStore((s) => s.chartPanes[chartIndex]?.studies ?? NO_STUDIES);
  const storeUpdate = useStore((s) => s.updateChartStudy);
  const updateChartStudy: typeof storeUpdate = preview ? () => {} : storeUpdate;
  const inst = preview ?? studies.find((s) => s.uid === uid);
  const def = inst ? getStudyDef(inst.type) : undefined;
  const [tab, setTab] = useState<'inputs' | 'style'>(def && def.params.length === 0 ? 'style' : 'inputs');

  // Snapshot for Cancel
  const snapshot = useRef(inst);

  if (!inst || !def) return null;

  const setParam = (key: string, value: number | string) =>
    updateChartStudy(chartIndex, uid, { params: { ...inst.params, [key]: value } });
  const setColor = (key: string, color: string) =>
    updateChartStudy(chartIndex, uid, { colors: { ...inst.colors, [key]: color } });

  const handleCancel = () => {
    const s = snapshot.current;
    if (s) updateChartStudy(chartIndex, uid, { params: s.params, colors: s.colors });
    onClose();
  };
  const handleReset = () => updateChartStudy(chartIndex, uid, { params: defaultParams(def), colors: defaultColors(def) });

  const colorRows = def.outputs.flatMap((o) => o.colorDown
    ? [
      { key: o.key, label: `${o.label} ${o.colorMode === 'slope' ? 'rising' : 'positive'}`, fallback: o.color },
      { key: `${o.key}Down`, label: `${o.label} ${o.colorMode === 'slope' ? 'falling' : 'negative'}`, fallback: o.colorDown },
    ]
    : [{ key: o.key, label: o.label, fallback: o.color }]);

  return (
    <Popover
      title={def.name}
      onClose={onClose}
      onCancel={handleCancel}
      width={340}
      persistKey="popover-study-settings"
      footerLeft={<Button variant="secondary" onClick={handleReset}>Reset</Button>}
    >
      <div className="flex" style={{ gap: 4, padding: '4px 16px 0', height: 32 }}>
        {def.params.length > 0 && (
          <Button variant="tab" active={tab === 'inputs'} onClick={() => setTab('inputs')}>Inputs</Button>
        )}
        <Button variant="tab" active={tab === 'style'} onClick={() => setTab('style')}>Style</Button>
      </div>

      <div style={{ padding: '18px 24px 20px', ...gridStyle }}>
        {tab === 'inputs' && def.params.map((p) => (
          <ParamRow key={p.key} label={p.label}>
            {p.kind === 'source' ? (
              <CustomSelect
                value={String(inst.params[p.key] ?? p.default)}
                options={SOURCE_OPTIONS}
                onChange={(v) => setParam(p.key, v)}
                style={{ width: '100%', height: FIELD_HEIGHT }}
                padding="5px 10px"
                fontSize={13}
              />
            ) : (
              <SpinnerInput
                value={Number(inst.params[p.key] ?? p.default)}
                onChange={(v) => setParam(p.key, clamp(v, p.min, p.max, p.kind === 'int'))}
                min={p.min}
                max={p.max}
                step={p.step ?? 1}
                decimals={p.kind === 'int' ? 0 : decimalsOf(p.step)}
                fullWidth
                height={FIELD_HEIGHT}
                textAlign="left"
              />
            )}
          </ParamRow>
        ))}

        {tab === 'style' && colorRows.map((r) => (
          <ParamRow key={r.key} label={r.label}>
            <ColorSwatchButton color={inst.colors?.[r.key] ?? r.fallback} onChange={(c) => setColor(r.key, c)} />
          </ParamRow>
        ))}
      </div>
    </Popover>
  );
}

function ParamRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span style={labelStyle}>{label}</span>
      <div style={{ width: '100%' }}>{children}</div>
    </>
  );
}

function clamp(v: number, min = -Infinity, max = Infinity, integer = false): number {
  const n = Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));
  return integer ? Math.max(1, Math.round(n)) : n;
}

function decimalsOf(step = 1): number {
  const s = String(step);
  return s.includes('.') ? s.split('.')[1].length : 0;
}
