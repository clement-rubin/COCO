// Médailles de saison : un disque couleur de saison et ses produits.
const Medal = ({ size = 64, dim, children }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" style={{ display: 'block', margin: '0 auto', opacity: dim ? 0.55 : 1 }}>
    {children}
  </svg>
)

const Item = ({ id, x, y, size }) => (
  <svg x={x} y={y} width={size} height={size} viewBox="0 0 64 64"><use href={`/produce.svg#${id}`} /></svg>
)

export const SeasonMedal = ({ produce, size, dim }) => (
  <Medal size={size} dim={dim}>
    <circle cx="32" cy="32" r="30" fill="var(--season)" />
    <circle cx="32" cy="32" r="26" fill="none" stroke="var(--s-raised-border)" strokeWidth="1.5" strokeDasharray="3 3" />
    <Item id={produce[1]} x={10} y={12} size={26} />
    <Item id={produce[2]} x={28} y={10} size={26} />
    <Item id={produce[3]} x={20} y={30} size={24} />
  </Medal>
)

export const PodiumMedal = ({ size }) => (
  <Medal size={size}>
    <circle cx="32" cy="32" r="30" fill="#FDF1DC" />
    <path d="M22 16h20v10a10 10 0 0 1-20 0z" fill="#E1A325" />
    <path d="M22 19h-5a5 5 0 0 0 5 7M42 19h5a5 5 0 0 1-5 7" stroke="#E1A325" strokeWidth="3" fill="none" />
    <path d="M29 36h6v6h-6z" fill="#C88A12" />
    <rect x="23" y="42" width="18" height="5" rx="2" fill="#8A5E0C" />
  </Medal>
)

export const CircleMedal = ({ size }) => (
  <Medal size={size}>
    <circle cx="32" cy="32" r="30" fill="#E8F3EC" />
    <circle cx="24" cy="26" r="6" fill="#2F7A4A" />
    <circle cx="40" cy="26" r="6" fill="#4F9D69" />
    <path d="M30 44c0-6 5-10 10-10s10 4 10 10z" fill="#4F9D69" />
    <path d="M14 44c0-6 5-10 10-10s10 4 10 10z" fill="#2F7A4A" />
  </Medal>
)
