// M4 intake helpers shared by the Lambda and the tests.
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

// Words people actually type in Hindi, Hinglish and English.
const WORDS: { category: Category; re: RegExp }[] = [
  { category: 'KIDS_JACKET', re: /(bacch?o?n?|bach?che|baccho|kids?|children|child)\s*(ki|ke|ka|for)?\s*(jacket|jaket|jackets)|(jacket|jaket)s?\s*(for)?\s*(kids?|bacch?on?|bach?che|children)/i },
  { category: 'BLANKET', re: /kamb(a|e)l|kambal|blankets?|razai|rajai|ra?zaai|kamal/i },
  { category: 'ADULT_JACKET', re: /jackets?|jaket|coats?/i },
  { category: 'SWEATER', re: /sweaters?|swetar|sweatar|jumpers?|cardigans?/i },
  { category: 'SOCKS_CAPS', re: /socks?|moz[ae]y?|mauze|caps?|topi|topiyan|mufflers?|gloves?|dastane/i },
];

const NUMBER_WORDS: Record<string, number> = {
  ek: 1, one: 1, two: 2, // not "do": in Hindi it also means "give"
  teen: 3, three: 3, char: 4, chaar: 4, four: 4, panch: 5, paanch: 5, five: 5,
  das: 10, dus: 10, ten: 10, bees: 20, twenty: 20, tees: 30, thirty: 30, chalis: 40, chaalis: 40, forty: 40,
  pachas: 50, pachaas: 50, fifty: 50, sau: 100, hundred: 100,
};

/**
 * Fallback reader used when Bedrock is unavailable: finds "<number> <item>"
 * pairs and simple time words. Good enough that intake never stops; the
 * coordinator always checks the result before saving.
 */
export function keywordParse(text: string, now = new Date()): ParsedNeeds {
  const items = new Map<Category, number>();
  // Split into chunks like "40 kambal", "10 bacchon ki jacket".
  const chunks = text
    .toLowerCase()
    .replace(/[,;.\n]+/g, ' | ')
    .split(/\||\baur\b|\band\b|\+/);
  for (const chunk of chunks) {
    const num = chunk.match(/\d{1,4}/)?.[0] ?? Object.keys(NUMBER_WORDS).find((w) => new RegExp(`\\b${w}\\b`).test(chunk));
    if (!num) continue;
    const qty = /^\d+$/.test(num) ? Number(num) : NUMBER_WORDS[num];
    const hit = WORDS.find((w) => w.re.test(chunk));
    if (hit && qty > 0) items.set(hit.category, (items.get(hit.category) ?? 0) + qty);
  }
  return { source: 'KEYWORDS', items: [...items].map(([category, quantity]) => ({ category, quantity })), neededBy: timeWords(text, now), note: '' };
}

/** "aaj raat"/"tonight" → 10 pm today; "kal"/"tomorrow" → 10 pm tomorrow (India time). */
export function timeWords(text: string, now = new Date()): string | null {
  const t = text.toLowerCase();
  const tenPmIst = (daysAhead: number) => {
    const ist = new Date(now.getTime() + 5.5 * 3600_000);
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + daysAhead, 16, 30)); // 10 pm IST = 4:30 pm UTC
    return d.toISOString();
  };
  if (/\b(kal|tomorrow)\b/.test(t)) return tenPmIst(1);
  if (/\b(aaj|tonight|today|abhi|jaldi|urgent)\b/.test(t)) return tenPmIst(0);
  return null;
}

/** Validate what the AI returned; drop anything that isn't a known item. */
export function cleanAiOutput(raw: unknown): Omit<ParsedNeeds, 'source'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { items?: unknown; neededBy?: unknown; note?: unknown };
  if (!Array.isArray(r.items)) return null;
  const items: ParsedItem[] = [];
  for (const it of r.items as { category?: unknown; quantity?: unknown }[]) {
    const q = Number(it?.quantity);
    if (isCategory(it?.category) && Number.isInteger(q) && q > 0 && q <= 10000) items.push({ category: it.category, quantity: q });
  }
  const neededBy = typeof r.neededBy === 'string' && !Number.isNaN(Date.parse(r.neededBy)) ? new Date(r.neededBy).toISOString() : null;
  return { items, neededBy, note: typeof r.note === 'string' ? r.note.slice(0, 200) : '' };
}
