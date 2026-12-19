// M2 shared constants: used by the rescue Lambda logic and the screens.

/**
 * Hypothermia warning signs from the NCDC cold wave public health advisory.
 * This is a checklist to decide "call for medical help now", not a diagnosis.
 */
export const TRIAGE_SIGNS = [
  { id: 'CONFUSION', label: 'Confused or not making sense' },
  { id: 'SLURRED', label: 'Slurred speech' },
  { id: 'DROWSY', label: 'Very drowsy, hard to wake' },
  { id: 'FUMBLING', label: 'Fumbling hands, can’t hold things' },
  { id: 'NO_SHIVER', label: 'Very cold but has stopped shivering' },
  { id: 'CANT_STAND', label: 'Can’t stand or walk' },
  { id: 'BABY_RED_SKIN', label: 'Baby with bright red, cold skin or very low energy' },
] as const;

export const isTriageSign = (v: unknown) => TRIAGE_SIGNS.some((s) => s.id === v);

/** How long a held bed waits for the rescuer before it is released. */
export const HOLD_MINUTES = 30;
/** How long a street report stays visible. */
export const REPORT_HOURS = 6;

export const EMERGENCY_LINE = 'Call 108 (ambulance) or 112 (emergency) now.';
