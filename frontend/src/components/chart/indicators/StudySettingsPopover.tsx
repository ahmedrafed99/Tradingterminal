import { useRef, useState } from 'react';
import { useStore } from '../../../store/useStore';
import type { StudyInstance } from '../../../store/slices/chartPanesSlice';
import { Popover } from '../../shared/Popover';
import { Button } from '../../shared/Button';
import { CustomSelect } from '../../shared/CustomSelect';
import { SpinnerInput } from '../../SpinnerInput';
import { ColorSwatchButton, type LineChoice } from '../ColorPopover';
import { SOURCES, getStudyDef, studyDisplay, studyLineStyle, type OutputDef } from './studies/catalog';
import { Checkbox } from '../../shared/Checkbox';

const NO_STUDIES: StudyInstance[] = [];
const SOURCE_OPTIONS = SOURCES.map((s) => ({ value: s, label: /\d/.test(s) ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1) }));

// Layout follows the FRVP settings dialog (the reference for settings dialogs):
// Input / Style tabs, label + field rows (colour swatches sit right after the label,
// in the same column as the Input tab's fields), checkboxes for on/off options.
const LABEL_WIDTH = 110;
const labelStyle: React.CSSProperties = { fontSize: 13, color: 'var(--color-text)', whiteSpace: 'nowrap', minWidth: LABEL_WIDTH, flexShrink: 0 };
const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 };
const TAB_STYLE: React.CSSProperties = { padding: '6px 4px', fontSize: 13, fontWeight: 600, height: 'auto' };
/** Every input (number box, dropdown) has this size, so the fields line up in one column. */
const FIELD_WIDTH = 130;
const FIELD_HEIGHT = 31;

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
  const [tab, setTab] = useState<'input' | 'style'>(def && def.params.length === 0 ? 'style' : 'input');

  // Snapshot for Cancel
  const snapshot = useRef(inst);

  if (!inst || !def) return null;

  const setParam = (key: string, value: number | string) =>
    updateChartStudy(chartIndex, uid, { params: { ...inst.params, [key]: value } });
  const setColor = (key: string, color: string) =>
    updateChartStudy(chartIndex, uid, { colors: { ...inst.colors, [key]: color } });

  const display = studyDisplay(def, inst.display);
  const setDisplay = (patch: Partial<typeof display>) =>
    updateChartStudy(chartIndex, uid, { display: { ...inst.display, ...patch } });

  const handleCancel = () => {
    const s = snapshot.current;
    if (s) updateChartStudy(chartIndex, uid, { params: s.params, colors: s.colors, lines: s.lines, display: s.display });
    onClose();
  };

  const colorRows: { key: string; label: string; fallback: string; lineOut?: OutputDef }[] = def.outputs.flatMap((o) => o.colorDown
    ? [
      { key: o.key, label: `${o.label} ${o.colorMode === 'slope' ? 'rising' : 'positive'}`, fallback: o.color },
      { key: `${o.key}Down`, label: `${o.label} ${o.colorMode === 'slope' ? 'falling' : 'negative'}`, fallback: o.colorDown },
    ]
    : [{ key: o.key, label: o.label, fallback: o.color, lineOut: o.style === 'line' ? o : undefined }]);

  const lineChoice = (out: OutputDef): LineChoice => ({
    ...studyLineStyle(out, inst.lines?.[out.key]),
    onChange: (patch) => updateChartStudy(chartIndex, uid, {
      lines: { ...inst.lines, [out.key]: { ...inst.lines?.[out.key], ...patch } },
    }),
  });

  return (
    <Popover
      title={`${def.name} Settings`}
      onClose={onClose}
      onCancel={handleCancel}
      width={440}
      persistKey="popover-study-settings"
    >
      {/* Tab bar */}
      <div style={{ display: 'flex', gap: 16, padding: '8px 24px 0' }}>
        {def.params.length > 0 && (
          <Button variant="tab" active={tab === 'input'} style={TAB_STYLE} onClick={() => setTab('input')}>Input</Button>
        )}
        <Button variant="tab" active={tab === 'style'} style={TAB_STYLE} onClick={() => setTab('style')}>Style</Button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        {tab === 'input' && def.params.map((p) => (
          <div key={p.key} style={rowStyle}>
            <span style={labelStyle}>{p.label}</span>
            <div style={{ width: FIELD_WIDTH }}>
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
            </div>
          </div>
        ))}

        {tab === 'style' && (
          <>
            {colorRows.map((r) => (
              <div key={r.key} style={rowStyle}>
                <span style={labelStyle}>{r.label}</span>
                <ColorSwatchButton
                  color={inst.colors?.[r.key] ?? r.fallback}
                  onChange={(c) => setColor(r.key, c)}
                  line={r.lineOut ? lineChoice(r.lineOut) : undefined}
                />
              </div>
            ))}

            <div style={{ borderTop: '1px solid var(--color-border)', margin: '2px 0' }} />

            <Checkbox checked={display.priceLabels} onChange={(v) => setDisplay({ priceLabels: v })} label="Labels on price scale" />
            <Checkbox checked={display.priceLine} onChange={(v) => setDisplay({ priceLine: v })} label="Price line" />
            <Checkbox checked={display.legendValues} onChange={(v) => setDisplay({ legendValues: v })} label="Values in legend" />
          </>
        )}
      </div>
    </Popover>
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
