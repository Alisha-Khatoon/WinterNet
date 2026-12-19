import { describe, expect, it } from 'vitest';
import { suggestRuns } from '../shared/domain';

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
