// M4 intake helpers shared by the Lambda and the tests.
import { tenPm } from './deadline';
import { isCategory } from './domain';
import type { Category } from './domain';

export interface ParsedItem {
  category: Category;
  quantity: number;
}

export interface ParsedNeeds {
  source: 'AI' | 'KEYWORDS';
  items: ParsedItem[];
  neededBy: string | null;
  note: string;
}

// Words people actually type or say, in Hinglish, Hindi and English. The more
// exact kind comes first. Hindi is written here without nukta dots (see plain()).
const WORDS: { category: Category; words: string }[] = [
  { category: 'KIDS_JACKET', words: "(?:bacch?o?n?|bach?che|baccho|kids?|children|child)(?:'s)?\\s*(?:ki|ke|ka|for)?\\s*(?:liye\\s*)?(?:jackets?|jaket|coats?)|(?:jacket|jaket)s?\\s*(?:for)?\\s*(?:kids?|bacch?on?|bach?che|children)|(?:बच्चों|बच्चो|बच्चे|किड्स|किड)\\s*(?:की|के|का|वाली|वाले)?\\s*(?:लिए\\s*)?(?:जैकेट्स|जैकेट|जैकिट|कोट)" },
  { category: 'BLANKET', words: 'kamb[ae]l|blankets?|razai|rajai|ra?zaai|kamal|कंबलों|कंबल|कम्बलों|कम्बल|रजाइयां|रजाई|ब्लैंकेट्स|ब्लैंकेट|ब्लेंकेट' },
  { category: 'ADULT_JACKET', words: 'jackets?|jaket|coats?|जैकेट्स|जैकेट|जैकिट|कोट' },
  { category: 'SWEATER', words: 'sweaters?|swetar|sweatar|jumpers?|cardigans?|pullovers?|स्वेटर्स|स्वेटरों|स्वेटर|स्वैटर' },
  { category: 'SOCKS', words: 'socks?|moz[ae]y?|mauz[ae]|mauje|मोजे|मौजे|मोजों|मौजों|जुराबें|जुराब|सॉक्स' },
  { category: 'CAP', words: 'caps?|topiyan|topiyaan|topi|beanies?|टोपियां|टोपियों|टोपी|कैप्स|कैप' },
  { category: 'GLOVES', words: 'gloves?|dastan[ae]|mittens?|दस्ताने|दस्तानों|ग्लव्स|ग्लव्ज' },
  { category: 'SCARF', words: 'scarfs?|scarves|mufflers?|मफलर|स्कार्फ' },
  { category: 'SHAWL', words: 'shawls?|shaal|chadar|शॉल|शाल|चादरें|चादर' },
  { category: 'THERMAL', words: 'thermals?|inners?|warmers?|थर्मल्स|थर्मल|इनर|वार्मर' },
  { category: 'SHOES', words: 'shoes?|joot[ae]|jut[ae]|जूते|जूतों|जूता|शूज' },
  { category: 'SLEEPING_BAG', words: 'sleeping\\s*bags?|स्लीपिंग\\s*बैग्स|स्लीपिंग\\s*बैग' },
  { category: 'MAT', words: 'mats|chatai|mattress(?:es)?|gadd[ae]|चटाइयां|चटाई|गद्दे|गद्दा' }, // not "mat": in Hindi it means "don't"
  { category: 'HOT_WATER_BOTTLE', words: 'hot\\s*water\\s*(?:bottle|bag)s?|ग(?:र|र्)म\\s*पानी\\s*की\\s*(?:बोतलें|बोतल|थैली)|हॉट\\s*वॉटर\\s*(?:बैग|बॉटल)' },
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, dozen: 12,
  ek: 1, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, barah: 12, pandrah: 15,
  bees: 20, pachees: 25, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100,
  एक: 1, तीन: 3, चार: 4, पांच: 5, पाच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, पंद्रह: 15, पन्द्रह: 15, सोलह: 16, अठारह: 18,
  बीस: 20, पच्चीस: 25, तीस: 30, पैंतीस: 35, चालीस: 40, पैंतालीस: 45, पचास: 50, पचपन: 55, साठ: 60, सत्तर: 70, पचहत्तर: 75, अस्सी: 80, नब्बे: 90, सौ: 100, दर्जन: 12,
};
/** "do" is two, but also "give": it counts only right before an item. */
const TWO = ['do', 'दो'];

