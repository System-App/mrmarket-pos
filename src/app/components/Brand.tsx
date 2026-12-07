/**
 * The MR mark and wordmark, drawn from the logo: navy sign, the orange arch
 * behind it, a white M and an orange R standing on a darker bevel.
 * The full 3D logo (icons/logo-*.webp) is used wherever there is room.
 */
export function BrandMark({ size = 60, class: cls }: { size?: number; class?: string }) {
  return (
    <svg class={cls} width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="MR Market">
      <defs>
        <linearGradient id="mr-sign" x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stop-color="#0d3fa8" />
          <stop offset="0.55" stop-color="#00246c" />
          <stop offset="1" stop-color="#001a52" />
        </linearGradient>
        <clipPath id="mr-clip">
          <rect width="120" height="120" rx="30" />
        </clipPath>
      </defs>
      <g clip-path="url(#mr-clip)">
        <rect width="120" height="120" fill="url(#mr-sign)" />
        <circle cx="120" cy="0" r="36" fill="none" stroke="#fd7e03" stroke-width="13" />
      </g>
      <g font-family="'MR Sign', 'Vazirmatn', sans-serif" font-weight="800" font-size="64" text-anchor="middle" transform="translate(60 84) skewX(-8)">
        <text x="0" y="3.5" letter-spacing="-3">
          <tspan fill="#00123f">M</tspan>
          <tspan fill="#a84b00">R</tspan>
        </text>
        <text x="0" y="0" letter-spacing="-3">
          <tspan fill="#ffffff">M</tspan>
          <tspan fill="#fd7e03">R</tspan>
        </text>
      </g>
    </svg>
  );
}

/** "MR Market" set in the sign lettering, for headings on light backgrounds. */
export function Wordmark({ class: cls }: { class?: string }) {
  return (
    <span class={`wordmark ${cls ?? ''}`} dir="ltr">
      <span class="wm-m">M</span>
      <span class="wm-r">R</span> <span class="wm-market">Market</span>
    </span>
  );
}
