import {
  Anchor,
  Atom,
  Award,
  Ban,
  BadgeCheck,
  Bell,
  Bird,
  Bomb,
  BookOpen,
  Bot,
  Brain,
  Bug,
  Cake,
  Camera,
  Cat,
  Cherry,
  Clover,
  Code,
  Coffee,
  Cpu,
  Crosshair,
  Crown,
  Diamond,
  Dog,
  Dumbbell,
  Eye,
  Feather,
  Fish,
  Flag,
  Flame,
  Flower2,
  Gamepad2,
  Gem,
  Ghost,
  Gift,
  Globe,
  GraduationCap,
  Hammer,
  Handshake,
  Headphones,
  Heart,
  Key,
  Leaf,
  LifeBuoy,
  Lightbulb,
  Lock,
  type LucideIcon,
  Medal,
  Megaphone,
  Moon,
  Mountain,
  Music,
  Palette,
  PawPrint,
  Pizza,
  Plane,
  Rainbow,
  Rocket,
  Shield,
  ShieldCheck,
  Siren,
  Skull,
  Smile,
  Snowflake,
  Sparkles,
  Star,
  Sun,
  Swords,
  Target,
  ThumbsUp,
  TriangleAlert,
  Trophy,
  Umbrella,
  WandSparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

/**
 * The built-in vector icons an admin can turn into a badge (Lucide, ISC licence — already a dependency of the app).
 * The key is also the key of its name in `t.awards.icons`.
 */
export const BADGE_ICONS: Record<string, LucideIcon> = {
  crown: Crown,
  star: Star,
  heart: Heart,
  shield: Shield,
  shieldCheck: ShieldCheck,
  flame: Flame,
  zap: Zap,
  gem: Gem,
  trophy: Trophy,
  award: Award,
  medal: Medal,
  rocket: Rocket,
  sparkles: Sparkles,
  badgeCheck: BadgeCheck,
  bug: Bug,
  code: Code,
  wrench: Wrench,
  headphones: Headphones,
  music: Music,
  camera: Camera,
  gamepad: Gamepad2,
  coffee: Coffee,
  leaf: Leaf,
  sun: Sun,
  moon: Moon,
  flag: Flag,
  skull: Skull,
  ban: Ban,
  alert: TriangleAlert,
  eye: Eye,
  key: Key,
  lock: Lock,
  handshake: Handshake,
  graduationCap: GraduationCap,
  book: BookOpen,
  brain: Brain,
  cat: Cat,
  dog: Dog,
  bird: Bird,
  fish: Fish,
  flower: Flower2,
  mountain: Mountain,
  anchor: Anchor,
  bell: Bell,
  bomb: Bomb,
  clover: Clover,
  cpu: Cpu,
  diamond: Diamond,
  dumbbell: Dumbbell,
  ghost: Ghost,
  gift: Gift,
  globe: Globe,
  hammer: Hammer,
  lightbulb: Lightbulb,
  palette: Palette,
  paw: PawPrint,
  pizza: Pizza,
  plane: Plane,
  smile: Smile,
  swords: Swords,
  target: Target,
  thumbsUp: ThumbsUp,
  umbrella: Umbrella,
  wand: WandSparkles,
  megaphone: Megaphone,
  siren: Siren,
  snowflake: Snowflake,
  cake: Cake,
  bot: Bot,
  rainbow: Rainbow,
  atom: Atom,
  feather: Feather,
  lifeBuoy: LifeBuoy,
  crosshair: Crosshair,
  cherry: Cherry,
};

/** "plate": a white icon on a coloured square with mild corners; "glyph": just the coloured icon on nothing */
export type BadgeStyle = 'plate' | 'glyph';

/** corner radius of the plate in the 96-unit square: about a fifth of the side, not a circle */
const PLATE_RADIUS = 20;

/**
 * A badge drawn from an icon. The preview in the admin panel and the file that is saved are the same
 * element, so what the admin sees is what everybody gets.
 */
export function BadgeGlyph({ icon, color, style, size = 40 }: { icon: string; color: string; style: BadgeStyle; size?: number }) {
  const Icon = BADGE_ICONS[icon] ?? Star;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      {style === 'plate' ? (
        <>
          <rect width="96" height="96" rx={PLATE_RADIUS} fill={color} />
          <Icon x={22} y={22} size={52} color="#fff" strokeWidth={2} />
        </>
      ) : (
        <Icon x={8} y={8} size={80} color={color} strokeWidth={2.25} />
      )}
    </svg>
  );
}

/** The icon badge as an SVG file's text (the server turns it into the same square PNG as any picture). */
export function badgeSvg(icon: string, color: string, style: BadgeStyle): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  // rendered into a detached node on the spot (called from a click, never while React is rendering)
  flushSync(() => root.render(<BadgeGlyph icon={icon} color={color} style={style} size={192} />));
  const svg = host.innerHTML;
  root.unmount();
  return svg;
}
