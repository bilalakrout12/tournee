// Logo de Tournée : la boucle de la tournée, points aux teintes de la bandelette de chlore
const BrandMark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
    <rect width="512" height="512" rx="114" fill="#111214" />
    <rect className="brand-ring" x="4" y="4" width="504" height="504" rx="110" fill="none" stroke="#FFFFFF" strokeOpacity="0" strokeWidth="8" />
    <path
      d="M150 362 C108 300 118 212 168 172 C218 132 312 140 352 200 C392 262 362 342 302 362 C250 379 200 377 150 362 Z"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="20"
      strokeLinejoin="round"
      opacity="0.92"
    />
    <circle cx="168" cy="172" r="34" fill="#F5D2DE" stroke="#111214" strokeWidth="10" />
    <circle cx="352" cy="200" r="34" fill="#E995B5" stroke="#111214" strokeWidth="10" />
    <circle cx="302" cy="362" r="34" fill="#CE5185" stroke="#111214" strokeWidth="10" />
    <circle cx="150" cy="362" r="26" fill="#111214" stroke="#FFFFFF" strokeWidth="14" />
  </svg>
);

export default BrandMark;
