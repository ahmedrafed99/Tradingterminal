import { useState, type ReactNode } from 'react';

interface SymbolLogoProps {
  /** Image URL; when missing or failing to load, a letter avatar is shown instead. */
  src: string | null;
  /** Used for the fallback letter and the alt text. */
  label: string;
  size?: number;
  /** Round (coins, like TradingView) vs. slightly rounded square. */
  round?: boolean;
  className?: string;
  /** Shown instead of the letter avatar when there is no image. */
  fallback?: ReactNode;
}

/** Logo with a letter-avatar fallback — logos come from third-party CDNs and some assets have none. */
export function SymbolLogo({ src, label, size = 28, round = true, className = '', fallback }: SymbolLogoProps) {
  // Remember which src failed so a new symbol gets a fresh attempt.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = src !== null && failedSrc !== src;
  const radius = round ? '50%' : 4;

  if (showImage) {
    return (
      <img
        src={src}
        alt={label}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailedSrc(src)}
        className={className}
        style={{ width: size, height: size, borderRadius: radius, objectFit: 'contain', flexShrink: 0 }}
      />
    );
  }

  if (fallback) return <>{fallback}</>;

  return (
    <span
      className={`inline-flex items-center justify-center font-semibold text-(--color-text-muted) bg-(--color-border) ${className}`}
      style={{ width: size, height: size, borderRadius: radius, fontSize: Math.round(size * 0.42), flexShrink: 0 }}
      aria-label={label}
    >
      {label.charAt(0).toUpperCase()}
    </span>
  );
}
