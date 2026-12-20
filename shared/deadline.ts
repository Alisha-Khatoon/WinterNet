// Deadlines are India time everywhere, whatever the phone's own clock says.
const IST_MS = 5.5 * 3600_000;

/** ISO time → the value a <input type="datetime-local"> shows ("2026-12-20T22:00"), in India time. */
export const istInput = (iso: string) => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 16);

/** The reverse: what was picked in the input → ISO time. */
export const istIso = (input: string) => new Date(`${input}:00+05:30`).toISOString();

/** 10 pm India time, `daysAhead` days from today. */
export function tenPm(now: Date, daysAhead = 0): string {
  const ist = new Date(now.getTime() + IST_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + daysAhead, 16, 30)).toISOString();
}

/** A sensible first deadline to offer: the next 10 pm. */
export const nextTenPm = (now = new Date()) => (Date.parse(tenPm(now)) > now.getTime() ? tenPm(now) : tenPm(now, 1));

export const isPast = (iso: string, now = new Date()) => Date.parse(iso) < now.getTime();
