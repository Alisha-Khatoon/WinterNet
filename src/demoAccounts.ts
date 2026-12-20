// "Try a role": shared demo logins so judges can open any role in one click.
// The password is public on purpose, so the demo environment must never hold
// real addresses or people's data. Create these with scripts/create-demo-users.mjs.
import type { Role } from '../shared/domain';

/**
 * Demo extras (Try a role, the Demo tab, "Manage the demo …" buttons) show
 * on `npm run dev`, and on a deployed build only when it sets VITE_DEMO=true
 * (Amplify Hosting → Environment variables). Leave it unset for a real one.
 */
export const DEMO_MODE = import.meta.env.DEV || import.meta.env.VITE_DEMO === 'true';

export const DEMO_PASSWORD = 'WinterDemo#2026';

export const DEMO_ACCOUNTS: { role: Role; email: string; title: string; blurb: string; icon: string }[] = [
  { role: 'VOLUNTEER', email: 'volunteer@demo.winternet.app', title: 'Volunteer', icon: '🛵', blurb: 'Claim a run, hand over with codes, rescue people sleeping out.' },
  { role: 'COLLECTOR', email: 'collector@demo.winternet.app', title: 'Collection point', icon: '📦', blurb: 'Log donations, read out pickup codes, see quality feedback.' },
  { role: 'SHELTER', email: 'shelter@demo.winternet.app', title: 'Shelter', icon: '🏠', blurb: 'Paste a WhatsApp request, update free beds, confirm deliveries.' },
  { role: 'ADMIN', email: 'admin@demo.winternet.app', title: 'Coordinator', icon: '🧭', blurb: 'Verify shelters, run the cold check, spot leaking runs.' },
];
