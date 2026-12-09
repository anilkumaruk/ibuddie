// The iBuddie T8 logo and badges (files in public/brand/, from iBuddie-Logo-Kit-T8). Rules:
// never recolour, stretch or add effects to the logo, and never put it next to AI model names.

// The wordmark follows the app theme: [data-ibuddie-theme] sets --ibuddie-wordmark to the
// on-light or on-dark file (App.jsx); anywhere else it's the on-light one.
const WORDMARK_RATIO = 743 / 226;

export function Wordmark({ height = 28, onDark = false, style }) {
  const url = onDark ? 'url("/brand/ibuddie-wordmark-on-dark.svg")' : 'var(--ibuddie-wordmark, url("/brand/ibuddie-wordmark-on-light.svg"))';
  return (
    <span
      role="img"
      aria-label="iBuddie"
      style={{ display: "inline-block", height, width: Math.round(height * WORDMARK_RATIO), backgroundImage: url, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "left center", flexShrink: 0, ...style }}
    />
  );
}

export function BrandIcon({ size = 28, style }) {
  return <img src="/brand/ibuddie-icon.svg" alt="iBuddie" width={size} height={size} style={{ display: "block", borderRadius: size * 0.22, flexShrink: 0, ...style }} />;
}

// Badges for iBuddie's own feature names (never model names).
const BADGES = { spark: "spark", mind: "mind", genius: "genius", voice: "voice" };
export function ModeBadge({ mode, size = 16, style }) {
  const name = BADGES[mode];
  if (!name) return null;
  return <img src={`/brand/badges/badge-${name}.svg`} alt="" aria-hidden="true" width={size} height={size} style={{ display: "block", borderRadius: size * 0.25, flexShrink: 0, ...style }} />;
}
