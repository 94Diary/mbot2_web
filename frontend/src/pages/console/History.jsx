import { TrialGate } from '../../features/console/TrialGate.jsx';
import { MissionListPage } from '../../features/missions/MissionListPage.jsx';
import { useAuth } from '../../lib/auth.jsx';

export function History() {
  const { isTrial } = useAuth();
  if (isTrial) return <TrialGate />;
  return <MissionListPage endpoint="/missions" title="ประวัติของฉัน" sub="ภารกิจที่บันทึกไว้ เรียงตามวัน" />;
}
