// Real brand glyphs, theme-aware.
// Color `currentColor` se aata hai → theme/accent badalte hi logo ka color badal jaata hai.
// Koi external image ya CDN nahi — sab inline SVG, isliye offline bhi chalta hai.

interface P {
  size?: number;
  className?: string;
  title?: string;
}

/** Instagram ka actual glyph geometry: rounded square + lens circle + flash dot. */
export function InstagramGlyph({ size = 22, className, title = "Instagram" }: P) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} role="img" aria-label={title} fill="none">
      <rect x="2.2" y="2.2" width="19.6" height="19.6" rx="5.6" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="12" cy="12" r="4.6" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="17.4" cy="6.6" r="1.35" fill="currentColor" />
    </svg>
  );
}

/**
 * UPI mark — "UPI" wordmark + neeche se nikalta hua swoosh (official logo ka signature).
 * Text ki jagah paths use kiye hain taaki font missing ho tab bhi same dikhe.
 */
export function UpiGlyph({ size = 22, className, title = "UPI" }: P) {
  return (
    <svg viewBox="0 0 48 24" width={size * 2} height={size} className={className} role="img" aria-label={title} fill="none">
      {/* U */}
      <path d="M4 4v9.2A4.8 4.8 0 0 0 8.8 18 4.8 4.8 0 0 0 13.6 13.2V4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      {/* P */}
      <path d="M18 18V4h5.2a4.4 4.4 0 0 1 0 8.8H18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      {/* I */}
      <path d="M28.6 4v14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      {/* swoosh */}
      <path d="M33 15.5c4.6 1.6 9.4 1.2 13-1.4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity=".85" />
      <path d="M43.4 11.6 46.6 14l-3 2.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />
    </svg>
  );
}

/** CaliFlex ka apna mark. */
export function CaliGlyph({ size = 24, className }: P) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} fill="none" aria-hidden="true">
      <path d="M23.8 7.1A12 12 0 1 0 23.8 24.9" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M27 11.2v9.6M27 16h-7.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="7" cy="7" r="1.6" fill="currentColor" />
    </svg>
  );
}

/** Peer/device ka chhota icon (P2P connection list ke liye). */
export function DeviceGlyph({ size = 18, className }: P) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" aria-hidden="true">
      <rect x="6" y="2.5" width="12" height="19" rx="3" stroke="currentColor" strokeWidth="1.8" />
      <path d="M10.5 18.6h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
