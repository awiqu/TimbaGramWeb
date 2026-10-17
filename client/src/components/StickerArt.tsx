import { type ReactNode, useId } from 'react';

/**
 * The built-in TimbaGram sticker pack: Тимбик, the blue speech bubble from the logo, with 24 moods.
 * Drawn right here as SVG, so the pack costs no downloads and stays sharp at any size.
 * The keys match BUILTIN_STICKERS in shared/src/constants.ts.
 */

const INK = '#1b2a57';
const MOUTH = '#3a1535';
const TONGUE = '#ff5f7e';
const CHEEK = '#ff8fb4';
const GOLD = '#ffc83d';
const GOLD_DARK = '#d98f00';
const RED = '#ff3f62';
const TEAR = '#8edcff';

/** the speech bubble of the logo, with its tail at the bottom left */
const BODY =
  'M42 12H86A28 28 0 0 1 114 40V72A28 28 0 0 1 86 100H48L24 118L25 94A28 28 0 0 1 14 72V40A28 28 0 0 1 42 12Z';

type Palette = 'blue' | 'red' | 'green' | 'gold';
const PALETTES: Record<Palette, [string, string, string]> = {
  blue: ['#7cc8ff', '#3d6fe0', '#2a4fb8'],
  red: ['#ff9c8a', '#e0413f', '#a82a2a'],
  green: ['#a8f0b0', '#4cbf7a', '#2e8a55'],
  gold: ['#ffe07a', '#f5a524', '#c77c00'],
};

// ---------- eyes ----------

const Eye = ({ x, y, r = 9, look = 0 }: { x: number; y: number; r?: number; look?: number }) => (
  <g>
    <ellipse cx={x} cy={y} rx={r} ry={r * 1.15} fill="#fff" stroke={INK} strokeWidth={2.5} />
    <circle cx={x + look} cy={y + 1.5} r={r * 0.52} fill={INK} />
    <circle cx={x + look + 2} cy={y - 1.5} r={r * 0.18} fill="#fff" />
  </g>
);

const OpenEyes = ({ look = 0, r = 9 }: { look?: number; r?: number }) => (
  <>
    <Eye x={48} y={50} r={r} look={look} />
    <Eye x={80} y={50} r={r} look={look} />
  </>
);

/** ^ ^ */
const HappyEyes = ({ y = 52 }: { y?: number }) => (
  <g fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round">
    <path d={`M39 ${y}Q48 ${y - 11} 57 ${y}`} />
    <path d={`M71 ${y}Q80 ${y - 11} 89 ${y}`} />
  </g>
);

/** closed, content or asleep: arcs down */
const ClosedEyes = ({ y = 50 }: { y?: number }) => (
  <g fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round">
    <path d={`M39 ${y}Q48 ${y + 8} 57 ${y}`} />
    <path d={`M71 ${y}Q80 ${y + 8} 89 ${y}`} />
  </g>
);

/** > < squeezed shut */
const SqueezedEyes = () => (
  <g fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round">
    <path d="M40 43L54 50L40 57" />
    <path d="M88 43L74 50L88 57" />
  </g>
);

const heartPath = (x: number, y: number, s: number) =>
  `M${x} ${y + s * 0.9}C${x - s * 1.6} ${y - s * 0.1} ${x - s * 0.9} ${y - s * 1.3} ${x} ${y - s * 0.45}C${x + s * 0.9} ${y - s * 1.3} ${x + s * 1.6} ${y - s * 0.1} ${x} ${y + s * 0.9}Z`;

const Heart = ({ x, y, s, fill = RED }: { x: number; y: number; s: number; fill?: string }) => (
  <path d={heartPath(x, y, s)} fill={fill} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
);

const starPath = (cx: number, cy: number, r: number) => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
};

const Star = ({ x, y, r, fill = GOLD }: { x: number; y: number; r: number; fill?: string }) => (
  <path d={starPath(x, y, r)} fill={fill} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
);

