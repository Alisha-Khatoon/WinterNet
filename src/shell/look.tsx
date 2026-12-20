// The look of the app: logo, the clothesline along the top, icons, and the
// small controls (number stepper, code boxes) every screen shares.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Category } from '../../shared/domain';

// ---- icons: 24 px line drawings, coloured by the text around them

const PATHS = {
  box: <><path d="M3.5 8 12 3.5 20.5 8v8.5L12 21l-8.5-4.5z" /><path d="M3.5 8 12 12.5 20.5 8M12 12.5V21" /></>,
  house: <><path d="M3.5 11 12 4l8.5 7" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5.5h4V20" /></>,
  bed: <><path d="M3 18.5V7M3 15h18v3.5M21 15v-2a3 3 0 0 0-3-3h-7v5" /><circle cx="7" cy="11.5" r="1.8" /></>,
  pin: <><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  route: <><circle cx="6" cy="18.5" r="2.5" /><circle cx="18" cy="5.5" r="2.5" /><path d="M8.5 18.5H15a3.5 3.5 0 0 0 0-7H9a3 3 0 0 1 0-6h6.5" /></>,
  shield: <><path d="M12 3 4.5 6v5.5c0 4.7 3.2 7.9 7.5 9.5 4.3-1.6 7.5-4.8 7.5-9.5V6z" /><path d="m8.8 12 2.3 2.3 4.3-4.6" /></>,
  speaker: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" /></>,
  chat: <path d="M4 5h16v11.5H10L5.5 20.5V16.5H4z" />,
  phone: <path d="M6 3.5h3.5l1.5 4.5-2.2 1.6a11 11 0 0 0 5.6 5.6L16 13l4.5 1.5V18a2.5 2.5 0 0 1-2.7 2.5C10.5 20 4 13.5 3.5 6.2A2.5 2.5 0 0 1 6 3.5z" />,
  target: <><circle cx="12" cy="12" r="6" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" /></>,
  down: <path d="m6 9.5 6 6 6-6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  stop: <rect x="7" y="7" width="10" height="10" rx="2.5" />,
  edit: <><path d="M4.5 19.5h4l10-10-4-4-10 10z" /><path d="m13 7 4 4" /></>,
} satisfies Record<string, ReactNode>;

