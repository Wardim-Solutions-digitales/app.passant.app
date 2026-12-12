const STRIKE = 'M1.5 35.5 46.5 12.5';

/**
 * The mark is a tally: four strokes and the one that crosses them, the way
 * passers-by are counted by hand, without knowing who they are.
 */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo-mark" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      {/* The crossing stroke passes in front of the others: it cuts a gap in them. */}
      <mask id="logo-gap" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
        <rect width="48" height="48" fill="#fff" />
        <path className="logo-strike" pathLength={1} d={STRIKE} stroke="#000" strokeWidth="10.5" />
      </mask>
      <g mask="url(#logo-gap)" fill="currentColor">
        {[5.75, 16.25, 26.75, 37.25].map((x) => (
          <rect key={x} className="logo-bar" x={x} y="8" width="5" height="32" rx="0.8" />
        ))}
      </g>
      <path className="logo-strike" pathLength={1} d={STRIKE} fill="none" stroke="var(--strike)" strokeWidth="5" />
    </svg>
  );
}