/** a ТимбаКоин: a gold coin with a T */
const Coin = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill={GOLD} stroke={INK} strokeWidth={2.5} />
    <circle cx={x} cy={y} r={r * 0.72} fill="none" stroke={GOLD_DARK} strokeWidth={1.8} />
    <path
      d={`M${x - r * 0.38} ${y - r * 0.36}H${x + r * 0.38}M${x} ${y - r * 0.36}V${y + r * 0.42}`}
      stroke={GOLD_DARK}
      strokeWidth={r * 0.2}
      strokeLinecap="round"
    />
  </g>
);

const XEyes = () => (
  <g stroke={INK} strokeWidth={4.5} strokeLinecap="round">
    <path d="M41 43L55 57M55 43L41 57" />
    <path d="M73 43L87 57M87 43L73 57" />
  </g>
);

// ---------- mouths ----------

const Smile = ({ w = 16, y = 70 }: { w?: number; y?: number }) => (
  <path d={`M${64 - w} ${y}Q64 ${y + w * 0.9} ${64 + w} ${y}`} fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
);

/** an open D-shaped smile with a tongue */
const Grin = ({ w = 18, h = 18, y = 66 }: { w?: number; h?: number; y?: number }) => (
  <g>
    <path d={`M${64 - w} ${y}H${64 + w}Q${64 + w} ${y + h} 64 ${y + h}Q${64 - w} ${y + h} ${64 - w} ${y}Z`} fill={MOUTH} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
    <path d={`M${64 - w * 0.55} ${y + h * 0.82}Q64 ${y + h * 0.35} ${64 + w * 0.55} ${y + h * 0.82}Q64 ${y + h * 1.05} ${64 - w * 0.55} ${y + h * 0.82}Z`} fill={TONGUE} />
    <path d={`M${64 - w + 3} ${y + 1.5}H${64 + w - 3}`} stroke="#fff" strokeWidth={3.5} strokeLinecap="round" />
  </g>
);

const Frown = ({ w = 13, y = 78 }: { w?: number; y?: number }) => (
  <path d={`M${64 - w} ${y}Q64 ${y - w * 0.9} ${64 + w} ${y}`} fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
);

const OMouth = ({ rx = 7, ry = 9, y = 74 }: { rx?: number; ry?: number; y?: number }) => (
  <ellipse cx={64} cy={y} rx={rx} ry={ry} fill={MOUTH} stroke={INK} strokeWidth={3} />
);

const Cheeks = ({ o = 0.7 }: { o?: number }) => (
  <g fill={CHEEK} opacity={o}>
    <ellipse cx={34} cy={64} rx={7} ry={4.5} />
    <ellipse cx={94} cy={64} rx={7} ry={4.5} />
  </g>
);

const Tear = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <path
    d={`M${x} ${y}C${x - 6 * s} ${y + 9 * s} ${x - 6 * s} ${y + 15 * s} ${x} ${y + 15 * s}C${x + 6 * s} ${y + 15 * s} ${x + 6 * s} ${y + 9 * s} ${x} ${y}Z`}
    fill={TEAR}
    stroke={INK}
    strokeWidth={2.5}
    strokeLinejoin="round"
  />
);

/** a cartoon glove, drawn around (0,0) and moved into place */
const Glove = ({ children, transform }: { children: ReactNode; transform: string }) => (
  <g transform={transform} fill="#fff" stroke={INK} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round">
    {children}
  </g>
);

const ThumbUp = ({ transform }: { transform: string }) => (
  <Glove transform={transform}>
    <path d="M-14 -2H-4L-2 -18Q0 -26 7 -23Q11 -21 9 -12L7 -4H16Q22 -4 21 2L18 16Q17 20 12 20H-4Q-8 20 -10 18H-14Z" />
    <path d="M-14 -2V20" />
    <path d="M9 4H19M8 11H18" fill="none" strokeWidth={2.2} />
  </Glove>
);

const Wave = ({ transform }: { transform: string }) => (
  <Glove transform={transform}>
    <path d="M-12 18Q-18 6 -14 -4L-16 -18Q-16 -23 -11 -22Q-8 -21 -8 -16L-7 -8L-6 -24Q-5 -29 0 -28Q4 -27 3 -22L2 -9L5 -22Q6 -27 11 -26Q15 -24 13 -19L10 -6L15 -15Q18 -19 22 -16Q24 -13 21 -9L12 8Q6 20 -4 21Q-9 21 -12 18Z" />
  </Glove>
);

