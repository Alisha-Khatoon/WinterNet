// Places the cold banner suggests at once, in English and Hindi, before the
// place search answers (or if it doesn't). The first one is the default.
import type { Place } from '../../shell/location';

import { AREAS } from '../../../shared/areas';
import type { Area } from '../../../shared/areas';

export type { Area };

/** Someone's own position, rounded to about 1 km. Kept in memory only. */
export const hereArea = (lat: number, lng: number): Area => ({ id: 'here', en: 'your area', hi: 'आपके इलाके', lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)) });

/** A place someone searched for and picked. */
export const pickedArea = (p: Place): Area => ({ id: 'place', en: p.name, hi: p.name, lat: Number(p.lat.toFixed(2)), lng: Number(p.lng.toFixed(2)) });

/** The built-in areas that fit what was typed, in either language. */
export function matchAreas(text: string, hindi: boolean): (Place & { area: Area })[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  return AREAS.filter((a) => a.en.toLowerCase().split(' ').some((_, i, words) => words.slice(i).join(' ').startsWith(q)) || a.hi.startsWith(q))
    .slice(0, 4)
    .map((area) => ({ name: hindi ? area.hi : area.en, detail: hindi ? 'दिल्ली एनसीआर' : 'Delhi NCR', lat: area.lat, lng: area.lng, area }));
}

const KEY = 'winternet.area';

/** An area id, a picked place, "here" if they used their location, or null on a first visit. */
export function readChoice(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // storage blocked: behave like a first visit
  }
}

export function readArea(): Area {
  const choice = readChoice();
  if (choice?.startsWith('{')) {
    try {
      const a = JSON.parse(choice) as Partial<Area>;
      if (typeof a.en === 'string' && typeof a.hi === 'string' && Number.isFinite(a.lat) && Number.isFinite(a.lng)) return { ...(a as Area), id: 'place' };
    } catch {
      /* damaged: use the default */
    }
  }
  return AREAS.find((a) => a.id === choice) ?? AREAS[0];
}

/** Remember the choice. For "here" that is only the word, never the position. */
export function saveChoice(a: Area) {
  try {
    localStorage.setItem(KEY, a.id === 'place' ? JSON.stringify(a) : a.id);
  } catch {
    /* storage blocked: just keep it for this visit */
  }
}
