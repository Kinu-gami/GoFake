import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { adminApi } from './api.js';
import { DailyBars, RankedBars, Stat, StatStrip } from './Charts.jsx';
import { UnclearSetting } from './UnclearSetting.jsx';
import { humanize, PageHeader, QueryState, Select } from './ui.jsx';

const ranked = (rows) => rows.map((r) => ({ label: humanize(r.category), count: r.count }));

export function AnalyticsPage({ canChange }) {
  const [days, setDays] = useState('14');
  const query = useQuery({ queryKey: ['admin', 'analytics', days], queryFn: () => adminApi.analytics(days), placeholderData: keepPreviousData });
  return (
    <>
      <PageHeader title="Moderation">
        <Select label="Period" value={days} onChange={setDays} options={[['7', 'Last 7 days'], ['14', 'Last 14 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']]} />
      </PageHeader>
      <UnclearSetting canChange={canChange} />
      <QueryState query={query}>
        {({ decisions, spam, categories, falsePositives, pendingReview, daily }) => (
          <div className="space-y-4">
            <StatStrip>
              <Stat label="Waiting for review" value={pendingReview} note="Right now" />
              <Stat label="Checked automatically" value={decisions.approved + decisions.pending + decisions.rejected} />
              <Stat
                label="False positives"
                value={falsePositives.rate === null ? 'None yet' : `${Math.round(falsePositives.rate * 100)}%`}
                note={falsePositives.rate === null ? 'Review held messages to measure this' : `${falsePositives.count} of ${falsePositives.reviewed} reviewed were fine`}
              />
              <Stat label="Spam and duplicates" value={spam.spam + spam.duplicate} note={`${spam.phishing + spam.maliciousLink} phishing or unsafe links`} />
            </StatStrip>
            <div className="grid gap-4 lg:grid-cols-3">
              <DailyBars title="Published" rows={daily} field="approved" unit="Published" />
              <DailyBars title="Held for review" rows={daily} field="pending" unit="Held" />
              <DailyBars title="Rejected" rows={daily} field="rejected" unit="Rejected" />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <RankedBars title="Why messages were flagged" rows={ranked(categories)} empty="Nothing was flagged in this period." />
              <RankedBars title="Where the checks were wrong" rows={ranked(falsePositives.categories)} empty="No false positives found in this period." />
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}
