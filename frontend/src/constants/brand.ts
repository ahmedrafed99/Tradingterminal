/** Product name and marketing copy — change here and every screen follows. */
export const APP_NAME = 'Trading Terminal';

/** Shown on the artwork side of the sign-in window. */
export const AUTH_TAGLINE = ['Every market.', 'One clear view.'] as const;

/** Left panel of the sign-in window: what an account gives. Keep this list honest — only list what exists or ships before launch. */
export const AUTH_HEADLINE = ['Free account.', 'Keep what you build.'] as const;
export const AUTH_BENEFITS = [
  'Email alerts when price hits your level',
  'Layouts and drawings saved everywhere',
  'Dual chart and more history',
  'Spot and perpetuals across 6 exchanges',
] as const;

/** AI-generated photos (files in src/assets/auth/, mapped in components/auth/authImages.ts). */
export const AUTH_ARTWORK_IMAGES = ['space-window', 'contour-terrain', 'night-ocean', 'glass-ribbon', 'summit'] as const;
/** Sign-in window slideshow: time each photo stays, and the cross-fade length. */
export const AUTH_SLIDE_MS = 6000;
export const AUTH_SLIDE_FADE_MS = 1200;
/** Artwork drawn in code (no image file). */
export const AUTH_ARTWORK_DRAWN = ['aurora', 'contours', 'grid'] as const;

export type AuthArtworkImage = (typeof AUTH_ARTWORK_IMAGES)[number];
export type AuthArtworkDrawn = (typeof AUTH_ARTWORK_DRAWN)[number];
export type AuthArtworkVariant = AuthArtworkImage | AuthArtworkDrawn;

/** What 'random' chooses from. Add the drawn ones here to mix them in. */
export const AUTH_ARTWORK_POOL: readonly AuthArtworkVariant[] = AUTH_ARTWORK_IMAGES;

/** 'random' picks a different artwork each time the window opens; or pin one variant. */
export const AUTH_ARTWORK: AuthArtworkVariant | 'random' = 'random';

export function pickAuthArtwork(): AuthArtworkVariant {
  if (AUTH_ARTWORK !== 'random') return AUTH_ARTWORK;
  return AUTH_ARTWORK_POOL[Math.floor(Math.random() * AUTH_ARTWORK_POOL.length)];
}