const OkHand = ({ transform }: { transform: string }) => (
  <Glove transform={transform}>
    <rect x={-1} y={-30} width={9} height={24} rx={4.5} transform="rotate(-8 3 -18)" />
    <rect x={8} y={-27} width={9} height={22} rx={4.5} transform="rotate(4 12 -16)" />
    <rect x={16} y={-20} width={8} height={18} rx={4} transform="rotate(16 20 -11)" />
    <path d="M-8 -8H22V8Q22 22 6 22H-2Q-12 22 -12 8Z" />
    <circle cx={-10} cy={-8} r={8.5} fill="none" stroke={INK} strokeWidth={11} />
    <circle cx={-10} cy={-8} r={8.5} fill="none" stroke="#fff" strokeWidth={5.5} />
  </Glove>
);

/** Тимбик's hand over the face */
const Palm = ({ transform }: { transform: string }) => (
  <Glove transform={transform}>
    <path d="M-22 12Q-26 -2 -18 -10L-26 -20Q-29 -25 -24 -27Q-20 -28 -17 -24L-8 -14L-14 -28Q-16 -33 -11 -34Q-7 -35 -5 -30L2 -16L0 -32Q0 -37 5 -37Q9 -36 9 -31L10 -14L14 -26Q16 -30 20 -28Q24 -26 22 -21L18 -2Q16 14 4 20Q-12 26 -22 12Z" />
  </Glove>
);

const PointChin = ({ transform }: { transform: string }) => (
  <Glove transform={transform}>
    <path d="M-12 10Q-16 -2 -8 -8L-2 -10L16 -24Q20 -27 23 -24Q25 -20 21 -17L8 -6Q14 -4 13 2Q12 6 8 6Q12 8 10 12Q8 16 2 16Q-8 18 -12 10Z" />
  </Glove>
);

const Zzz = () => (
  <g fill="none" stroke={INK} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
    <path d="M92 16H104L92 30H104" />
    <path d="M108 2H116L108 11H116" strokeWidth={2.8} />
  </g>
);

const Sweat = ({ x = 100, y = 26 }: { x?: number; y?: number }) => <Tear x={x} y={y} s={0.9} />;

const Brows = ({ kind }: { kind: 'angry' | 'sad' | 'up' }) => {
  const d =
    kind === 'angry'
      ? ['M36 32L58 40', 'M92 32L70 40']
      : kind === 'sad'
        ? ['M38 38L56 32', 'M90 38L72 32']
        : ['M38 32Q47 25 56 30', 'M72 30Q81 25 90 32'];
  return (
    <g fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round">
      <path d={d[0]} />
      <path d={d[1]} />
    </g>
  );
};

const PartyHat = () => (
  <g stroke={INK} strokeWidth={3} strokeLinejoin="round">
    <path d="M70 16L92 -6L98 22Z" fill={GOLD} transform="rotate(8 84 8)" />
    <path d="M78 10L94 4M82 16L96 12" stroke={RED} strokeWidth={3} transform="rotate(8 84 8)" />
    <circle cx={94} cy={-6} r={5} fill={RED} transform="rotate(8 84 8)" />
  </g>
);

const Confetti = () => (
  <g strokeWidth={0}>
    <rect x={6} y={20} width={7} height={4} rx={1} fill={RED} transform="rotate(-30 9 22)" />
    <rect x={112} y={52} width={7} height={4} rx={1} fill={GOLD} transform="rotate(40 115 54)" />
    <rect x={4} y={62} width={6} height={4} rx={1} fill="#7ee08a" transform="rotate(20 7 64)" />
    <circle cx={20} cy={8} r={3} fill="#b388ff" />
    <circle cx={118} cy={80} r={3} fill={TEAR} />
    <rect x={106} y={100} width={7} height={4} rx={1} fill="#b388ff" transform="rotate(-20 109 102)" />
  </g>
);

