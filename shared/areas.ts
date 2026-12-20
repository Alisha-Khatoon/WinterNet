// The areas we know by name, in English and Hindi: suggested on the cold card,
// and said properly by the Hindi voice.
export interface Area { id: string; en: string; hi: string; lat: number; lng: number }

export const AREAS: Area[] = [
  { id: 'central', en: 'Central Delhi', hi: 'मध्य दिल्ली', lat: 28.6315, lng: 77.2167 },
  { id: 'aiims', en: 'AIIMS', hi: 'एम्स', lat: 28.5672, lng: 77.21 },
  { id: 'dwarka', en: 'Dwarka', hi: 'द्वारका', lat: 28.5921, lng: 77.046 },
  { id: 'faridabad', en: 'Faridabad', hi: 'फ़रीदाबाद', lat: 28.4089, lng: 77.3178 },
  { id: 'ghaziabad', en: 'Ghaziabad', hi: 'ग़ाज़ियाबाद', lat: 28.6692, lng: 77.4538 },
  { id: 'gurugram', en: 'Gurugram', hi: 'गुरुग्राम', lat: 28.4595, lng: 77.0266 },
  { id: 'kashmere', en: 'Kashmere Gate', hi: 'कश्मीरी गेट', lat: 28.6675, lng: 77.228 },
  { id: 'najafgarh', en: 'Najafgarh', hi: 'नजफ़गढ़', lat: 28.609, lng: 76.9798 },
  { id: 'narela', en: 'Narela', hi: 'नरेला', lat: 28.8527, lng: 77.0929 },
  { id: 'nizamuddin', en: 'Nizamuddin', hi: 'निज़ामुद्दीन', lat: 28.5893, lng: 77.2507 },
  { id: 'noida', en: 'Noida', hi: 'नोएडा', lat: 28.5355, lng: 77.391 },
  { id: 'rohini', en: 'Rohini', hi: 'रोहिणी', lat: 28.7041, lng: 77.1025 },
  { id: 'saket', en: 'Saket', hi: 'साकेत', lat: 28.5245, lng: 77.2066 },
  { id: 'shahdara', en: 'Shahdara', hi: 'शाहदरा', lat: 28.6735, lng: 77.289 },
];

/** Shelter areas that are not suggested on the card. */
const OTHERS: Record<string, string> = { 'Yamuna Pushta': 'यमुना पुश्ता', 'Sarai Kale Khan': 'सराय काले खां' };

/** The Hindi name of an area, or the name as it is. */
export const areaInHindi = (name: string) => AREAS.find((a) => a.en === name)?.hi ?? OTHERS[name] ?? name;
