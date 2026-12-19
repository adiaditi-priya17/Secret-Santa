export function SleighSilhouette({ className = 'w-56 h-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 360 90"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Faint golden stardust ribbon */}
      <path
        d="M8 62 C 42 58, 72 68, 108 60"
        stroke="#f4d38c"
        strokeWidth="1.5"
        strokeDasharray="3 5"
        opacity="0.55"
      />
      <circle cx="28" cy="54" r="1.4" fill="#f4d38c" opacity="0.7" />
      <circle cx="52" cy="69" r="1.2" fill="#f4d38c" opacity="0.55" />
      <circle cx="76" cy="56" r="1.6" fill="#fff5df" opacity="0.7" />

      {/* Reins */}
      <path
        d="M150 48 Q 210 56 306 42"
        stroke="#f4d38c"
        strokeWidth="1"
        opacity="0.6"
      />

      {/* Sleigh */}
      <g fill="#0b1520" stroke="#e8be6b" strokeWidth="1" strokeOpacity="0.45">
        <path d="M96 58 C 102 68, 148 68, 162 56 C 166 52, 164 46, 158 46 C 154 46, 154 52, 148 54 L 116 54 C 110 54, 108 42, 100 40 C 92 38, 88 46, 96 58 Z" />
        {/* Sack of gifts */}
        <circle cx="117" cy="44" r="9" />
        <rect x="122" y="34" width="9" height="9" rx="1.5" transform="rotate(14 126 38)" />
        {/* Santa silhouette */}
        <circle cx="137" cy="36" r="5" />
        <path d="M132 33 Q 137 22 146 29 Z" fill="#c83e4d" stroke="none" />
        <circle cx="147" cy="29" r="1.8" fill="#fff5df" stroke="none" />
        <path d="M130 52 C 130 42, 145 42, 146 52 Z" />
      </g>
      {/* Runners */}
      <path
        d="M88 68 L 158 68 C 168 68, 174 60, 170 54"
        stroke="#e8be6b"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.85"
      />

      {/* Three prancing reindeer silhouettes */}
      {[200, 250, 300].map((x, idx) => (
        <g key={x} transform={`translate(${x}, ${idx === 1 ? 26 : 30})`} fill="#0b1520" stroke="#e8be6b" strokeWidth="0.7" strokeOpacity="0.4">
          <ellipse cx="14" cy="18" rx="12" ry="6" transform="rotate(-10 14 18)" />
          <path d="M22 14 L 29 5 L 34 6 L 31 11 L 25 18 Z" />
          {/* Antlers */}
          <path d="M28 6 L 24 0 M28 6 L 31 0 M26 3 L 22 4" stroke="#f4d38c" strokeWidth="1" strokeLinecap="round" />
          {/* Legs */}
          <path d="M6 21 L 0 32 M10 22 L 12 33 M19 20 L 25 30 M22 19 L 30 24" stroke="#0b1520" strokeWidth="2.4" strokeLinecap="round" />
          {idx === 2 && <circle cx="34.5" cy="7" r="1.8" fill="#e05a68" stroke="none" />}
        </g>
      ))}
    </svg>
  );
}