const Sunglasses = () => (
  <g stroke={INK} strokeWidth={3} strokeLinejoin="round">
    <path d="M28 42H100" />
    <path d="M32 42H60V50Q60 62 46 62Q32 62 32 50Z" fill="#11172e" />
    <path d="M68 42H96V50Q96 62 82 62Q68 62 68 50Z" fill="#11172e" />
    <path d="M38 47L46 47M74 47L82 47" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" opacity={0.7} />
  </g>
);

// ---------- the stickers ----------

interface Art {
  palette?: Palette;
  face: ReactNode;
  /** drawn behind the body */
  back?: ReactNode;
}

const ART: Record<string, Art> = {
  hi: {
    face: (
      <>
        <OpenEyes />
        <Grin w={15} h={14} y={68} />
        <Cheeks />
        <Wave transform="translate(106 40) rotate(15)" />
      </>
    ),
  },
  happy: {
    face: (
      <>
        <HappyEyes />
        <Smile w={18} y={68} />
        <Cheeks />
      </>
    ),
  },
  lol: {
    face: (
      <>
        <SqueezedEyes />
        <Grin w={22} h={22} y={64} />
        <Tear x={30} y={52} />
        <Tear x={98} y={52} />
      </>
    ),
  },
  love: {
    face: (
      <>
        <Heart x={48} y={50} s={11} />
        <Heart x={80} y={50} s={11} />
        <Grin w={15} h={13} y={70} />
        <Cheeks />
      </>
    ),
    back: (
      <>
        <Heart x={112} y={16} s={7} />
        <Heart x={10} y={30} s={5} />
      </>
    ),
  },
  wink: {
    face: (
      <>
        <Eye x={48} y={50} />
        <path d="M71 52Q80 43 89 52" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <path d="M50 70Q64 82 80 66" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <Cheeks />
      </>
    ),
  },
  cool: {
    face: (
      <>
        <Sunglasses />
        <path d="M50 74Q66 82 80 70" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
      </>
    ),
  },
  kiss: {
    face: (
      <>
        <Eye x={48} y={50} />
        <path d="M71 52Q80 43 89 52" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <path d="M60 66Q70 69 62 74Q70 78 60 82" fill="none" stroke={INK} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        <Cheeks />
        <Heart x={98} y={76} s={8} />
      </>
    ),
  },
  shy: {
    face: (
      <>
        <ClosedEyes y={52} />
        <Smile w={10} y={72} />
        <Cheeks o={1} />
        <g stroke={CHEEK} strokeWidth={2} strokeLinecap="round">
          <path d="M29 62L27 67M35 62L33 67M93 62L91 67M99 62L97 67" />
        </g>
      </>
    ),
  },
  tongue: {
    face: (
      <>
        <Eye x={48} y={50} />
        <path d="M88 43L74 50L88 57" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
        <path d="M46 68Q64 80 82 68" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <path d="M60 73Q58 88 68 88Q76 88 74 73" fill={TONGUE} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
        <path d="M67 76V83" stroke="#d63a5a" strokeWidth={2} strokeLinecap="round" />
      </>
    ),
  },
  wow: {
    face: (
      <>
        <Brows kind="up" />
        <OpenEyes r={10} />
        <OMouth rx={8} ry={10} y={76} />
      </>
    ),
  },
  think: {
    face: (
      <>
        <path d="M38 36L56 38M72 32Q81 26 90 32" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <OpenEyes look={3} />
        <path d="M54 74H70" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <PointChin transform="translate(46 88)" />
      </>
    ),
  },
  sad: {
    face: (
      <>
        <Brows kind="sad" />
        <OpenEyes r={8.5} />
        <Frown y={80} />
        <Tear x={36} y={60} s={0.9} />
      </>
    ),
  },
  cry: {
    face: (
      <>
        <ClosedEyes y={48} />
        <path d="M44 82Q64 64 84 82Z" fill={MOUTH} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
        <path d="M40 54Q36 70 38 96" fill="none" stroke={TEAR} strokeWidth={7} strokeLinecap="round" />
        <path d="M88 54Q92 70 90 96" fill="none" stroke={TEAR} strokeWidth={7} strokeLinecap="round" />
      </>
    ),
  },
  angry: {
    palette: 'red',
    face: (
      <>
        <Brows kind="angry" />
        <OpenEyes r={8} />
        <Frown w={14} y={80} />
        <g fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round">
          <path d="M98 14Q104 8 110 14M94 22Q100 18 104 22" />
        </g>
      </>
    ),
  },
  scared: {
    face: (
      <>
        <Brows kind="up" />
        <OpenEyes r={11} />
        <ellipse cx={64} cy={78} rx={10} ry={13} fill={MOUTH} stroke={INK} strokeWidth={3} />
        <Sweat x={100} y={24} />
        <g stroke={INK} strokeWidth={2.5} strokeLinecap="round" opacity={0.5}>
          <path d="M30 28V38M38 24V32M90 24V32" />
        </g>
      </>
    ),
  },
  sleep: {
    face: (
      <>
        <ClosedEyes />
        <ellipse cx={64} cy={74} rx={6} ry={5} fill={MOUTH} stroke={INK} strokeWidth={3} />
        <Zzz />
      </>
    ),
  },
  party: {
    back: <Confetti />,
    face: (
      <>
        <HappyEyes />
        <Grin w={18} h={16} y={66} />
        <Cheeks />
        <PartyHat />
      </>
    ),
  },
  like: {
    face: (
      <>
        <OpenEyes />
        <Smile w={16} y={70} />
        <Cheeks />
        <ThumbUp transform="translate(104 84) rotate(-8)" />
      </>
    ),
  },
  rich: {
    palette: 'green',
    face: (
      <>
        <Coin x={48} y={50} r={12} />
        <Coin x={80} y={50} r={12} />
        <Grin w={18} h={15} y={70} />
      </>
    ),
    back: (
      <>
        <Coin x={112} y={20} r={9} />
        <Coin x={12} y={96} r={7} />
      </>
    ),
  },
  star: {
    palette: 'gold',
    face: (
      <>
        <Star x={48} y={50} r={13} fill="#fff6c9" />
        <Star x={80} y={50} r={13} fill="#fff6c9" />
        <Grin w={17} h={16} y={68} />
      </>
    ),
    back: (
      <>
        <Star x={112} y={18} r={8} />
        <Star x={14} y={34} r={6} />
      </>
    ),
  },
  facepalm: {
    face: (
      <>
        <Eye x={80} y={50} r={8} />
        <Frown w={10} y={80} />
        <Palm transform="translate(50 62) rotate(-10)" />
      </>
    ),
  },
  heart: {
    face: (
      <>
        <HappyEyes />
        <Smile w={14} y={70} />
        <Cheeks />
        <g transform="translate(96 82)">
          <Heart x={0} y={0} s={16} />
        </g>
      </>
    ),
  },
  dead: {
    face: (
      <>
        <XEyes />
        <path d="M46 76Q52 70 58 76T70 76T82 76" fill="none" stroke={INK} strokeWidth={4} strokeLinecap="round" />
        <g fill="none" stroke={GOLD} strokeWidth={3} strokeLinecap="round">
          <ellipse cx={64} cy={6} rx={26} ry={6} />
        </g>
      </>
    ),
  },
  ok: {
    face: (
      <>
        <Eye x={48} y={50} />
        <path d="M71 52Q80 43 89 52" fill="none" stroke={INK} strokeWidth={4.5} strokeLinecap="round" />
        <Smile w={14} y={70} />
        <Cheeks />
        <OkHand transform="translate(100 84)" />
      </>
    ),
  },
};

/** One built-in sticker by its key ("happy", not "tg:happy"). */
export function StickerArt({ name, size = 128, className }: { name: string; size?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const art = ART[name] ?? ART.happy!;
  const [top, bottom, edge] = PALETTES[art.palette ?? 'blue'];
  return (
    <svg className={className} width={size} height={size} viewBox="-6 -12 140 140" role="img" aria-hidden="true">
      <defs>
        <linearGradient id={`b${uid}`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      {art.back}
      <path d={BODY} fill={`url(#b${uid})`} stroke={edge} strokeWidth={3.5} strokeLinejoin="round" />
      <ellipse cx={40} cy={26} rx={14} ry={7} fill="#fff" opacity={0.35} transform="rotate(-20 40 26)" />
      {art.face}
    </svg>
  );
}
