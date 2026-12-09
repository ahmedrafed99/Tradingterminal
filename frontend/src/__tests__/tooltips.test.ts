import { describe, expect, it } from 'vitest';

/**
 * Guard: every hover tooltip goes through shared/TooltipLayer (just set `title`), so they
 * all read from the same design. Catches the common ways of hand-making one; it can't
 * catch every possible one.
 */
const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const TOOLTIP_LAYER = 'shared/TooltipLayer.tsx';

const FORBIDDEN: { what: string; pattern: RegExp }[] = [
  { what: 'a component named *Tooltip', pattern: /\b(function|const)\s+\w*Tooltip\b\s*[=(<]/ },
  { what: 'role="tooltip"', pattern: /role=["']tooltip["']/ },
  { what: 'an SVG <title> (shows the browser tooltip)', pattern: /<title>[^<]*\{/ },
  {
    // A label shows on hover and can't be clicked. Something that turns clicks back on
    // while shown (pointer-events-auto) is a hover button, not a label.
    what: 'a hover-only label (pointer-events-none + group-hover reveal)',
    pattern: /^(?=.*pointer-events-none(?![\w-]))(?!.*pointer-events-auto)(?=.*group-hover(\/\w+)?:(opacity-100|visible|block|flex|inline)).*$/,
  },
  // The tooltip's own colours belong to the shared tooltip alone
  { what: "the tooltip's colours (only shared/TooltipLayer may use them)", pattern: /--color-tooltip-/ },
];

/** Split on Windows or Unix line ends, so a checkout on either behaves the same. */
const lines = (code: string) => code.split(/\r?\n/);

describe('tooltips', () => {
  it('are never hand-made: set a `title` instead', () => {
    const files = Object.entries(sources).filter(([path]) => !path.endsWith(TOOLTIP_LAYER));
    expect(files.length).toBeGreaterThan(0);

    const offences = files.flatMap(([path, code]) =>
      lines(code).flatMap((line, i) =>
        FORBIDDEN.filter(({ pattern }) => pattern.test(line))
          .map(({ what }) => `${path}:${i + 1} — ${what}`),
      ),
    );

    expect(offences).toEqual([]);
  });

  it('flags a hover label, but not a hover button', () => {
    const hoverRule = FORBIDDEN.find((f) => f.what.startsWith('a hover-only label'))!.pattern;
    expect(hoverRule.test('className="opacity-0 pointer-events-none group-hover:opacity-100"')).toBe(true);
    expect(hoverRule.test('className="opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto"')).toBe(false);
  });
});
