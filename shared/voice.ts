// M3: what the voice says. Written for the ear, about one place and its
// temperature tonight; fixed sentences, so it never makes anything up.
import { areaInHindi } from './areas';
import { COLD_THRESHOLD_C } from './priority';
import { SAFETY_EN, SAFETY_HI } from './safety';

export type Lang = 'en' | 'hi';
/** Where the listener is. */
export interface Here { place: string; temp: number }
/** The cold alert in force. */
export interface Warning { area: string; temp: number; itemsNeeded: number; bedsFree: number }

const BITTER_C = 5;
const CHILLY_C = 15;

/** As shown on the card: 12.4, and "minus 2" instead of "-2". */
const degrees = (t: number, lang: Lang) => {
  const n = Math.round(Math.abs(t) * 10) / 10;
  const below = t < 0 && n > 0;
  return lang === 'hi' ? `${below ? 'माइनस ' : ''}${n} डिग्री` : `${below ? 'minus ' : ''}${n} ${n === 1 ? 'degree' : 'degrees'}`;
};

function tonight({ place, temp }: Here, lang: Lang): string {
  const t = degrees(temp, lang);
  if (lang === 'hi') {
    if (temp <= BITTER_C) return `आज रात ${place} में कड़ाके की ठंड पड़ने वाली है! पारा ${t} तक गिर सकता है।`;
    if (temp <= COLD_THRESHOLD_C) return `आज रात ${place} में अच्छी-ख़ासी ठंड रहेगी। पारा ${t} तक जा सकता है।`;
    if (temp <= CHILLY_C) return `आज रात ${place} में हल्की ठंड रहेगी, क़रीब ${t}। वहां ठंड की चेतावनी नहीं है, फिर भी एक कंबल पास रखिए।`;
    return `आज रात ${place} में मौसम ठीक है, क़रीब ${t}। वहां ठंड की कोई चेतावनी नहीं है।`;
  }
  if (temp <= BITTER_C) return `It's going to be bitterly cold in ${place} tonight! It could drop all the way to ${t}.`;
  if (temp <= COLD_THRESHOLD_C) return `It's going to be a cold night in ${place}. It could go down to ${t}.`;
  if (temp <= CHILLY_C) return `It'll be a little chilly in ${place} tonight, around ${t}. There's no cold alert there, but do keep a blanket close.`;
  return `It's a mild night in ${place}, around ${t}. There's no cold alert there.`;
}

/**
 * `here` alone, the alert alone, or your place first and then where the alert
 * is. In two parts: tonight's news, and an ending that is the same for
 * everyone, so it has to be recorded only once.
 */
export function voiceParts(lang: Lang, { here, alert }: { here?: Here | null; alert?: Warning | null }): [news: string, ending: string] {
  const hi = lang === 'hi';
  const area = alert && (hi ? areaInHindi(alert.area) : alert.area);
  const say = [hi ? 'नमस्ते!' : 'Hello!'];
  if (here) say.push(tonight(here, lang));
  if (alert && area) {
    if (!here) say.push(tonight({ place: area, temp: alert.temp }, lang));
    else if (hi) say.push(`और ${area} में ठंड की चेतावनी है, वहां पारा ${degrees(alert.temp, lang)} तक गिर सकता है।`);
    else say.push(`And there's a cold alert in ${area}, where it could drop to ${degrees(alert.temp, lang)}.`);
    // Where you are comes first; how the shelters are doing only when the alert is all there is to say.
    const { itemsNeeded: items, bedsFree: beds } = here ? { itemsNeeded: 0, bedsFree: 0 } : alert;
    const need = items > 0 && (hi ? `शेल्टरों को ${items} कंबल और गर्म कपड़े चाहिए` : `shelters need ${items} blankets and warm clothes`);
    const free = beds > 0 && (hi ? `${beds} बिस्तर ख़ाली हैं` : `${beds} ${beds === 1 ? 'bed is' : 'beds are'} free`);
    const both = [need, free].filter(Boolean).join(hi ? ', और ' : ', and ');
    if (both) say.push(hi ? `${both}।` : `Right now ${both}.`);
  }
  const end: string[] = [];
  if (alert || (here && here.temp <= COLD_THRESHOLD_C)) {
    end.push(hi ? `याद रखिए: ${SAFETY_HI}` : `And please, ${SAFETY_EN.charAt(0).toLowerCase()}${SAFETY_EN.slice(1)}`);
  }
  end.push(
    hi
      ? 'कोई बाहर ठंड में सोता दिखे, तो विंटरनेट पर बता दीजिए। आपका एक मैसेज किसी की जान बचा सकता है!'
      : 'If you see someone sleeping out in the cold, tell us on WinterNet. Your message could save a life!',
  );
  return [say.join(' '), end.join(' ')];
}