export function Icon({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

export function Logo() {
  return (
    <svg className="icon" width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
      <path d="M10 18 7 31h7l3-12z" fill="#3cc08c" />
      <path d="M19 19l1.5 14h8L25 16z" fill="#1b8256" />
      <path d="m20.3 29 7.6-.1" stroke="#fff" strokeWidth="1.8" />
      <ellipse cx="18" cy="12" rx="11.5" ry="6" fill="none" stroke="#1b8256" strokeWidth="6.5" />
      <path d="M8.5 15.5c5 4 14 4 19 0" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="3 3" />
    </svg>
  );
}

// ---- warm clothes, each drawn hanging from (0, 0) where its peg is

const GREEN = '#3cc08c';
const BLUE = '#56b6ec';
const YELLOW = '#ffc845';
const CORAL = '#ff8e77';
const RED = '#ec5b4f';
const WHITE = '#fff';

const Peg = ({ x = 0 }: { x?: number }) => <rect x={x - 3} y="-9" width="6" height="18" rx="3" fill="#e3b778" />;
const Zigzag = ({ y }: { y: number }) => (
  <path d={`M-24 ${y}${'l6-6l6 6'.repeat(4)}`} fill="none" stroke={WHITE} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
);
type Look = { c: string; trim?: string };

const Sweater = ({ c }: Look) => (
  <>
    <path d="M-15 4Q0 14 15 4L30 10 50 50 38 57 28 40V80Q0 86-28 80V40L-38 57-50 50-30 10Z" fill={c} stroke={c} strokeWidth="7" strokeLinejoin="round" />
    <Zigzag y={50} />
    <path d="M-28 60H28M-28 80Q0 86 28 80" stroke={WHITE} strokeWidth="3" strokeDasharray="2 5" strokeLinecap="round" fill="none" />
    <Peg x={-22} /><Peg x={22} />
  </>
);
const Scarf = ({ c, trim = WHITE }: Look) => (
  <>
    <path d="M-21-2h18v70h-18zM3-2h19v98H3z" fill={c} stroke={c} strokeWidth="4" strokeLinejoin="round" />
    <path d="M-21 46h18M-21 54h18M3 70h19M3 79h19M3 22h19" stroke={trim} strokeWidth="4" />
    <path d="M-19 72v9M-12 72v9M-5 72v9M5 100v9M12 100v9M20 100v9" stroke={c} strokeWidth="3" strokeLinecap="round" />
    <Peg />
  </>
);
const Mitten = ({ c, x, side }: Look & { x: number; side: 1 | -1 }) => (
  <g transform={`translate(${x} 0)`}>
    <path d={`M${10 * side} 30q${14 * side}-6 ${13 * side} 5q-1 9 ${-12 * side} 11z`} fill={c} stroke={c} strokeWidth="4" strokeLinejoin="round" />
    <path d="M-12 10h24v30q0 18-12 18t-12-18z" fill={c} stroke={c} strokeWidth="4" strokeLinejoin="round" />
    <path d="M-13 8h26v10h-26z" fill={WHITE} stroke={WHITE} strokeWidth="4" strokeLinejoin="round" />
    <path d="M0 44c-7-5-7-11-3-11 2 0 3 2 3 3 0-1 1-3 3-3 4 0 4 6-3 11z" fill={WHITE} />
    <Peg />
  </g>
);
const Mittens = ({ c }: Look) => <><Mitten c={c} x={-27} side={-1} /><Mitten c={c} x={27} side={1} /></>;
const Sock = ({ c, x }: Look & { x: number }) => (
  <g transform={`translate(${x} 0)`}>
    <path d="M-9 6H9v34q0 6 8 10 13 7 4 14-7 5-19-1-11-6-11-17z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-10 6h20v8h-20z" fill={WHITE} stroke={WHITE} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-9 24H9M-9 32H9" stroke={WHITE} strokeWidth="3" />
    <Peg />
  </g>
);
const Socks = ({ c }: Look) => <><Sock c={c} x={-19} /><Sock c={c} x={19} /></>;
const Beanie = ({ c }: Look) => (
  <>
    <circle cx="0" cy="14" r="11" fill={WHITE} />
    <path d="M-30 60q0-40 30-40t30 40z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <Zigzag y={48} />
    <rect x="-36" y="56" width="72" height="17" rx="8.5" fill={WHITE} />
    <path d="M-24 60v9M-12 60v9M0 60v9M12 60v9M24 60v9" stroke={c} strokeWidth="3" strokeLinecap="round" />
    <Peg />
  </>
);
const Blanket = ({ c, trim = YELLOW }: Look) => (
  <>
    <path d="M-64 0H64V86q-16 8-32 0t-32 0-32 0-32 0Z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-40 0v86M0 0v86M40 0v86" stroke={WHITE} strokeWidth="7" opacity="0.75" />
    <path d="M-64 26H64M-64 58H64" stroke={trim} strokeWidth="7" opacity="0.65" />
    <path d="M-56 94v8M-40 92v8M-24 94v8M-8 92v8M8 94v8M24 92v8M40 94v8M56 92v8" stroke={c} strokeWidth="3" strokeLinecap="round" />
    <Peg x={-52} /><Peg /><Peg x={52} />
  </>
);

const Jacket = ({ c, trim = WHITE }: Look) => (
  <>
    <path d="M-15 4Q0 12 15 4L30 10 48 54 36 61 28 44V84H-28V44L-36 61-48 54-30 10Z" fill={c} stroke={c} strokeWidth="7" strokeLinejoin="round" />
    <path d="M0 12v74" stroke={trim} strokeWidth="4" strokeLinecap="round" strokeDasharray="1 6" />
    <path d="M-28 34h19M9 34h19M-28 54h19M9 54h19" stroke={trim} strokeWidth="3" strokeLinecap="round" opacity="0.8" />
    <path d="M-15 5Q0 16 15 5" stroke={trim} strokeWidth="5" strokeLinecap="round" fill="none" />
    <Peg x={-22} /><Peg x={22} />
  </>
);
const Thermals = ({ c }: Look) => (
  <>
    <path d="M-13 4Q0 14 13 4L24 8 34 46 24 50 20 34V58H-20V34L-24 50-34 46-24 8Z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-18 66H18L21 100H7L0 80-7 100H-21Z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" opacity="0.8" />
    <Peg x={-18} /><Peg x={18} />
  </>
);
const Shawl = ({ c, trim = YELLOW }: Look) => (
  <>
    <path d="M-52 0H52L26 74q-26 14-52 0Z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-44 20H44M-36 42H36" stroke={trim} strokeWidth="6" opacity="0.75" />
    <path d="M-24 82v10M-12 86v10M0 87v10M12 86v10M24 82v10" stroke={c} strokeWidth="3" strokeLinecap="round" />
    <Peg x={-42} /><Peg x={42} />
  </>
);
const Shoe = ({ c }: Look) => (
  <>
    <path d="M-34 20h24q4 16 18 20l22 7q10 4 8 18H-36q-4-22 2-45z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-38 66h78" stroke={YELLOW} strokeWidth="9" strokeLinecap="round" />
    <path d="m-6 32 10-6M4 40l10-7M-34 30h18" stroke={WHITE} strokeWidth="3.5" strokeLinecap="round" />
  </>
);
const SleepingBag = ({ c, trim = WHITE }: Look) => (
  <>
    <rect x="-27" y="2" width="54" height="94" rx="25" fill={c} stroke={c} strokeWidth="5" />
    <path d="M-17 30q0-20 17-20t17 20-17 14-17-14z" fill={trim} />
    <path d="M-27 60h54M-27 76h54" stroke={trim} strokeWidth="4" opacity="0.7" />
  </>
);
const Mat = ({ c, trim = WHITE }: Look) => (
  <>
    <path d="M-40 30H40V72H-40z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M-24 30v42M-6 30v42M12 30v42" stroke={trim} strokeWidth="4" opacity="0.7" />
    <circle cx="38" cy="51" r="22" fill={c} stroke={trim} strokeWidth="3" />
    <path d="M38 51m0-12a12 12 0 1 1-12 12M38 45a6 6 0 1 1-6 6" fill="none" stroke={trim} strokeWidth="3" strokeLinecap="round" />
  </>
);
const Bottle = ({ c, trim = WHITE }: Look) => (
  <>
    <path d="M-8 4H8V18H-8z" fill={trim} stroke={c} strokeWidth="4" strokeLinejoin="round" />
    <path d="M-12 18H12q16 6 16 24v34q0 18-18 18h-20q-18 0-18-18V42q0-18 16-24z" fill={c} stroke={c} strokeWidth="5" strokeLinejoin="round" />
    <path d="M0 76c-14-10-14-22-6-22 4 0 6 4 6 6 0-2 2-6 6-6 8 0 8 12-6 22z" fill={trim} />
  </>
);

const PICTURES: Record<Category, [What: (look: Look) => ReactNode, c: string, size?: number, trim?: string]> = {
  BLANKET: [Blanket, BLUE, 0.72],
  ADULT_JACKET: [Jacket, GREEN],
  KIDS_JACKET: [Jacket, CORAL, 0.78],
  SWEATER: [Sweater, BLUE],
  SOCKS: [Socks, CORAL, 1.1],
  CAP: [Beanie, GREEN, 1.1],
  GLOVES: [Mittens, CORAL],
  SCARF: [Scarf, YELLOW, 0.9, CORAL],
  SHAWL: [Shawl, CORAL, 0.9],
  THERMAL: [Thermals, YELLOW, 0.9],
  SHOES: [Shoe, GREEN, 1.1],
  SLEEPING_BAG: [SleepingBag, BLUE, 0.95],
  MAT: [Mat, GREEN],
  HOT_WATER_BOTTLE: [Bottle, CORAL, 0.95],
};

/** A little drawing of an item. */
export function ItemPicture({ category, size = 52 }: { category: string; size?: number }) {
  const [What, c, scale = 1, trim] = PICTURES[category as Category] ?? [Socks, BLUE, 1.1]; // an old kind
  return (
    <svg className="item-picture" width={size} height={size} viewBox="-58 -12 116 116" aria-hidden="true">
      <g transform={`translate(0 ${(1 - scale) * 44}) scale(${scale})`}><What c={c} trim={trim} /></g>
    </svg>
  );
}

type Hung = [x: number, What: (look: Look) => ReactNode, c: string, trim?: string];
const BIG_LINE: Hung[] = [
  [66, Socks, BLUE], [190, Sweater, GREEN], [322, Scarf, YELLOW, CORAL], [440, Mittens, CORAL], [590, Blanket, BLUE],
  [740, Beanie, GREEN], [872, Sweater, CORAL], [1000, Mittens, BLUE], [1110, Scarf, GREEN], [1216, Socks, YELLOW],
];
const SMALL_LINE: Hung[] = [
  [60, Socks, BLUE], [170, Mittens, CORAL], [300, Beanie, YELLOW], [430, Scarf, GREEN], [560, Sweater, BLUE],
  [690, Socks, CORAL], [830, Blanket, GREEN], [970, Mittens, YELLOW], [1095, Sweater, CORAL], [1220, Beanie, BLUE],
];

/** Warm clothes on a line, swaying: tall on the front pages, low in the app. */
export function Clothesline({ tall = false }: { tall?: boolean }) {
  const [height, end, middle, size] = tall ? [152, 16, 100, 0.86] : [74, 12, 46, 0.46];
  // Laid out to the real width, so nothing at either edge is cut in half.
  const box = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(1280);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // clientWidth is in the page's own pixels, also when the page is zoomed.
    const measure = () => setW(Math.max(240, Math.round(el.clientWidth || el.getBoundingClientRect().width)));
    measure();
    const look = new ResizeObserver(measure);
    look.observe(el);
    return () => look.disconnect();
  }, []);
  // In from each edge by half a thing, and fewer things on a narrow screen.
  const all = tall ? BIG_LINE : SMALL_LINE;
  const [edge, gap] = tall ? [64, 118] : [36, 70];
  const n = Math.max(2, Math.min(all.length, Math.floor((w - 2 * edge) / gap) + 1));
  const hung = Array.from({ length: n }, (_, k) => ({ x: edge + (k * (w - 2 * edge)) / (n - 1), thing: all[Math.round((k * (all.length - 1)) / (n - 1))] }));
  // The height of the sagging line at x, so each thing hangs from it.
  const at = (x: number) => {
    const t = (x + 20) / (w + 40);
    return (1 - t) ** 2 * end + 2 * t * (1 - t) * middle + t ** 2 * end;
  };
  return (
    <svg ref={box} className="clothesline" style={{ height }} viewBox={`0 0 ${w} ${height}`} aria-hidden="true">
      <path className="loose" d={`M-20 ${end - 9}Q${w / 2} ${(middle - end) * 0.45 + end - 9} ${w + 20} ${end - 9}`} fill="none" stroke={BLUE} strokeWidth="2" />
      <path d={`M-20 ${end}Q${w / 2} ${middle} ${w + 20} ${end}`} fill="none" stroke="#d9a45f" strokeWidth="2.5" />
      {hung.map(({ x, thing: [, What, c, trim] }, i) => (
        <g key={i} transform={`translate(${x} ${at(x)}) scale(${size})`}>
          <g className="sway" style={{ animationDuration: `${2.6 + ((i * 7) % 5) * 0.35}s`, animationDelay: `-${i * 0.7}s` }}><What c={c} trim={trim} /></g>
        </g>
      ))}
    </svg>
  );
}

