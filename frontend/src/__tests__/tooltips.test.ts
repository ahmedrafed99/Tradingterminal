import { describe, expect, it } from 'vitest';

/**
 * Guard: every hover tooltip goes through shared/TooltipLayer (just set `title`).
 * Catches the common ways of hand-making one; it can't catch every possible one.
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
    what: 'a hover-only label (pointer-events-none + group-hover reveal)',
    pattern: /^(?=.*pointer-events-none(?![\w-]))(?=.*group-hover(\/\w+)?:(opacity-100|visible|block|flex|inline)).*$/,
  },
];

describe('tooltips', () => {
  it('are never hand-made: set a `title` instead', () => {
    const files = Object.entries(sources).filter(([path]) => !path.endsWith(TOOLTIP_LAYER));
    expect(files.length).toBeGreaterThan(0);

    const offences = files.flatMap(([path, code]) =>
      code.split('\n').flatMap((line, i) =>
        FORBIDDEN.filter(({ pattern }) => pattern.test(line))
          .map(({ what }) => `${path}:${i + 1} — ${what}`),
      ),
    );

    expect(offences).toEqual([]);
  });
});
