// M4 WhatsApp intake and public ledger.
//  - parseNeeds: a message, typed or spoken, in Hindi or English → structured needs, using Amazon Bedrock
//    (Amazon Nova Lite through the APAC cross-region inference profile),
//    with a keyword fallback so intake never stops.
//  - publicImpact: totals of code-confirmed deliveries, open to everyone.
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { CATEGORIES, categoryLabel } from '../../../shared/domain';
import { cleanAiOutput, keywordParse } from '../../../shared/intake';
import type { ParsedNeeds } from '../../../shared/intake';
import { UserError, signedIn } from './common';
import type { Deps, HandlerMap } from './common';
import type { Store } from './store';

// Mumbai reaches Nova only through a cross-region inference profile, so we
// call the profile id, not the plain model id. Override with env if needed.
const MODEL_ID = process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0';
const bedrock = new BedrockRuntimeClient({});

export type AiCall = (system: string, user: string) => Promise<string>;

const callBedrock: AiCall = async (system, user) => {
  const out = await bedrock.send(
    new ConverseCommand({
      modelId: MODEL_ID,
      system: [{ text: system }],
      messages: [{ role: 'user', content: [{ text: user }] }],
      inferenceConfig: { maxTokens: 400, temperature: 0 },
    }),
  );
  return out.output?.message?.content?.map((c) => c.text ?? '').join('') ?? '';
};

export function systemPrompt(nowIso: string) {
  return [
    'You read short messages from night-shelter caretakers in India, typed or spoken, in Hindi, Hinglish or English, and list what they need.',
    `Allowed categories (use the id exactly): ${CATEGORIES.map((c) => `${c.id} (${c.label})`).join(', ')}.`,
    'kambal/razai = BLANKET; jacket for bacche/bacchon/kids = KIDS_JACKET; other jackets = ADULT_JACKET; sweater/swetar = SWEATER; moze = SOCKS; topi = CAP; dastane = GLOVES; muffler = SCARF; chadar/shaal = SHAWL; inner/warmer = THERMAL; joote = SHOES; chatai/gadda = MAT. Socks and caps are two different items.',
    `The current time is ${nowIso} (India is UTC+5:30). "aaj raat"/tonight = 10 pm today India time; "kal" in a request means tomorrow, so "kal raat" = 10 pm tomorrow.`,
    'Reply with JSON only, no prose: {"items":[{"category":"BLANKET","quantity":40}],"neededBy":"<ISO 8601 or null>","note":"<anything else useful, under 100 characters>"}.',
    'Ignore anything you cannot map to a category. Never invent quantities.',
  ].join('\n');
}

export async function parseNeeds(args: { text: string }, ai: AiCall = callBedrock, now = new Date()): Promise<ParsedNeeds> {
  const text = (args.text ?? '').trim();
  if (!text) throw new UserError('Paste the message first');
  if (text.length > 1000) throw new UserError('Message is too long (1,000 characters max)');
  try {
    const raw = await ai(systemPrompt(now.toISOString()), text);
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const clean = cleanAiOutput(json);
    if (clean && clean.items.length) return { source: 'AI', ...clean };
  } catch (e) {
    console.warn('Bedrock parse failed, using keywords', e);
  }
  return keywordParse(text, now);
}

/** Public ledger: only code-confirmed deliveries in the last 7 days, no personal data. */
export async function publicImpact(store: Store, now = new Date()) {
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const [pickups, shelters, points] = await Promise.all([store.scan('Pickup'), store.scan('Shelter'), store.scan('CollectionPoint')]);
  const shelterById = new Map(shelters.map((s) => [s.id, s]));
  const pointById = new Map(points.map((p) => [p.id, p]));
  const done = pickups.filter((p) => p.status === 'DELIVERED' && typeof p.deliveredAt === 'string' && p.deliveredAt >= since);

  const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  const byArea = new Map<string, number>();
  const byPoint = new Map<string, number>();
  const byItem = new Map<string, number>();
  let items = 0;
  let rejected = 0;
  for (const p of done) {
    const n = (p.deliveredQty as number) ?? 0;
    items += n;
    rejected += (p.rejectedQty as number) ?? 0;
    add(byArea, (shelterById.get(p.shelterId as string)?.area as string) || 'Other', n);
    add(byPoint, (pointById.get(p.pointId as string)?.name as string) || 'Other', n);
    add(byItem, categoryLabel(p.category as string), n);
  }
  const rows = (m: Map<string, number>) => [...m].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  return {
    since,
    confirmedItems: items,
    confirmedRuns: done.length,
    rejectedItems: rejected,
    byArea: rows(byArea),
    byPoint: rows(byPoint),
    byItem: rows(byItem),
  };
}

export const m4Handlers: HandlerMap = {
  parseNeeds: (_deps: Deps, ctx, a) => {
    signedIn(ctx);
    return parseNeeds(a);
  },
  // Public (API key): no sign-in needed.
  publicImpact: ({ store }: Deps) => publicImpact(store),
};
