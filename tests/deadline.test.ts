import { describe, expect, it } from 'vitest';
import { isPast, istInput, istIso, nextTenPm } from '../shared/deadline';

describe('deadlines are India time', () => {
  it('goes to the input and back unchanged', () => {
    expect(istInput('2026-12-20T16:30:00.000Z')).toBe('2026-12-20T22:00');
    expect(istIso('2026-12-20T22:00')).toBe('2026-12-20T16:30:00.000Z');
    expect(istInput('2026-12-20T20:00:00.000Z')).toBe('2026-12-21T01:30'); // past midnight in India
  });

  it('offers 10 pm today, or tomorrow once that has passed', () => {
    expect(nextTenPm(new Date('2026-12-20T06:00:00Z'))).toBe('2026-12-20T16:30:00.000Z');
    expect(nextTenPm(new Date('2026-12-20T17:00:00Z'))).toBe('2026-12-21T16:30:00.000Z');
    expect(nextTenPm(new Date('2026-12-20T19:00:00Z'))).toBe('2026-12-21T16:30:00.000Z'); // already the 21st in India
  });

  it('knows when a deadline has passed', () => {
    const now = new Date('2026-12-20T17:00:00Z');
    expect([isPast('2026-12-20T16:30:00Z', now), isPast('2026-12-20T17:30:00Z', now)]).toEqual([true, false]);
  });
});
