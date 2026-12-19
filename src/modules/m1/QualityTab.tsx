// M1 · Collection point › Quality: items shelters rejected at handover.
import { categoryLabel } from '../../../shared/domain';
import { isMine, nameOf, newest, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card, Empty } from '../../shell/ui';

export function QualityTab({ userId, snap }: ViewProps) {
  const mine = snap.points.filter((p) => isMine(p, userId));
  const ids = new Set(mine.map((p) => p.id));
  const rejects = snap.pickups.filter((p) => ids.has(p.pointId) && (p.rejectedQty ?? 0) > 0).sort(newest);
  return (
    <Card title="Quality at handover">
      <p className="muted small">Shelters can refuse items that are torn, wet or too thin. Rejected items come back to your point.</p>
      <table>
        <tbody>
          {mine.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td className="num">{p.rejectedCount ?? 0}</td>
              <td className="muted small">rejected so far</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rejects.length === 0 ? (
        <Empty>No rejected items. 👍</Empty>
      ) : (
        rejects.map((p) => (
          <div key={p.id} className="run past">
            <div>
              {p.rejectedQty} of {p.quantity} {categoryLabel(p.category)} rejected by {nameOf(snap.shelters, p.shelterId)}
            </div>
            <span className="muted small">{timeIST(p.deliveredAt)}</span>
          </div>
        ))
      )}
    </Card>
  );
}
