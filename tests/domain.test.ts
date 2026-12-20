import { describe, expect, it } from 'vitest';
import { CATEGORIES, categoryLabel, findCategories, isCategory, suggestRuns } from '../shared/domain';

const points = [
  { id: 'near', name: 'Near', lat: 28.60, lng: 77.20 },
  { id: 'far', name: 'Far', lat: 28.80, lng: 77.00 },
];
const shelters = [
  { id: 's1', name: 'Urgent shelter', lat: 28.61, lng: 77.21, approved: true },
  { id: 's2', name: 'Later shelter', lat: 28.62, lng: 77.22, approved: true },
  { id: 's3', name: 'Unverified', lat: 28.61, lng: 77.21, approved: false },
];
const need = (id: string, shelterId: string, openQty: number, urgentBy: string | null) => ({
  id, shelterId, category: 'BLANKET', needed: openQty, pledged: 0, received: 0, openQty, urgentBy,
});

describe('suggestRuns', () => {
  it('serves the most urgent need first, in as few trips as possible, without double-promising stock', () => {
    const stock = [
      { id: 'near#BLANKET', pointId: 'near', category: 'BLANKET', quantity: 10 },
      { id: 'far#BLANKET', pointId: 'far', category: 'BLANKET', quantity: 50 },
    ];
    const needs = [
      need('n2', 's2', 30, '2026-12-20T10:00:00Z'),
      need('n1', 's1', 8, '2026-12-18T10:00:00Z'),
      need('n3', 's3', 99, '2026-12-17T10:00:00Z'),
    ];
    const s = suggestRuns(points, shelters, stock, needs);
    expect(s.map((x) => [x.needId, x.pointId, x.quantity])).toEqual([
      ['n1', 'near', 8], // urgent first, nearest point covers it fully
      ['n2', 'far', 30], // near has only 2 left, so one trip from the far point beats a 2-item run
    ]);
  });

  it('skips needs nobody has stock for', () => {
    const s = suggestRuns(points, shelters, [], [need('n1', 's1', 5, null)]);
    expect(s).toEqual([]);
  });
});

describe('the list of items', () => {
  it('finds an item by its English or Hinglish name, from its first letters', () => {
    const ids = (q: string) => findCategories(q).map((c) => c.id);
    expect(ids('sock')).toEqual(['SOCKS']);
    expect(ids('Topi')).toEqual(['CAP']);
    expect(ids('kids j')).toEqual(['KIDS_JACKET']);
    expect(ids('')).toHaveLength(CATEGORIES.length);
    expect(ids('laptop')).toEqual([]);
  });
  it('accepts nothing that is not on the list', () => {
    for (const no of ['socks', 'SOCKS_CAPS', 'LAPTOP', '', null, 5]) expect(isCategory(no)).toBe(false);
    expect(categoryLabel('SOCKS_CAPS')).toBe('Socks & caps'); // old rows still have a name
  });
});

describe('countOf', () => {
  it('says one item in the singular, more in the plural', async () => {
    const { countOf } = await import('../shared/domain');
    expect(countOf('GLOVES', 1)).toBe('1 glove');
    expect(countOf('SCARF', 1)).toBe('1 scarf');
    expect(countOf('CAP', 1)).toBe('1 cap');
    expect(countOf('HOT_WATER_BOTTLE', 1)).toBe('1 hot water bottle');
    expect(countOf('GLOVES', 2)).toBe('2 gloves');
    expect(countOf('SCARF', 3)).toBe('3 scarves');
  });
});
