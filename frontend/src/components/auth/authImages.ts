import type { AuthArtworkImage } from '../../constants/brand';
import spaceWindow from '../../assets/auth/space-window.webp';
import contourTerrain from '../../assets/auth/contour-terrain.webp';
import nightOcean from '../../assets/auth/night-ocean.webp';
import glassRibbon from '../../assets/auth/glass-ribbon.webp';
import summit from '../../assets/auth/summit.webp';

/** Sign-in artwork photos, pre-cropped to the panel's tall shape. */
export const AUTH_IMAGE_SRC: Record<AuthArtworkImage, string> = {
  'space-window': spaceWindow,
  'contour-terrain': contourTerrain,
  'night-ocean': nightOcean,
  'glass-ribbon': glassRibbon,
  summit,
};
