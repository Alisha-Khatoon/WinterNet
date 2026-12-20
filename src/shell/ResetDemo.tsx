// Coordinator, in the account menu: reset the demo data before a presentation.
import { useState } from 'react';
import { client, run } from './data';
import type { ViewProps } from './data';

export function ResetDemo({ notify }: Pick<ViewProps, 'notify'>) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="soft"
      disabled={busy}
      onClick={async () => {
        if (!window.confirm('Reset the demo data? Demo stock, needs, beds and runs go back to the start. Real data is not touched.')) return;
        setBusy(true);
        notify(await run(client.mutations.seedDemo()));
        setBusy(false);
      }}
    >
      {busy ? 'Resetting…' : 'Reset demo data'}
    </button>
  );
}