/** A hat and a scarf, for the cold alert. */
export function WarmThings() {
  return (
    <svg className="warm-things" width="176" height="160" viewBox="-62 -14 196 178" aria-hidden="true">
      <g transform="translate(0 4) scale(1.35)"><g className="sway"><Beanie c={GREEN} /></g></g>
      <g transform="translate(98 4) scale(1.35)"><g className="sway" style={{ animationDelay: '-1.5s' }}><Scarf c={RED} /></g></g>
    </svg>
  );
}

// ---- small controls

/** Moving sound bars. */
export function SoundWave() {
  return (
    <svg className="sound" width="51" height="28" viewBox="0 0 51 28" aria-hidden="true">
      {[8, 14, 24, 12, 20, 26, 10, 18, 8].map((h, i) => (
        <rect key={i} className="sound-bar" style={{ animationDelay: `-${i * 0.13}s` }} x={i * 6} y={14 - h / 2} width="3.5" height={h} rx="1.7" fill={BLUE} />
      ))}
    </svg>
  );
}

/** A number in a circle, or an icon. */
export function Disc({ children, tone = 'sky' }: { children: ReactNode; tone?: 'sky' | 'green' | 'red' | 'white' | 'blue' }) {
  return <span className={`disc ${tone}`}>{children}</span>;
}

const stillMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A number that counts to its new value instead of jumping. */
export function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const from = last.current;
    const start = performance.now();
    const ms = stillMotion() ? 0 : 700;
    let frame = 0;
    const tick = (now: number) => {
      const t = ms ? Math.min(1, (now - start) / ms) : 1;
      last.current = Math.round(from + (value - from) * (1 - (1 - t) ** 3));
      setShown(last.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

/** Grey shapes where the cards will be, while the first data loads. */
export function Waiting() {
  return (
    <div role="status" aria-label="Loading">
      <div className="waiting" style={{ height: 128 }} />
      <div className="waiting" style={{ height: 248 }} />
    </div>
  );
}

/** − 20 +, where the number can also be typed. Hold − or + to go faster. */
export function Stepper({ value, onChange, min = 0, max = 99999, label, disabled = false, unit = '' }: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label: string;
  disabled?: boolean;
  unit?: string;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const latest = useRef<{ step: (by: number) => boolean }>({ step: () => false });
  useEffect(() => {
    latest.current = {
      step: (by) => {
        const next = clamp(value + by);
        if (next !== value && !disabled) onChange(next);
        return next !== value && !disabled;
      },
    };
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const press = (by: number) => ({
    onPointerDown: () => {
      stop();
      held.current = false;
      const again = () => {
        held.current = true;
        if (latest.current.step(by)) timer.current = setTimeout(again, 70);
      };
      timer.current = setTimeout(again, 420);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // The click that ends a long press has already been counted.
    onClick: () => {
      if (!held.current) latest.current.step(by);
      held.current = false;
    },
  });
  return (
    <span className={`stepper${disabled ? ' off' : ''}`}>
      <button type="button" aria-label={`Less: ${label}`} disabled={disabled || value <= min} {...press(-1)}>−</button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        value={`${value}${unit}`}
        style={{ width: `${Math.max(2, String(value).length + unit.length) + 1}ch` }}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0))}
      />
      <button type="button" aria-label={`More: ${label}`} disabled={disabled || value >= max} {...press(1)}>+</button>
    </span>
  );
}

/** Four boxes for a handover code. One real input lies on top of them, so typing and pasting just work. */
export function CodeInput({ value, onChange, label, disabled = false, wrong = 0 }: { value: string; onChange: (code: string) => void; label: string; disabled?: boolean; /** Goes up with each wrong code, which shakes the boxes. */ wrong?: number }) {
  return (
    <span key={wrong} className={`code-input${wrong ? ' wrong' : ''}`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`code-box${value[i] ? ' full' : ''}${i === value.length ? ' next' : ''}`} aria-hidden="true">{value[i] ?? ''}</span>
      ))}
      <input
        aria-label={label}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
      />
    </span>
  );
}

export function Toggle({ on, onChange, children, disabled = false }: { on: boolean; onChange: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" className="toggle" aria-checked={on} disabled={disabled} onClick={onChange}>
      {children}
      <span className="toggle-track" aria-hidden="true" />
    </button>
  );
}
