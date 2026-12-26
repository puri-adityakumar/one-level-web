// Isometric stair built from individual risers. The stacked top marks the goal.
const outline = { stroke: '#181811', strokeWidth: 2.2, strokeLinejoin: 'round' }
function Block({ i }) {
  const x = 42 + 40 * i,
    y = 224 - i * 33
  const h = 24 + i * 11
  return (
    <g transform={'translate(' + x + ' ' + y + ')'} {...outline}>
      <path fill="#25251e" d={'M0 0 110 60v' + h + 'L0 ' + h + 'Z'} />
      <path fill="#e29e30" d={'M110 60 150 38v' + h + 'l-40 22Z'} />
      <path fill="#ffd85d" d="M0 0 40 -22 150 38 110 60Z" />
      <path stroke="#ffc447" strokeWidth="1.6" d={'M6 12l98 53'} />
    </g>
  )
}
export default function Steps() {
  return (
    <svg viewBox="0 -68 450 407" aria-hidden="true">
      <path d="m25 252 114 63 300-165-117-61Z" fill="#e3ded0" />
      {[6, 5, 4, 3, 2, 1, 0].map((i) => (
        <Block key={i} i={i} />
      ))}
      <g transform="translate(335 -45)" {...outline}>
        <path d="M0 0 7-4V75L0 79Z" fill="#151511" />
        <path d="M0 0C-38-18-63 60-107 30l12 12-12 17C-66 89-37 10 0 31Z" fill="#ef5636" />
      </g>
    </svg>
  )
}
