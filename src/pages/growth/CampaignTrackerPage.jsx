// Campaign Tracker — its own entry in the Growth team's left panel (17 Nov 2026): every campaign, by group, read-only.
import { useEffect, useMemo } from 'react';
import GrowthShell from '../../components/growth/GrowthShell';
import Campaigns from '../../components/studio/Campaigns';
import { meApi } from '../../lib/meService';
import { useGrowthScope } from '../../components/growth/BrandScope';

/** Their brands first (the switch in the header — 2 Dec 2026). */
function ScopedCampaigns() {
  const { active } = useGrowthScope();
  const f = useMemo(() => ({ brands: active || [] }), [active]);
  return <Campaigns f={f} />;
}

export default function CampaignTrackerPage() {
  useEffect(() => { meApi.pageView('Campaign Tracker'); }, []);
  return (
    <GrowthShell eyebrow="Campaign Tracker" title="Campaigns" sub="Every Video + Design ticket with a campaign, grouped by type — Higgsfield Cinematic, Holidays & Sales, Concept Families… Click a ticket to see it.">
      <ScopedCampaigns />
    </GrowthShell>
  );
}
