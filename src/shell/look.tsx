// The look of the app: logo, the clothesline along the top, icons, and the
// small controls (number stepper, code boxes) every screen shares.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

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
  // The height of the sagging line at x, so each thing hangs from it.
  const at = (x: number) => {
    const t = (x + 20) / 1320;
    return (1 - t) ** 2 * end + 2 * t * (1 - t) * middle + t ** 2 * end;
  };
  return (
    <svg className="clothesline" style={{ height }} viewBox={`0 0 1280 ${height}`} preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <path className="loose" d={`M-20 ${end - 9}Q640 ${(middle - end) * 0.45 + end - 9} 1300 ${end - 9}`} fill="none" stroke={BLUE} strokeWidth="2" />
      <path d={`M-20 ${end}Q640 ${middle} 1300 ${end}`} fill="none" stroke="#d9a45f" strokeWidth="2.5" />
      {(tall ? BIG_LINE : SMALL_LINE).map(([x, What, c, trim], i) => (
        <g key={x} transform={`translate(${x} ${at(x)}) scale(${size})`}>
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
      <g transform="translate(98 4) scale(1.35)"><g className="sway" style={{ animationDelay: '-1.5s' }}><Scarf c={CORAL} /></g></g>
    </svg>
  );
}

// ---- small controls

/** Moving sound bars. */
export function SoundWave() {
  return (
    <svg className="icon" width="87" height="28" viewBox="0 0 87 28" aria-hidden="true">
      {[6, 12, 20, 10, 24, 16, 8, 22, 14, 26, 12, 18, 8, 14, 6].map((h, i) => (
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
