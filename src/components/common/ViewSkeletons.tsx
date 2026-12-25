import React from 'react';

interface SkProps {
  className?: string;
  delay?: 0 | 1 | 2 | 3 | 4;
  tone?: 'default' | 'soft' | 'strong' | 'dark';
}

export const Sk: React.FC<SkProps> = ({
  className = '',
  delay = 0,
  tone = 'default',
}) => {
  const toneClass =
    tone === 'soft'
      ? 'sigre-sk-soft'
      : tone === 'strong'
      ? 'sigre-sk-strong'
      : tone === 'dark'
      ? 'sigre-sk-dark'
      : '';
  const delayClass = delay > 0 ? `sigre-sk-d${delay}` : '';

  return (
    <div
      aria-hidden="true"
      className={`sigre-sk ${toneClass} ${delayClass} ${className}`}
    />
  );
};

/* ---------- Shared Structural Building Blocks ---------- */

const PageHeroBandSkeleton: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => (
  <div
    className={`w-full bg-[#f75142] border-b border-[#f75142] px-4 sm:px-8 lg:px-16 overflow-hidden ${
      compact ? 'pt-5 sm:pt-6 pb-6 sm:pb-8 min-h-[140px]' : 'pt-8 sm:pt-10 pb-8 sm:pb-12'
    }`}
  >
    <div className="max-w-6xl mx-auto space-y-2.5">
      <div className="flex items-center gap-2.5">
        <Sk className="h-3.5 w-28 rounded-md" tone="dark" />
        <Sk className="h-3.5 w-36 rounded-md" tone="dark" delay={1} />
      </div>
      <Sk
        className={compact ? 'h-8 w-64 sm:w-80 rounded-xl' : 'h-9 sm:h-10 w-72 sm:w-[420px] rounded-xl'}
        tone="dark"
        delay={1}
      />
      <Sk className="h-4 w-full max-w-xl rounded-md" tone="dark" delay={2} />
    </div>
  </div>
);

const KpiStripSkeleton: React.FC<{ count?: 4 | 5 | 6 }> = ({ count = 4 }) => {
  const gridCols =
    count === 6
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
      : count === 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : 'grid-cols-2 lg:grid-cols-4';
  return (
    <div className={`grid ${gridCols} gap-3.5 sm:gap-4`}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <Sk className="h-3.5 w-20 rounded-md" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-8 w-8 rounded-xl" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          </div>
          <Sk className="h-7 w-16 rounded-lg" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
          <Sk className="h-3 w-24 rounded-md" tone="soft" delay={(((i + 2) % 4) as 0 | 1 | 2 | 3)} />
        </div>
      ))}
    </div>
  );
};

/* ---------- 1. Auth Page (Login / Register) ---------- */

export const AuthPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar autenticação"
    className="min-h-screen w-full bg-[#F2F2F7] flex flex-col"
  >
    {/* Sticky Header mirror (72px) */}
    <div className="w-full h-[72px] bg-white border-b border-slate-200/80 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto h-full flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Sk className="w-10 h-10 rounded-xl" />
          <Sk className="h-6 w-20 rounded-lg" delay={1} />
        </div>
        <Sk className="h-9 w-36 rounded-xl" tone="soft" delay={1} />
      </div>
    </div>

    {/* Main Split Auth Card mirror */}
    <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left Institutional Visual Column */}
      <div className="hidden lg:flex lg:col-span-5 flex-col gap-5 bg-white rounded-3xl border border-slate-200/80 p-6">
        <Sk className="w-full h-56 rounded-2xl" />
        <div className="space-y-2.5">
          <Sk className="h-6 w-3/4 rounded-lg" delay={1} />
          <Sk className="h-4 w-full rounded-md" tone="soft" delay={2} />
          <Sk className="h-4 w-5/6 rounded-md" tone="soft" delay={2} />
        </div>
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Sk className="w-8 h-8 rounded-lg shrink-0" tone="soft" delay={((i + 1) as 1 | 2 | 3)} />
              <Sk className="h-3.5 flex-1 rounded-md" tone="soft" delay={((i + 1) as 1 | 2 | 3)} />
            </div>
          ))}
        </div>
      </div>

      {/* Right Form Card */}
      <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 space-y-6">
        {/* Login / Register segmented switch */}
        <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100/80">
          <Sk className="h-10 rounded-xl" tone="strong" />
          <Sk className="h-10 rounded-xl" tone="soft" delay={1} />
        </div>
        <div className="space-y-2">
          <Sk className="h-7 w-56 rounded-lg" delay={1} />
          <Sk className="h-4 w-72 rounded-md" tone="soft" delay={2} />
        </div>
        {/* Google button slot */}
        <Sk className="h-12 w-full rounded-xl" tone="soft" delay={2} />
        {/* Input fields */}
        <div className="space-y-4">
          <div className="space-y-2">
            <Sk className="h-3.5 w-32 rounded-md" tone="soft" delay={2} />
            <Sk className="h-12 w-full rounded-xl" delay={3} />
          </div>
          <div className="space-y-2">
            <Sk className="h-3.5 w-28 rounded-md" tone="soft" delay={3} />
            <Sk className="h-12 w-full rounded-xl" delay={3} />
          </div>
        </div>
        <Sk className="h-12 w-full rounded-xl" tone="strong" delay={4} />
      </div>
    </div>
  </div>
);

