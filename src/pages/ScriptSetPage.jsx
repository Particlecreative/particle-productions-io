// /scripts/:id/set — the on-set shot list, full screen for a phone (no side menu). 1 Dec 2026.
import { useParams } from 'react-router-dom';
import OnSetView from '../components/scripts/set/OnSetView';

export default function ScriptSetPage() {
  const { id } = useParams();
  return <OnSetView key={id} scriptId={id} />;
}
