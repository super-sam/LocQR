interface BrandMarkProps {
  size?: number
}

export function BrandMark({ size = 34 }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="14" fill="#111315" />
      <rect
        x="10"
        y="10"
        width="16"
        height="16"
        rx="3"
        stroke="#F6F5F1"
        strokeWidth="3.2"
      />
      <rect x="15" y="15" width="6" height="6" rx="1" fill="#F6F5F1" />
      <rect
        x="38"
        y="10"
        width="16"
        height="16"
        rx="3"
        stroke="#F6F5F1"
        strokeWidth="3.2"
      />
      <rect x="43" y="15" width="6" height="6" rx="1" fill="#F6F5F1" />
      <rect
        x="10"
        y="38"
        width="16"
        height="16"
        rx="3"
        stroke="#F6F5F1"
        strokeWidth="3.2"
      />
      <rect x="15" y="43" width="6" height="6" rx="1" fill="#F6F5F1" />
      <path
        d="M41 42V38.5C41 35.4624 43.4624 33 46.5 33C49.5376 33 52 35.4624 52 38.5V42"
        stroke="#10B981"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <rect x="38" y="41.5" width="17" height="13.5" rx="3.5" fill="#10B981" />
      <circle cx="46.5" cy="48" r="2" fill="#111315" />
    </svg>
  )
}
