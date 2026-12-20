// "Try it as": shared demo logins so judges can open any role in one click.
// The password is public on purpose, so the demo environment must never hold
// real addresses or people's data. Create these with scripts/create-demo-users.mjs.
import type { Role } from '../shared/domain';

/**
 * Demo extras (Try it as, Reset demo data, "Use the demo …" buttons) show
 * on `npm run dev`, and on a deployed build only when it sets VITE_DEMO=true
 * (Amplify Hosting → Environment variables). Leave it unset for a real one.
 */
export const DEMO_MODE = import.meta.env.DEV || import.meta.env.VITE_DEMO === 'true';

export const DEMO_PASSWORD = 'WinterDemo#2026';

export const DEMO_ACCOUNTS: { role: Role; email: string; title: string }[] = [
  { role: 'VOLUNTEER', email: 'volunteer@demo.winternet.app', title: 'Volunteer' },
  { role: 'SHELTER', email: 'shelter@demo.winternet.app', title: 'Shelter' },
  { role: 'COLLECTOR', email: 'collector@demo.winternet.app', title: 'Collection point' },
  { role: 'ADMIN', email: 'admin@demo.winternet.app', title: 'Coordinator' },
];