/** Lower case, Hindi digits as 0-9, and one way of writing each Hindi letter. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFC')
    .replace(/\u093c/g, '')
    .replace(/\u0901/g, '\u0902')
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x966));

const START = '(?<![\\p{L}\\p{M}\\p{N}])';
const END = '(?![\\p{L}\\p{M}\\p{N}])';
const ITEM = new RegExp(`${START}(?:${WORDS.map((w, i) => `(?<k${i}>${w.words})`).join('|')})${END}`, 'gu');
const NUMBER = new RegExp(`\\d{1,4}|${START}(?:${[...Object.keys(NUMBER_WORDS).map(plain), ...TWO].join('|')})${END}`, 'gu');
const CLOCK = /(\d{1,2})(?:[:.](\d{2}))?\s*(?:baje|bje|bajay|bajey|बजे|o'?\s?clock|p\.?m\b\.?|a\.?m\b\.?)/u;
const VALUES: Record<string, number> = Object.fromEntries(Object.entries(NUMBER_WORDS).map(([w, n]) => [plain(w), n]));

/** Every number with its place; "do sau" and "twenty five" become one number. */
function numbersIn(text: string) {
  const out: { at: number; end: number; n: number; two: boolean }[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const two = TWO.includes(m[0]);
    const n = two ? 2 : (VALUES[m[0]] ?? Number(m[0]));
    const last = out.at(-1);
    const next = last && /^[\s-]*$/.test(text.slice(last.end, m.index)) ? last : null;
    if (next && (n === 100 || n === 12) && /\D/.test(m[0]) && next.n < 100) Object.assign(next, { n: next.n * n, end: m.index + m[0].length, two: false });
    else if (next && /\D/.test(m[0]) && n < next.n && (next.n % 100 === 0 || (next.n >= 20 && next.n % 10 === 0 && n < 10))) Object.assign(next, { n: next.n + n, end: m.index + m[0].length, two: false });
    else out.push({ at: m.index, end: m.index + m[0].length, n, two });
  }
  return out;
}

/**
 * Our own reader, used when Bedrock is unavailable: each item takes the number
 * said before it, or else the one after it ("blankets 30"). Works without
 * commas, as speech has none. Intake never stops, and whoever asked checks the
 * result before it is saved.
 */
export function keywordParse(text: string, now = new Date()): ParsedNeeds {
  const said = plain(text).replace(new RegExp(CLOCK, 'gu'), (m) => ' '.repeat(m.length)); // "10 baje" is not ten of something
  const found = [...said.matchAll(ITEM)].map((m) => ({
    category: WORDS[Object.entries(m.groups!).findIndex(([, v]) => v !== undefined)].category,
    at: m.index,
    end: m.index + m[0].length,
  }));
  const numbers = numbersIn(said).filter((x) => !x.two || found.some((f) => f.at >= x.end && !said.slice(x.end, f.at).trim()));
  const used = new Set<object>();
  const items = new Map<Category, number>();
  found.forEach((f, i) => {
    const from = found[i - 1]?.end ?? 0;
    const to = found[i + 1]?.at ?? said.length;
    // A comma or a full stop ends what a number belongs to.
    const before = numbers.filter((x) => !used.has(x) && x.at >= from && x.end <= f.at && !/[,;।.\n]/.test(said.slice(x.end, f.at))).at(-1);
    const after = numbers.find((x) => !used.has(x) && x.at >= f.end && x.end <= to && /^[\s:=-]*$/.test(said.slice(f.end, x.at)));
    const number = before ?? after;
    if (!number || number.n < 1) return;
    used.add(number);
    items.set(f.category, (items.get(f.category) ?? 0) + number.n);
  });
  return { source: 'KEYWORDS', items: [...items].map(([category, quantity]) => ({ category, quantity })), neededBy: timeWords(text, now), note: '' };
}

/** "aaj raat"/"tonight" → 10 pm today, "kal" → 10 pm tomorrow, "subah 9 baje" → 9 am (India time). */
export function timeWords(text: string, now = new Date()): string | null {
  const t = plain(text);
  const has = (words: string) => new RegExp(`${START}(?:${words})${END}`, 'u').test(t);
  const tomorrow = has('kal|tomorrow|कल');
  const clock = CLOCK.exec(t);
  const morning = has('subah|savere|morning|सुबह|सवेरे');
  const evening = has('shaam|sham|evening|शाम');
  if (!clock && !tomorrow && !morning && !evening && !has('aaj|tonight|today|abhi|jaldi|urgent|आज|अभी|जल्दी|तुरंत')) return null;
  const tenToday = Date.parse(tenPm(now));
  // No hour said: morning means 9 am, evening 6 pm, anything else 10 pm.
  let hour = morning ? 9 : evening ? 18 : 22;
  if (clock && Number(clock[1]) <= 23) {
    hour = Number(clock[1]);
    const am = morning || /a\.?m/.test(clock[0]);
    if (!am && hour < 12) hour += 12;
    else if (am && hour === 12) hour = 0;
  }
  const at = tenToday + ((hour - 22) * 60 + Number(clock?.[2] ?? 0)) * 60_000 + (tomorrow ? 86_400_000 : 0);
  // A time that has passed today, with no day said, means the next one.
  const day = !tomorrow && (clock || morning || evening) && at < now.getTime() ? 86_400_000 : 0;
  return new Date(at + day).toISOString();
}

/** Validate what the AI returned; drop anything that isn't a known item. */
export function cleanAiOutput(raw: unknown): Omit<ParsedNeeds, 'source'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { items?: unknown; neededBy?: unknown; note?: unknown };
  if (!Array.isArray(r.items)) return null;
  // One row per item: the same item named twice is added up.
  const items = new Map<Category, number>();
  for (const it of r.items as { category?: unknown; quantity?: unknown }[]) {
    const q = Number(it?.quantity);
    if (isCategory(it?.category) && Number.isInteger(q) && q > 0 && q <= 10000) items.set(it.category, (items.get(it.category) ?? 0) + q);
  }
  const neededBy = typeof r.neededBy === 'string' && !Number.isNaN(Date.parse(r.neededBy)) ? new Date(r.neededBy).toISOString() : null;
  return { items: [...items].map(([category, quantity]) => ({ category, quantity })), neededBy, note: typeof r.note === 'string' ? r.note.slice(0, 200) : '' };
}