/* ---------- 2. Students Page (Admin & Director) ---------- */

export const StudentsPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar gestão de alunos" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
      {/* School Institutional Strip */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Sk className="w-10 h-10 rounded-xl shrink-0" />
          <div className="space-y-1.5">
            <Sk className="h-4 w-56 rounded-md" delay={1} />
            <Sk className="h-3 w-40 rounded-md" tone="soft" delay={2} />
          </div>
        </div>
        <Sk className="h-9 w-40 rounded-xl" tone="strong" delay={2} />
      </div>

      {/* 5 KPI Cards (Total, Feminino, Masculino, Albinismo, Pendentes) */}
      <KpiStripSkeleton count={5} />

      {/* Search, Filter & Primary Actions Toolbar */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <Sk className="h-10 flex-1 min-w-[200px] rounded-xl" />
          <Sk className="h-10 w-36 rounded-xl" tone="soft" delay={1} />
          <Sk className="h-10 w-32 rounded-xl" tone="soft" delay={2} />
        </div>
        <div className="flex items-center gap-2.5">
          <Sk className="h-10 w-28 rounded-xl" tone="soft" delay={2} />
          <Sk className="h-10 w-36 rounded-xl" tone="strong" delay={3} />
        </div>
      </div>

      {/* Students Table Block */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 grid grid-cols-12 gap-3 bg-slate-50/70">
          <Sk className="col-span-4 h-3.5 w-28 rounded-md" tone="soft" />
          <Sk className="col-span-2 h-3.5 w-16 rounded-md" tone="soft" delay={1} />
          <Sk className="col-span-2 h-3.5 w-20 rounded-md" tone="soft" delay={1} />
          <Sk className="col-span-2 h-3.5 w-16 rounded-md" tone="soft" delay={2} />
          <Sk className="col-span-2 h-3.5 w-14 rounded-md ml-auto" tone="soft" delay={2} />
        </div>
        <div className="divide-y divide-slate-100">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="px-5 py-4 grid grid-cols-12 gap-3 items-center">
              <div className="col-span-4 flex items-center gap-3">
                <Sk className="w-9 h-9 rounded-full shrink-0" delay={((row % 4) as 0 | 1 | 2 | 3)} />
                <div className="space-y-1.5 flex-1">
                  <Sk className="h-3.5 w-36 rounded-md" delay={((row % 4) as 0 | 1 | 2 | 3)} />
                  <Sk className="h-3 w-24 rounded-md" tone="soft" delay={(((row + 1) % 4) as 0 | 1 | 2 | 3)} />
                </div>
              </div>
              <Sk className="col-span-2 h-4 w-20 rounded-md" tone="soft" delay={1} />
              <Sk className="col-span-2 h-4 w-24 rounded-md" tone="soft" delay={2} />
              <Sk className="col-span-2 h-6 w-20 rounded-lg" tone="soft" delay={2} />
              <div className="col-span-2 flex justify-end gap-2">
                <Sk className="w-8 h-8 rounded-lg" tone="soft" delay={3} />
                <Sk className="w-8 h-8 rounded-lg" tone="soft" delay={3} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 3. Admin Schools Page (Map + Metrics + Cards) ---------- */

export const SchoolsPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar rede de escolas" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
      {/* Map + Regional Summary Split (7 / 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <Sk className="h-4 w-44 rounded-md" />
            <Sk className="h-7 w-24 rounded-lg" tone="soft" delay={1} />
          </div>
          <Sk className="w-full h-64 sm:h-72 rounded-xl" tone="soft" delay={1} />
        </div>
        <div className="lg:col-span-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <Sk className="h-5 w-48 rounded-lg" delay={1} />
            <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={2} />
            <Sk className="h-3.5 w-4/5 rounded-md" tone="soft" delay={2} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                <Sk className="h-3 w-16 rounded-md" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-6 w-12 rounded-md" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
              </div>
            ))}
          </div>
          <Sk className="h-10 w-full rounded-xl" tone="strong" delay={3} />
        </div>
      </div>

      {/* 6 Network Metrics */}
      <KpiStripSkeleton count={6} />

      {/* School Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Sk className="w-10 h-10 rounded-xl shrink-0" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <div className="space-y-1.5">
                  <Sk className="h-4 w-40 rounded-md" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  <Sk className="h-3 w-28 rounded-md" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
                </div>
              </div>
              <Sk className="h-6 w-16 rounded-lg" tone="soft" delay={2} />
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
              <Sk className="h-11 rounded-xl" tone="soft" delay={1} />
              <Sk className="h-11 rounded-xl" tone="soft" delay={2} />
              <Sk className="h-11 rounded-xl" tone="soft" delay={3} />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Sk className="h-3.5 w-28 rounded-md" tone="soft" delay={2} />
              <Sk className="h-8 w-24 rounded-lg" delay={3} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 4. Directory Table (Teachers / Directors / Turma) ---------- */

export const DirectoryTableSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar listagem" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
      <KpiStripSkeleton count={4} />

      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <Sk className="h-10 flex-1 max-w-md rounded-xl" />
        <div className="flex items-center gap-2.5">
          <Sk className="h-10 w-32 rounded-xl" tone="soft" delay={1} />
          <Sk className="h-10 w-36 rounded-xl" tone="strong" delay={2} />
        </div>
      </div>

      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden divide-y divide-slate-100">
        {[0, 1, 2, 3, 4, 5, 6].map((row) => (
          <div key={row} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <Sk className="w-10 h-10 rounded-full shrink-0" delay={((row % 4) as 0 | 1 | 2 | 3)} />
              <div className="space-y-1.5">
                <Sk className="h-4 w-44 rounded-md" delay={((row % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-3 w-56 rounded-md" tone="soft" delay={(((row + 1) % 4) as 0 | 1 | 2 | 3)} />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Sk className="h-6 w-24 rounded-lg" tone="soft" delay={2} />
              <Sk className="h-8 w-20 rounded-lg" delay={3} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 5. Statistics & Charts Page ---------- */

export const StatisticsPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar estatísticas" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
      <KpiStripSkeleton count={4} />

      {/* 2-Column Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Bar Chart Panel */}
        <div className="lg:col-span-7 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="space-y-1.5">
              <Sk className="h-5 w-48 rounded-lg" />
              <Sk className="h-3.5 w-64 rounded-md" tone="soft" delay={1} />
            </div>
            <Sk className="h-8 w-28 rounded-lg" tone="soft" delay={1} />
          </div>
          <div className="h-56 flex items-end justify-between gap-3 pt-4 px-2 border-b border-slate-100">
            {[42, 76, 58, 88, 65, 92, 52].map((pct, i) => (
              <div key={i} className="flex-1 flex flex-col items-center justify-end gap-2 h-full">
                <div className="w-full max-w-[44px] h-full flex items-end">
                  <div style={{ height: `${pct}%` }} className="w-full">
                    <Sk className="w-full h-full rounded-t-xl" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  </div>
                </div>
                <Sk className="h-3 w-8 rounded-sm" tone="soft" delay={2} />
              </div>
            ))}
          </div>
        </div>

        {/* Donut & Legend Panel */}
        <div className="lg:col-span-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-5">
          <div className="space-y-1.5">
            <Sk className="h-5 w-44 rounded-lg" delay={1} />
            <Sk className="h-3.5 w-56 rounded-md" tone="soft" delay={2} />
          </div>
          <div className="flex items-center justify-center py-3">
            <div className="relative w-40 h-40 rounded-full p-6 border-[16px] border-slate-200/75 flex items-center justify-center">
              <Sk className="w-16 h-6 rounded-md" delay={2} />
            </div>
          </div>
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sk className="w-3 h-3 rounded-full" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  <Sk className="h-3.5 w-28 rounded-md" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                </div>
                <Sk className="h-3.5 w-12 rounded-md" delay={2} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Summary Table */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 space-y-3">
        <Sk className="h-5 w-52 rounded-lg" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="grid grid-cols-12 gap-3 py-2.5 border-t border-slate-100 items-center">
            <Sk className="col-span-5 h-4 w-44 rounded-md" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="col-span-3 h-2.5 w-full rounded-full" delay={2} />
            <Sk className="col-span-2 h-4 w-16 rounded-md ml-auto" tone="soft" delay={2} />
            <Sk className="col-span-2 h-4 w-14 rounded-md ml-auto" delay={3} />
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 6. Pautas & Mini-Pautas Page (Decreto 424/25 MAC/NT/MT) ---------- */

export const PautasPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar pautas oficiais" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
      {/* Mode Switch Tabs + Class/Turma/Trimester Filters */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Sk className="h-9 w-40 rounded-xl" tone="strong" />
          <Sk className="h-9 w-36 rounded-xl" tone="soft" delay={1} />
          <Sk className="h-9 w-36 rounded-xl" tone="soft" delay={2} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Sk key={i} className="h-10 rounded-xl" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          ))}
        </div>
      </div>

      {/* Official Pauta Sheet Preview */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-8 space-y-6">
        {/* Centered Republic Header */}
        <div className="flex flex-col items-center gap-2.5 pb-4 border-b border-slate-100">
          <Sk className="w-12 h-12 rounded-full" />
          <Sk className="h-3.5 w-44 rounded-md" delay={1} />
          <Sk className="h-3.5 w-60 rounded-md" tone="soft" delay={2} />
          <Sk className="h-5 w-72 rounded-lg mt-1" delay={2} />
        </div>

        {/* Grade Matrix (N.º | Nome | MAC | NT | MT | Obs) */}
        <div className="border border-slate-200/80 rounded-xl overflow-hidden">
          <div className="grid grid-cols-12 gap-2 px-4 py-3 bg-slate-50 border-b border-slate-200/80">
            <Sk className="col-span-1 h-3.5 w-6 rounded-sm" tone="strong" />
            <Sk className="col-span-5 h-3.5 w-32 rounded-sm" tone="strong" delay={1} />
            <Sk className="col-span-1 h-3.5 w-10 rounded-sm mx-auto" tone="strong" delay={1} />
            <Sk className="col-span-1 h-3.5 w-10 rounded-sm mx-auto" tone="strong" delay={2} />
            <Sk className="col-span-2 h-3.5 w-12 rounded-sm mx-auto" tone="strong" delay={2} />
            <Sk className="col-span-2 h-3.5 w-16 rounded-sm ml-auto" tone="strong" delay={3} />
          </div>
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((r) => (
              <div key={r} className="grid grid-cols-12 gap-2 px-4 py-3 items-center">
                <Sk className="col-span-1 h-3.5 w-5 rounded-sm" tone="soft" delay={((r % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="col-span-5 h-3.5 w-44 rounded-sm" delay={((r % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="col-span-1 h-7 w-11 rounded-md mx-auto" tone="soft" delay={1} />
                <Sk className="col-span-1 h-7 w-11 rounded-md mx-auto" tone="soft" delay={2} />
                <Sk className="col-span-2 h-7 w-12 rounded-md mx-auto" delay={2} />
                <Sk className="col-span-2 h-6 w-20 rounded-md ml-auto" tone="soft" delay={3} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 7. Approvals & Applications Queue ---------- */

export const ApprovalsPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar aprovações e candidaturas" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
      {/* Status Tabs + Search */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sk className="h-9 w-28 rounded-xl" tone="strong" />
          <Sk className="h-9 w-28 rounded-xl" tone="soft" delay={1} />
          <Sk className="h-9 w-28 rounded-xl" tone="soft" delay={2} />
        </div>
        <Sk className="h-10 w-full sm:w-64 rounded-xl" tone="soft" delay={2} />
      </div>

      {/* Dossier Cards */}
      <div className="space-y-3.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <Sk className="w-11 h-11 rounded-full shrink-0" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Sk className="h-4 w-44 rounded-md" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  <Sk className="h-5 w-20 rounded-md" tone="soft" delay={1} />
                </div>
                <Sk className="h-3.5 w-64 rounded-md" tone="soft" delay={2} />
                <Sk className="h-3 w-48 rounded-md" tone="soft" delay={2} />
              </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <Sk className="h-9 w-24 rounded-xl" tone="soft" delay={2} />
              <Sk className="h-9 w-28 rounded-xl" tone="strong" delay={3} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 8. Attendance Roll-Call Page ---------- */

export const AttendancePageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar livro de chamada" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
      {/* Date & Class Selector */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Sk className="h-10 w-44 rounded-xl" />
          <Sk className="h-10 w-36 rounded-xl" tone="soft" delay={1} />
          <Sk className="h-10 w-36 rounded-xl" tone="soft" delay={2} />
        </div>
        <Sk className="h-10 w-40 rounded-xl" tone="strong" delay={2} />
      </div>

      <KpiStripSkeleton count={4} />

      {/* Roll-Call Rows (Name + P / F / J buttons) */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] divide-y divide-slate-100">
        {[0, 1, 2, 3, 4, 5, 6].map((r) => (
          <div key={r} className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Sk className="w-8 h-8 rounded-full shrink-0" delay={((r % 4) as 0 | 1 | 2 | 3)} />
              <div className="space-y-1.5">
                <Sk className="h-4 w-44 rounded-md" delay={((r % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-3 w-24 rounded-md" tone="soft" delay={1} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Sk className="w-9 h-9 rounded-lg" tone="soft" delay={1} />
              <Sk className="w-9 h-9 rounded-lg" tone="soft" delay={2} />
              <Sk className="w-9 h-9 rounded-lg" tone="soft" delay={3} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 9. Profile Page (Admin / Director / Teacher / Student) ---------- */

export const ProfilePageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar perfil institucional" className="w-full min-h-screen bg-[#F2F2F7] pt-24 pb-16">
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Profile Header Banner Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4 sm:gap-5">
          <Sk className="w-20 h-20 rounded-full shrink-0" />
          <div className="space-y-2">
            <Sk className="h-6 w-52 rounded-lg" delay={1} />
            <Sk className="h-4 w-36 rounded-md" tone="soft" delay={2} />
            <Sk className="h-3.5 w-48 rounded-md" tone="soft" delay={2} />
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Sk className="h-10 w-32 rounded-xl" tone="soft" delay={2} />
          <Sk className="h-10 w-32 rounded-xl" tone="strong" delay={3} />
        </div>
      </div>

      {/* 5 Metric Strip */}
      <KpiStripSkeleton count={5} />

      {/* 8/4 Two-Column Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 space-y-5">
          <Sk className="h-5 w-44 rounded-lg" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[0, 1, 2, 3, 4, 5].map((f) => (
              <div key={f} className="space-y-1.5">
                <Sk className="h-3 w-24 rounded-md" tone="soft" delay={((f % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-10 w-full rounded-xl" delay={(((f + 1) % 4) as 0 | 1 | 2 | 3)} />
              </div>
            ))}
          </div>
        </div>
        <div className="lg:col-span-4 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 space-y-4">
          <Sk className="h-5 w-36 rounded-lg" delay={1} />
          {[0, 1, 2].map((i) => (
            <div key={i} className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
              <Sk className="h-3.5 w-28 rounded-md" delay={((i + 1) as 1 | 2 | 3)} />
              <Sk className="h-3 w-full rounded-md" tone="soft" delay={((i + 1) as 1 | 2 | 3)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 10. Official A4 Document & Services Page ---------- */

export const OfficialDocumentTabSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar documento oficial"
    className="grid grid-cols-1 lg:grid-cols-12 gap-6"
  >
    {/* Left Form Controls Column */}
    <div className="lg:col-span-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
      <div className="space-y-1.5 pb-3 border-b border-slate-100">
        <Sk className="h-5 w-48 rounded-lg" />
        <Sk className="h-3.5 w-64 rounded-md" tone="soft" delay={1} />
      </div>
      {[0, 1, 2, 3, 4].map((f) => (
        <div key={f} className="space-y-1.5">
          <Sk className="h-3 w-28 rounded-md" tone="soft" delay={((f % 4) as 0 | 1 | 2 | 3)} />
          <Sk className="h-11 w-full rounded-xl" delay={(((f + 1) % 4) as 0 | 1 | 2 | 3)} />
        </div>
      ))}
      <div className="flex items-center gap-2.5 pt-2">
        <Sk className="h-11 flex-1 rounded-xl" tone="strong" delay={3} />
        <Sk className="h-11 w-28 rounded-xl" tone="soft" delay={4} />
      </div>
    </div>

    {/* Right Crisp A4 Sheet Preview */}
    <div className="lg:col-span-7 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-10 space-y-6">
      {/* Emblem + República de Angola Header */}
      <div className="flex flex-col items-center gap-2.5">
        <Sk className="w-14 h-14 rounded-full" />
        <Sk className="h-3.5 w-44 rounded-md" delay={1} />
        <Sk className="h-3 w-56 rounded-md" tone="soft" delay={1} />
        <Sk className="h-3 w-48 rounded-md" tone="soft" delay={2} />
      </div>
      {/* Document Title */}
      <div className="flex justify-center pt-2">
        <Sk className="h-6 w-64 rounded-lg" tone="strong" delay={2} />
      </div>
      {/* Body Paragraphs */}
      <div className="space-y-3 pt-2">
        <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={2} />
        <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={2} />
        <Sk className="h-3.5 w-11/12 rounded-md" tone="soft" delay={3} />
        <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={3} />
        <Sk className="h-3.5 w-3/4 rounded-md" tone="soft" delay={3} />
      </div>
      {/* Signature Block */}
      <div className="pt-8 flex flex-col items-center gap-2">
        <Sk className="h-3 w-40 rounded-md" tone="soft" delay={3} />
        <Sk className="h-12 w-36 rounded-lg" delay={4} />
        <Sk className="h-px w-52 bg-slate-200" tone="soft" />
        <Sk className="h-3 w-44 rounded-md" tone="soft" delay={4} />
      </div>
    </div>
  </div>
);

export const OfficialDocumentPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar balcão de documentos" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
      {/* Service Tabs Strip */}
      <div className="flex flex-wrap items-center gap-2 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-3">
        {[0, 1, 2, 3, 4].map((t) => (
          <Sk
            key={t}
            className="h-9 w-36 rounded-xl"
            tone={t === 0 ? 'strong' : 'soft'}
            delay={((t % 4) as 0 | 1 | 2 | 3)}
          />
        ))}
      </div>
      <OfficialDocumentTabSkeleton />
    </div>
  </div>
);

/* ---------- 11. Card Grid Pages (Rooms / Classes / Announcements / Cases) ---------- */

export const CardGridPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar grelha" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <Sk className="h-10 flex-1 max-w-md rounded-xl" />
        <Sk className="h-10 w-36 rounded-xl" tone="strong" delay={1} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {[0, 1, 2, 3, 4, 5].map((c) => (
          <div key={c} className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <Sk className="w-11 h-11 rounded-xl" delay={((c % 4) as 0 | 1 | 2 | 3)} />
              <Sk className="h-6 w-20 rounded-lg" tone="soft" delay={1} />
            </div>
            <div className="space-y-2">
              <Sk className="h-5 w-3/4 rounded-lg" delay={((c % 4) as 0 | 1 | 2 | 3)} />
              <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={2} />
              <Sk className="h-3.5 w-2/3 rounded-md" tone="soft" delay={2} />
            </div>
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <Sk className="h-3.5 w-24 rounded-md" tone="soft" delay={2} />
              <Sk className="h-8 w-24 rounded-lg" delay={3} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 12. Meetings Hub & Active Rooms Skeleton ---------- */

export const MeetingsRoomsListSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar salas de reunião" className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
    {[0, 1, 2, 3].map((i) => (
      <div
        key={i}
        className="rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 flex items-center justify-between gap-4 bg-slate-50/40"
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <Sk className="h-3.5 w-24 rounded-sm" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-3.5 w-20 rounded-sm" tone="soft" delay={1} />
          </div>
          <Sk className="h-4 w-48 rounded-md" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          <div className="flex items-center gap-3">
            <Sk className="h-3 w-32 rounded-sm" tone="soft" delay={2} />
            <Sk className="h-3 w-24 rounded-sm" tone="soft" delay={2} />
          </div>
        </div>
        <Sk className="h-9 w-20 rounded-lg shrink-0" tone="strong" delay={3} />
      </div>
    ))}
  </div>
);

export const MeetingsHubSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar centro de reuniões" className="w-full min-h-screen bg-[#F2F2F7] pt-24 pb-16">
    <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-5">
      {/* Header + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
        <div className="space-y-2">
          <Sk className="h-7 w-56 rounded-lg" />
          <Sk className="h-4 w-80 rounded-md" tone="soft" delay={1} />
        </div>
        <div className="flex items-center gap-2.5">
          <Sk className="h-10 w-32 rounded-xl" tone="soft" delay={1} />
          <Sk className="h-10 w-36 rounded-xl" tone="strong" delay={2} />
        </div>
      </div>

      {/* Join by Code Bar */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Sk className="h-4 w-56 rounded-md" tone="soft" />
        <div className="flex items-center gap-2">
          <Sk className="h-10 w-56 rounded-xl" delay={1} />
          <Sk className="h-10 w-24 rounded-xl" tone="strong" delay={2} />
        </div>
      </div>

      {/* Rooms List Card */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <Sk className="h-5 w-40 rounded-md" />
          <Sk className="h-8 w-44 rounded-lg" tone="soft" delay={1} />
        </div>
        <MeetingsRoomsListSkeleton />
      </div>
    </div>
  </div>
);

/* ---------- 13. Maps & Routes Page ---------- */

export const MapsRoutesSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar mapa escolar" className="w-full min-h-screen bg-[#F2F2F7] pt-24 pb-12">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <Sk className="h-7 w-64 rounded-lg" />
          <Sk className="h-4 w-80 rounded-md" tone="soft" delay={1} />
        </div>
        <Sk className="h-10 w-44 rounded-xl" tone="strong" delay={2} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 space-y-3">
          <Sk className="h-10 w-full rounded-xl" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="p-3.5 rounded-xl border border-slate-100 space-y-2">
              <Sk className="h-4 w-40 rounded-md" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              <Sk className="h-3 w-32 rounded-md" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
            </div>
          ))}
        </div>
        <div className="lg:col-span-8 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col gap-3">
          <Sk className="w-full h-[440px] rounded-xl" tone="soft" delay={1} />
          <div className="grid grid-cols-3 gap-3">
            <Sk className="h-14 rounded-xl" tone="soft" delay={2} />
            <Sk className="h-14 rounded-xl" tone="soft" delay={3} />
            <Sk className="h-14 rounded-xl" tone="soft" delay={4} />
          </div>
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 14. Editorial / Legal / Pending / 404 ---------- */

export const QuickRequestsListSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar solicitações" className="space-y-3.5">
    {[0, 1, 2, 3].map((i) => (
      <div
        key={i}
        className="bg-white rounded-[14px] border border-[#e8e8ea] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 flex-1 min-w-0">
          <Sk className="w-10 h-10 rounded-xl shrink-0" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Sk className="h-4 w-48 rounded-md" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              <Sk className="h-5 w-24 rounded-md" tone="soft" delay={1} />
              <Sk className="h-5 w-20 rounded-md" tone="soft" delay={2} />
            </div>
            <Sk className="h-3.5 w-72 max-w-full rounded-md" tone="soft" delay={2} />
            <div className="flex items-center gap-4 pt-0.5">
              <Sk className="h-3 w-28 rounded-sm" tone="soft" delay={2} />
              <Sk className="h-3 w-32 rounded-sm" tone="soft" delay={3} />
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Sk className="h-9 w-28 rounded-xl" tone="soft" delay={2} />
          <Sk className="h-9 w-28 rounded-xl" tone="strong" delay={3} />
        </div>
      </div>
    ))}
  </div>
);

export const EditorialPageSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar conteúdo" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton compact />
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 space-y-5">
      {[0, 1, 2].map((s) => (
        <div key={s} className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-7 space-y-3">
          <Sk className="h-5 w-52 rounded-lg" delay={((s % 4) as 0 | 1 | 2 | 3)} />
          <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={1} />
          <Sk className="h-3.5 w-11/12 rounded-md" tone="soft" delay={2} />
          <Sk className="h-3.5 w-4/5 rounded-md" tone="soft" delay={3} />
        </div>
      ))}
    </div>
  </div>
);

/* ---------- 15. Inline Below-the-Fold Home Section Skeletons ---------- */

export const CyanCardsSkeleton: React.FC = () => (
  <section aria-hidden="true" className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="bg-white rounded-3xl border border-slate-200/80 p-6 space-y-4">
          <Sk className="w-12 h-12 rounded-2xl" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          <Sk className="h-5 w-40 rounded-lg" delay={1} />
          <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={2} />
          <Sk className="h-3.5 w-5/6 rounded-md" tone="soft" delay={2} />
          <Sk className="h-9 w-32 rounded-xl" delay={3} />
        </div>
      ))}
    </div>
  </section>
);

export const TeamSectionSkeleton: React.FC = () => (
  <section aria-hidden="true" className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
    <div className="flex flex-col items-center gap-2.5 text-center">
      <Sk className="h-7 w-72 rounded-xl" />
      <Sk className="h-4 w-96 max-w-full rounded-md" tone="soft" delay={1} />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 flex flex-col items-center gap-3">
          <Sk className="w-16 h-16 rounded-full" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          <Sk className="h-4 w-32 rounded-md" delay={1} />
          <Sk className="h-3 w-24 rounded-md" tone="soft" delay={2} />
          <Sk className="h-3 w-28 rounded-md" tone="soft" delay={2} />
        </div>
      ))}
    </div>
  </section>
);

export const HomeDashboardSkeleton: React.FC = () => (
  <div role="status" aria-label="A carregar painel inicial" className="w-full min-h-screen bg-[#F2F2F7] pb-16">
    <PageHeroBandSkeleton />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-8">
      <KpiStripSkeleton count={4} />
      <CyanCardsSkeleton />
      <TeamSectionSkeleton />
    </div>
  </div>
);

export const PublicLandingSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar página inicial"
    className="w-full min-h-[calc(100vh-70px)] bg-[#fafbfc] flex flex-col items-center justify-center px-4 pt-28 pb-24"
  >
    <div className="max-w-4xl w-full flex flex-col items-center gap-8">
      <div className="space-y-3 w-full flex flex-col items-center">
        <Sk className="h-11 sm:h-14 w-4/5 max-w-2xl rounded-2xl" />
        <Sk className="h-11 sm:h-14 w-3/4 max-w-xl rounded-2xl" delay={1} />
      </div>
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <Sk className="h-14 w-48 rounded-2xl" tone="strong" delay={2} />
        <Sk className="h-14 w-56 rounded-2xl" tone="soft" delay={3} />
      </div>
      <div className="pt-8 border-t border-slate-200/60 flex items-center justify-center gap-10 w-full max-w-xl">
        <Sk className="h-20 w-24 rounded-2xl" tone="soft" delay={3} />
        <Sk className="h-20 w-24 rounded-2xl" tone="soft" delay={4} />
      </div>
    </div>
  </div>
);

export const ModalLoadingSkeleton: React.FC<{ label?: string }> = ({
  label = 'A preparar documento oficial...',
}) => (
  <div
    role="status"
    aria-label={label}
    className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
  >
    <div className="w-full max-w-4xl rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-6">
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-2 flex-1">
          <Sk className="h-5 w-64 max-w-full rounded-lg" />
          <Sk className="h-3.5 w-44 rounded-md" tone="soft" delay={1} />
        </div>
        <Sk className="h-9 w-9 rounded-full" tone="soft" delay={2} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Sk className="h-20 rounded-2xl" delay={1} />
        <Sk className="h-20 rounded-2xl" delay={2} />
        <Sk className="h-20 rounded-2xl" delay={3} />
      </div>
      <div className="space-y-3">
        <Sk className="h-48 w-full rounded-2xl" tone="soft" delay={2} />
        <div className="flex justify-end gap-3 pt-2">
          <Sk className="h-10 w-32 rounded-xl" tone="soft" delay={3} />
          <Sk className="h-10 w-40 rounded-xl" tone="strong" delay={4} />
        </div>
      </div>
    </div>
  </div>
);

/* ---------- Smart Route-Aware Skeleton Dispatcher ---------- */

interface PageRouteSkeletonProps {
  view: string;
  page: 'home' | 'login' | 'register';
  isSessionStarted?: boolean;
}

export const PageRouteSkeleton: React.FC<PageRouteSkeletonProps> = React.memo(
  ({ view, page, isSessionStarted = false }) => {
    if (page === 'login' || page === 'register') {
      return <AuthPageSkeleton />;
    }

    switch (view) {
      case 'admin-alunos':
      case 'diretor-alunos':
        return <StudentsPageSkeleton />;

      case 'admin-escolas':
        return <SchoolsPageSkeleton />;

      case 'admin-directores':
      case 'admin-professores':
      case 'diretor-professores':
      case 'professor-turma':
      case 'minha-turma':
      case 'turma':
        return <DirectoryTableSkeleton />;

      case 'admin-estatisticas':
      case 'diretor-estatisticas':
      case 'professor-estatisticas':
        return <StatisticsPageSkeleton />;

      case 'diretor-pautas':
        return <PautasPageSkeleton />;

      case 'admin-aprovacoes':
      case 'admin-inscricoes':
      case 'diretor-aprovacoes':
      case 'diretor-inscricoes':
        return <ApprovalsPageSkeleton />;

      case 'diretor-presenca':
      case 'professor-presenca':
        return <AttendancePageSkeleton />;

      case 'admin-perfil':
      case 'diretor-perfil':
      case 'professor-perfil':
      case 'aluno-perfil':
        return <ProfilePageSkeleton />;

      case 'declaracao-efectividade':
      case 'servicos-sigre':
      case 'sigre-servicos':
      case 'efectividade':
      case 'mapa-efectividade':
      case 'guia-ferias':
      case 'guia-de-ferias':
      case 'declaracao-servico':
      case 'declaracao-de-servico':
      case 'servico':
      case 'guia-colocacao':
      case 'ficha-avaliacao':
      case 'cadastro-docente':
      case 'pedido-vaga':
      case 'pedidos-vaga':
      case 'servicos-rapidos':
      case 'servicos-sem-login':
      case 'servicos-cidadao':
      case 'balcao-rapido':
      case 'pedidos-rapidos':
      case 'admin-servicos-rapidos':
      case 'diretor-servicos-rapidos':
        return <OfficialDocumentPageSkeleton />;

      case 'diretor-salas':
      case 'diretor-classes':
      case 'admin-anuncios':
      case 'cases':
      case 'casos':
      case 'casos-de-sucesso':
      case 'sucesso':
        return <CardGridPageSkeleton />;

      case 'reunioes':
      case 'reunioes-salas':
        return <MeetingsHubSkeleton />;

      case 'mapas':
      case 'rotas':
      case 'mapa':
        return <MapsRoutesSkeleton />;

      case 'faq':
      case 'perguntas':
      case 'sobre':
      case 'termos':
      case 'privacidade':
      case 'seguranca':
      case 'obrigado':
      case 'thank-you':
      case 'agradecimento':
      case 'confirmacao':
      case '404':
      case 'not-found':
      case 'erro-404':
        return <EditorialPageSkeleton />;

      case 'home':
      default:
        return isSessionStarted ? <HomeDashboardSkeleton /> : <PublicLandingSkeleton />;
    }
  }
);

PageRouteSkeleton.displayName = 'PageRouteSkeleton';
