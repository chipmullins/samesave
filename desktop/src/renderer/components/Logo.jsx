// Logo A: one cable looping into two S's, plugged in at the top.
export default function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="SameSave">
      <path d="M86 14 H52 a12 12 0 0 0 0 24 H68 a12 12 0 0 1 0 24 H52 a12 12 0 0 0 0 24 H68 a12 12 0 0 1 0 24 H34"
        fill="none" stroke="#FF3B47" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="82" y="4" width="20" height="20" rx="5" fill="#FF3B47" />
      <rect x="100" y="9.5" width="10" height="9" rx="3" fill="#FF8F96" />
    </svg>
  );
}
