// Logo A: one cable looping into two S's, plugged in at the top.
export default function Logo({ size = 30, color = '#FF3B47', tip = '#FF8F96', title = 'SameSave' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={title}>
      <path
        d="M86 14 H52 a12 12 0 0 0 0 24 H68 a12 12 0 0 1 0 24 H52 a12 12 0 0 0 0 24 H68 a12 12 0 0 1 0 24 H34"
        fill="none" stroke={color} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round"
      />
      <rect x="82" y="4" width="20" height="20" rx="5" fill={color} />
      <rect x="100" y="9.5" width="10" height="9" rx="3" fill={tip} />
    </svg>
  );
}
