import React from 'react';
import { useAppEnvironment } from '../../utils/appEnvironment';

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

/**
 * Mirrors Hero.tsx when rendered with `customTitle` on authenticated inner pages:
 * pure white MD3 strip with 1px bottom border and single title line.
 */
const PageHeaderStripSkeleton: React.FC<{
  withBack?: boolean;
  withSubtitle?: boolean;
  withActions?: boolean;
  widthClass?: string;
}> = ({
  withBack = false,
  withSubtitle = false,
  withActions = false,
  widthClass = 'max-w-7xl',
}) => (
  <div className="w-full bg-[#FFFFFF] border-b border-[#E1E3E8] py-4 sm:py-5">
    <div
      className={`${widthClass} mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {withBack && (
          <Sk className="w-11 h-11 rounded-full shrink-0 -ml-1" tone="soft" />
        )}
        <div className="min-w-0 space-y-1.5">
          <Sk className="h-6 sm:h-7 w-52 sm:w-72 rounded-lg" tone="strong" />
          {withSubtitle && (
            <Sk
              className="h-3.5 w-64 sm:w-96 max-w-full rounded-md"
              tone="soft"
              delay={1}
            />
          )}
        </div>
      </div>

      {withActions && (
        <div className="flex items-center gap-2 shrink-0">
          <Sk className="h-10 sm:h-11 w-28 sm:w-32 rounded-full" tone="soft" delay={1} />
          <Sk className="h-10 sm:h-11 w-32 sm:w-36 rounded-full" delay={2} />
        </div>
      )}
    </div>
  </div>
);

/**
 * Mirrors CasesPage.tsx — the only route in SIGRE with a coral hero band.
 */
const CasesHeroBandSkeleton: React.FC = () => (
  <div className="w-full bg-[#E05A4F] border-b border-white/15 py-8 px-4 sm:px-6 lg:px-8">
    <div className="max-w-7xl mx-auto space-y-3 text-left">
      <Sk className="h-7 sm:h-9 w-72 sm:w-[440px] max-w-full rounded-xl" tone="dark" />
      <Sk className="h-4 w-full max-w-2xl rounded-md" tone="dark" delay={1} />
      <Sk className="h-4 w-4/5 max-w-lg rounded-md" tone="dark" delay={2} />
    </div>
  </div>
);

const KpiStripSkeleton: React.FC<{
  count?: 4 | 5 | 6;
  gridClass?: string;
}> = ({ count = 4, gridClass }) => {
  const resolvedGrid =
    gridClass ||
    (count === 6
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
      : count === 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : 'grid-cols-2 lg:grid-cols-4');
  return (
    <div className={`grid ${resolvedGrid} gap-3 sm:gap-4`}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-5 space-y-2.5 min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <Sk
              className="h-3.5 w-20 rounded-md"
              tone="soft"
              delay={((i % 4) as 0 | 1 | 2 | 3)}
            />
            <Sk
              className="w-8 h-8 rounded-full shrink-0"
              tone="soft"
              delay={((i % 4) as 0 | 1 | 2 | 3)}
            />
          </div>
          <Sk
            className="h-7 w-14 sm:w-16 rounded-lg"
            tone="strong"
            delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)}
          />
          <Sk
            className="h-3 w-24 max-w-full rounded-md"
            tone="soft"
            delay={(((i + 2) % 4) as 0 | 1 | 2 | 3)}
          />
        </div>
      ))}
    </div>
  );
};

const MobileCardsListSkeleton: React.FC<{ count?: number; withMetaGrid?: boolean }> = ({
  count = 4,
  withMetaGrid = false,
}) => (
  <div className="md:hidden space-y-3">
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="bg-white rounded-[18px] border border-[#E1E3E8] p-4 space-y-3"
      >
        <div className="flex items-center gap-3">
          <Sk
            className="w-10 h-10 rounded-full shrink-0"
            tone="soft"
            delay={((i % 4) as 0 | 1 | 2 | 3)}
          />
          <div className="flex-1 min-w-0 space-y-1.5">
            <Sk
              className="h-4 w-3/4 rounded-md"
              tone="strong"
              delay={((i % 4) as 0 | 1 | 2 | 3)}
            />
            <Sk
              className="h-3 w-1/2 rounded-md"
              tone="soft"
              delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)}
            />
          </div>
          <Sk className="h-6 w-14 rounded-full shrink-0" tone="soft" />
        </div>
        {withMetaGrid && (
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8E8ED]">
            <Sk className="h-9 rounded-[12px]" tone="soft" />
            <Sk className="h-9 rounded-[12px]" tone="soft" delay={1} />
          </div>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          <Sk className="h-3.5 w-24 rounded-md" tone="soft" />
          <Sk className="h-8 w-20 rounded-full" tone="soft" delay={1} />
        </div>
      </div>
    ))}
  </div>
);

const DesktopTableSkeleton: React.FC<{
  rows?: number;
  cols?: number;
  roundedClass?: string;
}> = ({ rows = 6, cols = 6, roundedClass = 'rounded-[28px]' }) => (
  <div
    className={`hidden md:block bg-white ${roundedClass} shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden`}
  >
    {/* Table header */}
    <div className="px-5 py-3.5 bg-[#F8F9FA] border-b border-[#E8E8ED] flex items-center gap-4">
      <Sk className="h-3.5 w-10 rounded shrink-0" tone="soft" />
      <Sk className="h-3.5 flex-1 max-w-[200px] rounded" tone="soft" delay={1} />
      {Array.from({ length: Math.max(0, cols - 3) }).map((_, i) => (
        <Sk
          key={i}
          className="h-3.5 w-20 lg:w-24 rounded shrink-0"
          tone="soft"
          delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)}
        />
      ))}
      <Sk className="h-3.5 w-16 rounded shrink-0 ml-auto" tone="soft" delay={2} />
    </div>

    {/* Table rows */}
    <div className="divide-y divide-[#F0F1F4]">
      {Array.from({ length: rows }).map((_, row) => (
        <div key={row} className="px-5 py-3.5 flex items-center gap-4">
          <Sk
            className="w-8 h-8 rounded-full shrink-0"
            tone="soft"
            delay={((row % 4) as 0 | 1 | 2 | 3)}
          />
          <div className="flex-1 min-w-0 max-w-[220px] space-y-1.5">
            <Sk
              className="h-3.5 w-4/5 rounded-md"
              tone="strong"
              delay={((row % 4) as 0 | 1 | 2 | 3)}
            />
            <Sk
              className="h-3 w-3/5 rounded-md"
              tone="soft"
              delay={(((row + 1) % 4) as 0 | 1 | 2 | 3)}
            />
          </div>
          {Array.from({ length: Math.max(0, cols - 3) }).map((_, c) => (
            <Sk
              key={c}
              className="h-3.5 w-16 lg:w-24 rounded-md shrink-0"
              tone="soft"
              delay={(((row + c) % 4) as 0 | 1 | 2 | 3)}
            />
          ))}
          <Sk
            className="h-7 w-16 rounded-full shrink-0 ml-auto"
            tone="soft"
            delay={(((row + 2) % 4) as 0 | 1 | 2 | 3)}
          />
        </div>
      ))}
    </div>
  </div>
);

const MobileFilterStackSkeleton: React.FC<{ withChips?: boolean }> = ({
  withChips = true,
}) => (
  <div className="md:hidden space-y-2.5">
    <Sk className="h-12 w-full rounded-[12px]" tone="soft" />
    {withChips ? (
      <div className="flex items-center gap-2 overflow-hidden">
        <Sk className="h-9 w-20 rounded-full shrink-0" tone="strong" />
        <Sk className="h-9 w-24 rounded-full shrink-0" tone="soft" delay={1} />
        <Sk className="h-9 w-24 rounded-full shrink-0" tone="soft" delay={2} />
        <Sk className="h-9 w-20 rounded-full shrink-0" tone="soft" delay={3} />
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2">
        <Sk className="h-10 rounded-full" tone="soft" />
        <Sk className="h-10 rounded-full" tone="soft" delay={1} />
      </div>
    )}
  </div>
);

const DesktopToolbarSkeleton: React.FC<{ filtersCount?: number }> = ({
  filtersCount = 3,
}) => (
  <div className="hidden md:flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
    <Sk className="h-11 flex-1 min-w-[200px] lg:max-w-md rounded-full" tone="soft" />
    <div className="flex items-center gap-2 shrink-0">
      {Array.from({ length: filtersCount }).map((_, i) => (
        <Sk
          key={i}
          className="h-10 w-28 lg:w-32 rounded-full"
          tone="soft"
          delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)}
        />
      ))}
    </div>
  </div>
);

const BentoHeaderRowSkeleton: React.FC<{
  kpiCount?: 2 | 3;
  kpiGridClass?: string;
}> = ({ kpiCount = 3, kpiGridClass }) => (
  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
    <div className="lg:col-span-8 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 flex flex-col justify-between gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <Sk className="h-5 w-44 sm:w-56 rounded-lg" tone="strong" />
          <Sk className="h-3.5 w-60 sm:w-80 max-w-full rounded-md" tone="soft" delay={1} />
        </div>
        <Sk className="h-9 w-28 rounded-full shrink-0" tone="soft" delay={1} />
      </div>
      <div
        className={`grid ${
          kpiGridClass ||
          (kpiCount === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')
        } gap-2.5 sm:gap-3`}
      >
        {Array.from({ length: kpiCount }).map((_, i) => (
          <div
            key={i}
            className={`rounded-[16px] md:rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] p-3.5 sm:p-4 space-y-2 ${
              kpiCount === 3 && i === 2 && !kpiGridClass ? 'col-span-2 sm:col-span-1' : ''
            }`}
          >
            <Sk className="h-3 w-16 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-6 w-14 rounded-md" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
          </div>
        ))}
      </div>
    </div>

    <div className="lg:col-span-4 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 flex flex-col justify-between gap-4">
      <div className="space-y-2">
        <Sk className="h-4 w-32 rounded-md" tone="strong" delay={1} />
        <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={2} />
        <Sk className="h-3.5 w-4/5 rounded-md" tone="soft" delay={2} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Sk className="h-10 flex-1 min-w-[110px] rounded-full" delay={1} />
        <Sk className="h-10 flex-1 min-w-[110px] rounded-full" tone="soft" delay={2} />
      </div>
    </div>
  </div>
);

/* ---------- 1. Auth Page (Login / Register) ---------- */

export const AuthPageSkeleton: React.FC<{ mode?: 'login' | 'register' }> = ({
  mode = 'login',
}) => (
  <div
    role="status"
    aria-label="A carregar autenticação"
    className="min-h-screen w-full bg-[#FFFFFF] flex flex-col"
  >
    {/* Minimal Top Bar mirror (max-w-4xl) */}
    <div className="w-full max-w-4xl mx-auto px-4 pt-4 pb-2 flex items-center justify-between gap-3">
      <Sk className="h-10 w-24 rounded-full" tone="soft" />
      <Sk className="h-10 w-32 rounded-full" tone="soft" delay={1} />
    </div>

    {mode === 'register' ? (
      /* 3-Step Registration Wizard mirror (max-w-[760px]) */
      <div className="flex-1 w-full px-4 pt-2 pb-12">
        <div className="w-full max-w-[760px] mx-auto rounded-[24px] border border-[#E1E3E8] bg-[#FFFFFF] p-5 sm:p-8 space-y-6">
          <div className="space-y-2">
            <Sk className="h-3.5 w-28 rounded-md" tone="soft" />
            <Sk className="h-7 sm:h-8 w-64 sm:w-80 rounded-lg" tone="strong" delay={1} />
            <Sk className="h-4 w-full max-w-md rounded-md" tone="soft" delay={2} />
          </div>

          {/* Stepper */}
          <div className="grid grid-cols-3 gap-3 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-2.5">
                <Sk className="w-8 h-8 rounded-full shrink-0" tone={i === 0 ? 'strong' : 'soft'} delay={((i + 1) as 1 | 2 | 3)} />
                <div className="hidden sm:block flex-1 space-y-1">
                  <Sk className="h-3 w-16 rounded" tone="soft" />
                  <Sk className="h-2.5 w-20 rounded" tone="soft" />
                </div>
              </div>
            ))}
          </div>

          {/* Choice cards grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-[16px] border border-[#E1E3E8] p-4 flex items-center gap-3"
              >
                <Sk className="w-10 h-10 rounded-[12px] shrink-0" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <div className="flex-1 space-y-1.5">
                  <Sk className="h-4 w-3/4 rounded-md" tone="strong" />
                  <Sk className="h-3 w-full rounded-md" tone="soft" />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E1E3E8]">
            <Sk className="h-11 w-28 rounded-full" tone="soft" />
            <Sk className="h-11 w-36 rounded-full" delay={1} />
          </div>
        </div>
      </div>
    ) : (
      /* Centered Minimal Login mirror (max-w-[420px]) */
      <div className="flex-1 w-full px-5 sm:px-6 pt-4 pb-12 flex items-center justify-center">
        <div className="w-full max-w-[420px] mx-auto space-y-5">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <Sk className="w-12 h-12 rounded-2xl" />
            <Sk className="h-7 w-48 rounded-lg" tone="strong" delay={1} />
            <Sk className="h-4 w-64 max-w-full rounded-md" tone="soft" delay={2} />
          </div>

          <Sk className="h-12 w-full rounded-full" tone="soft" delay={1} />

          <div className="flex items-center gap-3 py-1">
            <div className="flex-1 h-px bg-[#E1E3E8]" />
            <Sk className="h-3 w-12 rounded" tone="soft" />
            <div className="flex-1 h-px bg-[#E1E3E8]" />
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Sk className="h-3.5 w-24 rounded-md" tone="soft" />
              <Sk className="h-12 w-full rounded-[12px]" tone="soft" delay={1} />
            </div>
            <div className="space-y-1.5">
              <Sk className="h-3.5 w-28 rounded-md" tone="soft" delay={1} />
              <Sk className="h-12 w-full rounded-[12px]" tone="soft" delay={2} />
            </div>
            <div className="flex items-center justify-between pt-0.5">
              <Sk className="h-4 w-28 rounded-md" tone="soft" />
              <Sk className="h-4 w-32 rounded-md" tone="soft" delay={1} />
            </div>
            <Sk className="h-12 w-full rounded-full" delay={2} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <Sk className="h-10 rounded-full" tone="soft" />
            <Sk className="h-10 rounded-full" tone="soft" delay={1} />
          </div>
        </div>
      </div>
    )}
  </div>
);

/* ---------- 2. Students Page Skeleton (Admin & Director) ---------- */

export const StudentsPageSkeleton: React.FC<{ variant?: 'admin' | 'director' }> = ({
  variant = 'admin',
}) => {
  if (variant === 'director') {
    return (
      <div
        role="status"
        aria-label="A carregar alunos"
        className="w-full min-h-screen bg-[#FFFFFF]"
      >
        <PageHeaderStripSkeleton widthClass="max-w-6xl" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 sm:py-12 space-y-5">
          {/* Summary Bar Card mirror */}
          <div className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-wrap items-center gap-2 w-full lg:w-auto">
              {[0, 1, 2, 3].map((i) => (
                <Sk key={i} className="h-14 lg:w-28 rounded-[16px] md:rounded-[20px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Sk className="h-10 w-32 rounded-full" delay={1} />
              <Sk className="h-10 w-24 rounded-full" tone="soft" delay={2} />
            </div>
          </div>

          <MobileFilterStackSkeleton withChips />
          <DesktopToolbarSkeleton filtersCount={3} />
          <MobileCardsListSkeleton count={5} withMetaGrid />
          <DesktopTableSkeleton rows={7} cols={6} />
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label="A carregar alunos da rede"
      className="w-full min-h-screen bg-[#FFFFFF]"
    >
      <PageHeaderStripSkeleton widthClass="max-w-7xl" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 sm:py-10 space-y-6">
        {/* Pill tab bar */}
        <div className="inline-flex items-center gap-1 p-1.5 bg-[#F3F5F8] rounded-full max-w-full overflow-hidden">
          <Sk className="h-9 w-28 rounded-full" tone="strong" />
          <Sk className="h-9 w-32 rounded-full" tone="soft" delay={1} />
          <Sk className="h-9 w-28 rounded-full hidden sm:block" tone="soft" delay={2} />
        </div>

        {/* 8/4 Bento: 6 KPIs + summary panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-5 space-y-2.5"
              >
                <Sk className="h-3.5 w-20 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-7 w-16 rounded-lg" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-3 w-24 rounded" tone="soft" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-4 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 flex flex-col justify-between gap-4">
            <Sk className="h-5 w-36 rounded-lg" tone="strong" delay={1} />
            <Sk className="h-24 w-full rounded-[16px]" tone="soft" delay={2} />
            <Sk className="h-10 w-full rounded-full" delay={3} />
          </div>
        </div>

        <MobileFilterStackSkeleton withChips />
        <DesktopToolbarSkeleton filtersCount={4} />
        <MobileCardsListSkeleton count={5} withMetaGrid />
        <DesktopTableSkeleton rows={7} cols={6} />
      </div>
    </div>
  );
};

/* ---------- 3. Schools Page Skeleton (Admin) ---------- */

export const SchoolsPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar escolas"
    className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
  >
    <PageHeaderStripSkeleton widthClass="max-w-7xl" />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      {/* Search + action bar */}
      <div className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-3 sm:p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <Sk className="h-11 flex-1 sm:max-w-md rounded-full" tone="soft" />
        <div className="flex items-center gap-2 shrink-0">
          <Sk className="h-10 flex-1 sm:flex-none sm:w-28 rounded-full" tone="soft" delay={1} />
          <Sk className="h-10 flex-1 sm:flex-none sm:w-32 rounded-full" delay={2} />
        </div>
      </div>

      {/* Overview 8/4 Bento */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6">
          <Sk className="h-[220px] sm:h-[260px] w-full rounded-[20px]" tone="soft" />
        </div>
        <div className="lg:col-span-4 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
          <Sk className="h-5 w-40 rounded-lg" tone="strong" delay={1} />
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Sk key={i} className="h-20 rounded-[18px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            ))}
          </div>
          <Sk className="h-10 w-full rounded-full" delay={2} />
        </div>
      </div>

      {/* 6-KPI Strip */}
      <KpiStripSkeleton count={6} />

      <MobileFilterStackSkeleton withChips />

      {/* Mobile stacked school cards / Desktop 3-col grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 md:gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="bg-white rounded-[20px] md:rounded-[24px] border border-[#E1E3E8] p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Sk className="w-11 h-11 rounded-[14px] shrink-0" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <div className="space-y-1.5 min-w-0">
                  <Sk className="h-4 w-36 sm:w-44 rounded-md" tone="strong" />
                  <Sk className="h-3 w-24 rounded-md" tone="soft" delay={1} />
                </div>
              </div>
              <Sk className="h-6 w-16 rounded-full shrink-0" tone="soft" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Sk className="h-14 rounded-[14px]" tone="soft" />
              <Sk className="h-14 rounded-[14px]" tone="soft" delay={1} />
              <Sk className="h-14 rounded-[14px]" tone="soft" delay={2} />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#E8E8ED]">
              <Sk className="h-3.5 w-28 rounded" tone="soft" />
              <Sk className="h-8 w-20 rounded-full" tone="soft" delay={1} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 4. Directory / Teachers / Directors / Teacher Class Skeleton ---------- */

export const DirectoryTableSkeleton: React.FC<{
  variant?: 'admin-directors' | 'admin-teachers' | 'director-teachers' | 'teacher-class';
}> = ({ variant = 'admin-teachers' }) => {
  if (variant === 'teacher-class') {
    return (
      <div
        role="status"
        aria-label="A carregar turma"
        className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-16 space-y-4 sm:space-y-6 bg-[#FFFFFF]"
      >
        {/* Class context header card */}
        <div className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-6 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-2 min-w-0">
              <Sk className="h-6 w-48 sm:w-64 rounded-lg" tone="strong" />
              <Sk className="h-3.5 w-60 max-w-full rounded-md" tone="soft" delay={1} />
            </div>
            <Sk className="h-10 w-36 rounded-full shrink-0" delay={1} />
          </div>
          <div className="flex items-center gap-2 pt-1 overflow-hidden">
            <Sk className="h-9 w-24 rounded-full shrink-0" tone="strong" />
            <Sk className="h-9 w-28 rounded-full shrink-0" tone="soft" delay={1} />
            <Sk className="h-9 w-24 rounded-full shrink-0" tone="soft" delay={2} />
          </div>
        </div>

        {/* 2-tab mode selector (Alunos / Lançar Notas) */}
        <div className="bg-white rounded-[18px] md:rounded-full border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <Sk className="h-11 rounded-[14px] md:rounded-full" tone="strong" />
          <Sk className="h-11 rounded-[14px] md:rounded-full" tone="soft" delay={1} />
        </div>

        {/* 4 compact KPI cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-white rounded-[16px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-5 min-h-[104px] flex flex-col justify-between"
            >
              <Sk className="h-3.5 w-24 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              <div className="space-y-1.5 mt-2">
                <Sk className="h-7 w-14 rounded-lg" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-3 w-20 rounded" tone="soft" />
              </div>
            </div>
          ))}
        </div>

        {/* Student list card */}
        <div className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E1E3E8]">
            <Sk className="h-5 w-40 rounded-lg" tone="strong" />
            <Sk className="hidden md:block h-9 w-36 rounded-full" tone="soft" delay={1} />
          </div>
          <MobileFilterStackSkeleton withChips />
          <div className="hidden md:flex items-center gap-2.5 bg-[#F8F9FA] rounded-[20px] p-3">
            <Sk className="h-10 flex-1 max-w-sm rounded-full" tone="soft" />
            <Sk className="h-10 w-28 rounded-full" tone="soft" delay={1} />
            <Sk className="h-10 w-28 rounded-full" tone="soft" delay={2} />
          </div>
          <MobileCardsListSkeleton count={4} withMetaGrid />
          <DesktopTableSkeleton rows={6} cols={5} roundedClass="rounded-[20px]" />
        </div>
      </div>
    );
  }

  if (variant === 'director-teachers') {
    return (
      <div
        role="status"
        aria-label="A carregar professores"
        className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
      >
        <PageHeaderStripSkeleton widthClass="max-w-6xl" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
          <div className="bg-white p-5 sm:p-6 rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] space-y-4">
            <div className="flex items-center justify-between gap-3">
              <Sk className="h-5 w-44 rounded-lg" tone="strong" />
              <Sk className="h-9 w-28 rounded-full" tone="soft" delay={1} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[0, 1, 2].map((i) => (
                <Sk key={i} className="h-16 rounded-[18px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
          </div>

          <MobileFilterStackSkeleton withChips />
          <DesktopToolbarSkeleton filtersCount={3} />
          <MobileCardsListSkeleton count={4} withMetaGrid />
          <DesktopTableSkeleton rows={6} cols={6} />
        </div>
      </div>
    );
  }

  const isDirectors = variant === 'admin-directors';

  return (
    <div
      role="status"
      aria-label={isDirectors ? 'A carregar directores' : 'A carregar professores'}
      className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
    >
      <PageHeaderStripSkeleton widthClass="max-w-7xl" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <BentoHeaderRowSkeleton
          kpiCount={3}
          kpiGridClass={isDirectors ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-3'}
        />

        {isDirectors ? (
          <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[#F3F5F8] max-w-full overflow-hidden">
            <Sk className="h-9 w-28 rounded-full" tone="strong" />
            <Sk className="h-9 w-32 rounded-full" tone="soft" delay={1} />
            <Sk className="h-9 w-28 rounded-full hidden sm:block" tone="soft" delay={2} />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <Sk key={i} className="h-20 rounded-[20px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            ))}
          </div>
        )}

        <MobileFilterStackSkeleton withChips />
        <DesktopToolbarSkeleton filtersCount={3} />
        <MobileCardsListSkeleton count={5} withMetaGrid />
        <DesktopTableSkeleton rows={6} cols={isDirectors ? 5 : 6} />
      </div>
    </div>
  );
};

/* ---------- 5. Statistics Page Skeleton (Admin / Director / Teacher) ---------- */

export const StatisticsPageSkeleton: React.FC<{
  variant?: 'admin' | 'director' | 'teacher';
}> = ({ variant = 'admin' }) => {
  if (variant === 'teacher') {
    return (
      <div
        role="status"
        aria-label="A carregar estatísticas"
        className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6 pb-24 bg-[#FFFFFF] space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <Sk className="h-7 w-52 rounded-lg" tone="strong" />
            <Sk className="h-4 w-72 max-w-full rounded-md" tone="soft" delay={1} />
          </div>
          <Sk className="h-10 w-32 rounded-full shrink-0" tone="soft" delay={1} />
        </div>

        <KpiStripSkeleton count={4} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-5 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
            <Sk className="h-5 w-40 rounded-lg" tone="strong" />
            <div className="flex items-center justify-center py-4">
              <Sk className="w-44 h-44 rounded-full" tone="soft" delay={1} />
            </div>
          </div>
          <div className="lg:col-span-7 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
            <Sk className="h-5 w-48 rounded-lg" tone="strong" />
            <Sk className="h-52 w-full rounded-[16px]" tone="soft" delay={1} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'director') {
    return (
      <div
        role="status"
        aria-label="A carregar estatísticas da escola"
        className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
      >
        <PageHeaderStripSkeleton widthClass="max-w-6xl" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
          <div className="max-w-5xl mx-auto">
            <KpiStripSkeleton count={4} gridClass="grid-cols-2 lg:grid-cols-4" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-6 space-y-4">
              <Sk className="h-5 w-40 rounded-lg" tone="strong" />
              <div className="flex items-center justify-center py-4">
                <Sk className="w-40 h-40 rounded-full" tone="soft" delay={1} />
              </div>
            </div>
            <div className="lg:col-span-7 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-6 space-y-4">
              <Sk className="h-5 w-52 rounded-lg" tone="strong" />
              <Sk className="h-52 w-full rounded-[16px]" tone="soft" delay={1} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-6">
              <Sk className="h-52 w-full rounded-[16px]" tone="soft" delay={1} />
            </div>
            <div className="lg:col-span-7 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-6">
              <Sk className="h-52 w-full rounded-[16px]" tone="soft" delay={2} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* Admin Statistics */
  return (
    <div
      role="status"
      aria-label="A carregar estatísticas da rede"
      className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
    >
      <PageHeaderStripSkeleton widthClass="max-w-7xl" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
        {/* Row 1: 5/7 Bento charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-5 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
            <Sk className="h-5 w-44 rounded-lg" tone="strong" />
            <div className="flex items-center justify-center py-4">
              <Sk className="w-44 h-44 rounded-full" tone="soft" delay={1} />
            </div>
          </div>
          <div className="lg:col-span-7 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
            <Sk className="h-5 w-52 rounded-lg" tone="strong" />
            <Sk className="h-52 w-full rounded-[16px]" tone="soft" delay={1} />
          </div>
        </div>

        {/* Row 2: 4/4/4 Bento */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-4 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-3">
            <Sk className="h-5 w-36 rounded-lg" tone="strong" />
            <Sk className="h-44 w-full rounded-[16px]" tone="soft" delay={1} />
          </div>
          <div className="lg:col-span-4 bg-white rounded-[24px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 sm:p-6 space-y-3">
            <Sk className="h-5 w-36 rounded-lg" tone="strong" delay={1} />
            <Sk className="h-44 w-full rounded-[16px]" tone="soft" delay={2} />
          </div>
          <div className="lg:col-span-4 grid grid-cols-2 gap-4 items-stretch">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-white rounded-[20px] md:rounded-[24px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 flex flex-col justify-between"
              >
                <Sk className="h-3 w-16 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-7 w-14 rounded-lg mt-2" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
              </div>
            ))}
          </div>
        </div>

        <MobileCardsListSkeleton count={4} withMetaGrid />
        <DesktopTableSkeleton rows={5} cols={6} />
      </div>
    </div>
  );
};

/* ---------- 6. Pautas & Mini-Pautas Page Skeleton ---------- */

export const PautasPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar pautas e mini-pautas"
    className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
  >
    <PageHeaderStripSkeleton widthClass="max-w-7xl" />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      {/* Mobile selectors */}
      <div className="md:hidden space-y-2.5">
        <Sk className="h-12 w-full rounded-[12px]" tone="soft" />
        <div className="grid grid-cols-2 gap-2">
          <Sk className="h-11 rounded-[12px]" tone="soft" delay={1} />
          <Sk className="h-11 rounded-[12px]" tone="soft" delay={2} />
        </div>
      </div>

      {/* Desktop pill tabs & 5-col filter bar */}
      <div className="hidden md:flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 bg-[#F3F5F8] p-1 rounded-full">
          <Sk className="h-9 w-28 rounded-full" tone="strong" />
          <Sk className="h-9 w-28 rounded-full" tone="soft" delay={1} />
          <Sk className="h-9 w-28 rounded-full" tone="soft" delay={2} />
        </div>
      </div>

      <div className="hidden md:grid grid-cols-2 lg:grid-cols-5 gap-3 pb-4 border-b border-[#E1E3E8]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-1.5">
            <Sk className="h-3 w-16 rounded" tone="soft" />
            <Sk className="h-11 w-full rounded-[12px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          </div>
        ))}
      </div>

      {/* Info strip */}
      <Sk className="h-12 w-full rounded-[16px] md:rounded-[20px]" tone="soft" />

      {/* Mobile stacked grade cards */}
      <MobileCardsListSkeleton count={5} withMetaGrid />

      {/* Desktop institutional bordered pauta table */}
      <div className="hidden md:block bg-white rounded-lg border border-[#E1E3E8] overflow-hidden">
        <div className="grid grid-cols-6 divide-x divide-[#E1E3E8] bg-[#F8F9FA] p-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Sk key={i} className="h-3.5 w-3/4 mx-auto rounded" tone="soft" />
          ))}
        </div>
        <div className="divide-y divide-[#E8E8ED]">
          {Array.from({ length: 8 }).map((_, r) => (
            <div key={r} className="grid grid-cols-6 divide-x divide-[#F0F1F4] px-3 py-3">
              {[0, 1, 2, 3, 4, 5].map((c) => (
                <Sk
                  key={c}
                  className={`h-3.5 rounded ${c === 0 ? 'w-4/5' : 'w-12 mx-auto'}`}
                  tone={c === 0 ? 'strong' : 'soft'}
                  delay={(((r + c) % 4) as 0 | 1 | 2 | 3)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 7. Approvals / Homologações Skeleton ---------- */

export const ApprovalsPageSkeleton: React.FC<{ variant?: 'admin' | 'director' }> = ({
  variant = 'admin',
}) => (
  <div
    role="status"
    aria-label="A carregar homologações"
    className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
  >
    <PageHeaderStripSkeleton widthClass="max-w-7xl" />
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {variant === 'admin' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-5 space-y-3.5">
            <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[#F3F5F8] max-w-full overflow-hidden">
              <Sk className="h-9 w-24 rounded-full" tone="strong" />
              <Sk className="h-9 w-24 rounded-full" tone="soft" delay={1} />
              <Sk className="h-9 w-24 rounded-full" tone="soft" delay={2} />
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Sk className="h-10 flex-1 rounded-full" tone="soft" />
              <Sk className="h-10 w-full sm:w-40 rounded-full" tone="soft" delay={1} />
              <Sk className="h-10 w-full sm:w-32 rounded-full" tone="soft" delay={2} />
            </div>
          </div>
          <div className="lg:col-span-4 bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 flex flex-col justify-between gap-3">
            <Sk className="h-4 w-36 rounded-md" tone="strong" delay={1} />
            <div className="grid grid-cols-2 gap-2.5">
              <Sk className="h-16 rounded-[16px]" tone="soft" />
              <Sk className="h-16 rounded-[16px]" tone="soft" delay={1} />
            </div>
          </div>
        </div>
      ) : (
        <>
          <MobileFilterStackSkeleton withChips />
          <DesktopToolbarSkeleton filtersCount={3} />
        </>
      )}

      <MobileCardsListSkeleton count={4} withMetaGrid />
      <DesktopTableSkeleton rows={6} cols={5} />
    </div>
  </div>
);

/* ---------- 8. Attendance / Livro de Ponto Skeleton ---------- */

export const AttendancePageSkeleton: React.FC<{ variant?: 'director' | 'teacher' }> = ({
  variant = 'director',
}) => (
  <div
    role="status"
    aria-label="A carregar livro de ponto"
    className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-16"
  >
    <div
      className={`${
        variant === 'teacher' ? 'max-w-[1180px] px-3.5 sm:px-6 pt-5 sm:pt-8' : 'max-w-7xl px-4 sm:px-6 pt-6'
      } mx-auto space-y-5`}
    >
      {/* Header & Date Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <Sk className="h-7 w-48 sm:w-64 rounded-lg" tone="strong" />
          <Sk className="h-4 w-64 max-w-full rounded-md" tone="soft" delay={1} />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Sk className="h-11 w-36 rounded-full" tone="soft" delay={1} />
          <Sk className="h-11 w-28 rounded-full" delay={2} />
        </div>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-5 min-h-[112px] flex flex-col justify-between"
          >
            <Sk className="h-3.5 w-24 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-7 w-14 rounded-lg" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-1.5 w-full rounded-full" tone="soft" delay={(((i + 2) % 4) as 0 | 1 | 2 | 3)} />
          </div>
        ))}
      </div>

      <MobileFilterStackSkeleton withChips={false} />
      <DesktopToolbarSkeleton filtersCount={2} />

      <MobileCardsListSkeleton count={5} />
      <DesktopTableSkeleton rows={6} cols={5} />
    </div>
  </div>
);

/* ---------- 9. Profile Page Skeleton (Admin / Director / Teacher / Student) ---------- */

export const ProfilePageSkeleton: React.FC<{
  variant?: 'admin' | 'director' | 'teacher' | 'student';
}> = ({ variant = 'admin' }) => {
  if (variant === 'teacher') {
    return (
      <div
        role="status"
        aria-label="A carregar perfil do docente"
        className="w-full min-h-screen bg-[#FFFFFF] pb-24"
      >
        <div className="w-full max-w-[1180px] mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-16 space-y-5">
          {/* Identity Banner */}
          <div className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Sk className="w-16 h-16 sm:w-20 sm:h-20 rounded-full shrink-0" tone="strong" />
              <div className="space-y-2">
                <Sk className="h-5 w-44 sm:w-60 rounded-lg" tone="strong" />
                <Sk className="h-3.5 w-36 rounded-md" tone="soft" delay={1} />
                <Sk className="h-6 w-28 rounded-full" tone="soft" delay={2} />
              </div>
            </div>
            <Sk className="h-11 w-full sm:w-36 rounded-full" delay={1} />
          </div>

          {/* 5-item Meta Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className={`bg-[#F3F5F8] rounded-[16px] border border-[#E1E3E8] px-4 py-3.5 space-y-1.5 ${
                  i === 4 ? 'col-span-2 sm:col-span-1' : ''
                }`}
              >
                <Sk className="h-3 w-16 rounded" tone="soft" />
                <Sk className="h-5 w-20 rounded-md" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              </div>
            ))}
          </div>

          {/* 12-col content grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-6 space-y-3">
              <Sk className="h-5 w-40 rounded-lg" tone="strong" />
              {[0, 1, 2, 3].map((i) => (
                <Sk key={i} className="h-12 w-full rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
            <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-6 space-y-3">
              <Sk className="h-5 w-36 rounded-lg" tone="strong" delay={1} />
              {[0, 1, 2].map((i) => (
                <Sk key={i} className="h-14 w-full rounded-[14px]" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'student') {
    return (
      <div
        role="status"
        aria-label="A carregar perfil do aluno"
        className="w-full min-h-screen bg-[#FFFFFF]"
      >
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-5 pb-24 md:pb-20 space-y-5">
          {/* Mobile compact profile */}
          <div className="md:hidden space-y-4">
            <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3.5">
              <div className="flex items-center gap-3.5">
                <Sk className="w-16 h-16 rounded-full shrink-0" tone="strong" />
                <div className="flex-1 space-y-1.5">
                  <Sk className="h-5 w-40 rounded-lg" tone="strong" />
                  <Sk className="h-3.5 w-28 rounded-md" tone="soft" delay={1} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#E1E3E8]">
                <Sk className="h-14 rounded-[12px]" tone="soft" />
                <Sk className="h-14 rounded-[12px]" tone="soft" delay={1} />
                <Sk className="h-14 rounded-[12px]" tone="soft" delay={2} />
              </div>
            </div>
            <Sk className="h-10 w-full rounded-full" tone="soft" />
          </div>

          {/* Desktop bento header */}
          <div className="hidden md:grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-6 flex items-center gap-5">
              <Sk className="w-24 h-24 rounded-full shrink-0" tone="strong" />
              <div className="flex-1 space-y-2">
                <Sk className="h-6 w-52 rounded-lg" tone="strong" />
                <Sk className="h-4 w-40 rounded-md" tone="soft" delay={1} />
                <Sk className="h-7 w-28 rounded-full" tone="soft" delay={2} />
              </div>
            </div>
            <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-6 flex flex-col justify-center gap-3">
              <div className="grid grid-cols-3 gap-2.5">
                <Sk className="h-16 rounded-[14px]" tone="soft" />
                <Sk className="h-16 rounded-[14px]" tone="soft" delay={1} />
                <Sk className="h-16 rounded-[14px]" tone="soft" delay={2} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Sk className="h-44 rounded-[20px]" tone="soft" />
            <Sk className="h-44 rounded-[20px]" tone="soft" delay={1} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'director') {
    return (
      <div
        role="status"
        aria-label="A carregar perfil do director"
        className="w-full min-h-screen bg-[#FFFFFF]"
      >
        <PageHeaderStripSkeleton withBack widthClass="max-w-7xl" />
        {/* Underline tabs bar */}
        <div className="bg-[#FFFFFF] border-b border-[#E1E3E8]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-12 flex items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <Sk className="h-4 w-24 rounded-md" tone="strong" />
              <Sk className="h-4 w-28 rounded-md" tone="soft" delay={1} />
            </div>
            <Sk className="hidden sm:block h-7 w-44 rounded-full" tone="soft" />
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10 space-y-5">
          {/* Mobile compact stack */}
          <div className="md:hidden space-y-4">
            <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-4">
              <div className="flex items-center gap-3.5">
                <Sk className="w-16 h-16 rounded-full shrink-0" tone="strong" />
                <div className="flex-1 space-y-1.5">
                  <Sk className="h-5 w-24 rounded-full" tone="soft" />
                  <Sk className="h-5 w-44 rounded-lg" tone="strong" />
                  <Sk className="h-3.5 w-36 rounded-md" tone="soft" delay={1} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E1E3E8]">
                <Sk className="h-11 rounded-full" delay={1} />
                <Sk className="h-11 rounded-full" tone="soft" delay={2} />
              </div>
            </div>
            <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 flex items-center justify-center">
              <Sk className="w-40 h-40 rounded-full" tone="soft" delay={1} />
            </div>
            <Sk className="h-48 rounded-[16px]" tone="soft" delay={2} />
          </div>

          {/* Desktop 7/5 bento */}
          <div className="hidden md:grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] p-6 sm:p-7 border border-[#E1E3E8] flex items-center justify-between gap-6">
              <div className="flex items-center gap-5">
                <Sk className="w-24 h-24 rounded-full shrink-0" tone="strong" />
                <div className="space-y-2">
                  <Sk className="h-6 w-36 rounded-full" tone="soft" />
                  <Sk className="h-7 w-52 rounded-lg" tone="strong" />
                  <Sk className="h-4 w-44 rounded-md" tone="soft" delay={1} />
                </div>
              </div>
              <Sk className="h-10 w-28 rounded-full shrink-0" delay={1} />
            </div>
            <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] p-6 border border-[#E1E3E8] flex items-center justify-center">
              <Sk className="w-40 h-40 rounded-full" tone="soft" delay={1} />
            </div>
          </div>

          <div className="hidden md:grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] p-6 border border-[#E1E3E8] space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <Sk key={i} className="h-12 w-full rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
            <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] p-6 border border-[#E1E3E8] space-y-3">
              {[0, 1, 2].map((i) => (
                <Sk key={i} className="h-14 w-full rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* Admin Profile (no Hero strip, 7/5 bento + 12-col content) */
  return (
    <div
      role="status"
      aria-label="A carregar perfil"
      className="w-full min-h-screen bg-[#FFFFFF]"
    >
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 pb-24 md:pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-6 border border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center gap-4">
            <Sk className="w-20 h-20 rounded-full shrink-0" tone="strong" />
            <div className="flex-1 space-y-2">
              <Sk className="h-6 w-36 rounded-full" tone="soft" />
              <Sk className="h-7 w-52 rounded-lg" tone="strong" />
              <Sk className="h-4 w-48 max-w-full rounded-md" tone="soft" delay={1} />
            </div>
          </div>
          <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-6 border border-[#E1E3E8] flex flex-col justify-center gap-4">
            <Sk className="h-4 w-36 rounded-md" tone="strong" delay={1} />
            <div className="grid grid-cols-3 gap-2">
              <Sk className="h-16 rounded-[14px]" tone="soft" />
              <Sk className="h-16 rounded-[14px]" tone="soft" delay={1} />
              <Sk className="h-16 rounded-[14px]" tone="soft" delay={2} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-6 border border-[#E1E3E8] space-y-3">
            <Sk className="h-5 w-44 rounded-lg" tone="strong" />
            {[0, 1, 2, 3].map((i) => (
              <Sk key={i} className="h-12 w-full rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            ))}
          </div>
          <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-6 border border-[#E1E3E8] space-y-3">
            <Sk className="h-5 w-40 rounded-lg" tone="strong" delay={1} />
            {[0, 1, 2].map((i) => (
              <Sk key={i} className="h-14 w-full rounded-[14px]" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- 10. Official Document / Declarações Skeleton ---------- */

export const OfficialDocumentTabSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar documento oficial"
    className="w-full space-y-5"
  >
    <div className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E1E3E8]">
        <div className="space-y-1.5">
          <Sk className="h-5 w-52 sm:w-64 rounded-lg" tone="strong" />
          <Sk className="h-3.5 w-64 sm:w-80 max-w-full rounded-md" tone="soft" delay={1} />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Sk className="h-10 w-28 rounded-full" tone="soft" delay={1} />
          <Sk className="h-10 w-32 rounded-full" delay={2} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="space-y-1.5">
            <Sk className="h-3.5 w-24 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-11 w-full rounded-[12px]" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
          </div>
        ))}
      </div>
    </div>

    <div className="bg-white rounded-[20px] border border-[#E1E3E8] p-6 sm:p-10 space-y-5 max-w-[820px] mx-auto">
      <div className="flex flex-col items-center space-y-2.5">
        <Sk className="w-14 h-14 rounded-full" />
        <Sk className="h-3.5 w-44 rounded" tone="soft" />
        <Sk className="h-3.5 w-56 rounded" tone="soft" delay={1} />
        <Sk className="h-6 w-64 sm:w-80 max-w-full rounded-lg mt-2" tone="strong" delay={2} />
      </div>
      <div className="space-y-3 pt-4">
        <Sk className="h-4 w-full rounded-md" tone="soft" />
        <Sk className="h-4 w-full rounded-md" tone="soft" delay={1} />
        <Sk className="h-4 w-11/12 rounded-md" tone="soft" delay={2} />
        <Sk className="h-4 w-4/5 rounded-md" tone="soft" delay={3} />
      </div>
    </div>
  </div>
);

export const OfficialDocumentPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar serviços SIGRE"
    className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
  >
    <PageHeaderStripSkeleton widthClass="max-w-[1400px]" />
    <div className="max-w-[1400px] mx-auto w-full px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8">
      <div className="flex flex-col lg:flex-row items-start gap-5 lg:gap-7">
        {/* Mobile horizontal service chips */}
        <div className="md:hidden w-full flex items-center gap-2 overflow-hidden">
          <Sk className="h-9 w-28 rounded-full shrink-0" tone="strong" />
          <Sk className="h-9 w-28 rounded-full shrink-0" tone="soft" delay={1} />
          <Sk className="h-9 w-24 rounded-full shrink-0" tone="soft" delay={2} />
          <Sk className="h-9 w-24 rounded-full shrink-0" tone="soft" delay={3} />
        </div>

        {/* Desktop left selector sidebar (lg:w-[308px]) */}
        <aside className="hidden md:block w-full lg:w-[308px] shrink-0 bg-white rounded-[24px] border border-[#E1E3E8] p-4 space-y-2.5">
          <Sk className="h-3.5 w-28 rounded mx-2 mb-2" tone="soft" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Sk
              key={i}
              className="h-11 w-full rounded-[14px]"
              tone={i === 0 ? 'strong' : 'soft'}
              delay={((i % 4) as 0 | 1 | 2 | 3)}
            />
          ))}
        </aside>

        {/* Right document/form workspace */}
        <div className="flex-1 w-full min-w-0">
          <OfficialDocumentTabSkeleton />
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 10b. Quick Services Catalog Page Skeleton ---------- */

export const QuickServicesPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar serviços rápidos"
    className="min-h-screen bg-[#FFFFFF] text-[#1F1F1F] pb-24 md:pb-16"
  >
    {/* Compact pure white top bar */}
    <div className="bg-[#FFFFFF] border-b border-[#E1E3E8]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Sk className="w-10 h-10 rounded-full shrink-0" tone="soft" />
          <div className="space-y-1 min-w-0">
            <Sk className="h-5 w-44 sm:w-56 rounded-lg" tone="strong" />
            <Sk className="h-3 w-52 max-w-full rounded" tone="soft" delay={1} />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Sk className="h-10 w-28 rounded-full" tone="soft" delay={1} />
          <Sk className="h-10 w-28 rounded-full" delay={2} />
        </div>
      </div>
    </div>

    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
      <MobileFilterStackSkeleton withChips />
      <div className="hidden md:grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-center p-3.5 bg-white border border-[#E1E3E8] rounded-[28px]">
        <Sk className="h-11 w-full rounded-full" tone="soft" />
        <div className="flex items-center gap-2">
          <Sk className="h-10 w-24 rounded-full" tone="strong" />
          <Sk className="h-10 w-24 rounded-full" tone="soft" delay={1} />
          <Sk className="h-10 w-28 rounded-full" tone="soft" delay={2} />
        </div>
      </div>

      {/* Mobile stacked list / Desktop 2-col catalog cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="bg-white border border-[#E1E3E8] rounded-[16px] md:rounded-[24px] p-4 sm:p-5 flex items-start gap-3.5"
          >
            <Sk className="w-10 h-10 rounded-[14px] shrink-0" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <div className="flex-1 min-w-0 space-y-2">
              <Sk className="h-4 w-3/4 rounded-md" tone="strong" />
              <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={1} />
              <Sk className="h-3.5 w-2/3 rounded-md" tone="soft" delay={2} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* ---------- 11. Card Grid Pages (Rooms, Classes, Announcements, Cases) ---------- */

export const CardGridPageSkeleton: React.FC<{
  variant?: 'rooms' | 'classes' | 'announcements' | 'cases';
}> = ({ variant = 'rooms' }) => {
  if (variant === 'cases') {
    return (
      <div
        role="status"
        aria-label="A carregar casos de sucesso"
        className="min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
      >
        <CasesHeroBandSkeleton />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="bg-white rounded-[20px] border border-[#E1E3E8] p-5 space-y-3"
              >
                <Sk className="h-40 w-full rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-5 w-3/4 rounded-lg" tone="strong" />
                <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={1} />
                <Sk className="h-3.5 w-5/6 rounded-md" tone="soft" delay={2} />
              </div>
            ))}
          </div>
          <div className="rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <Sk className="h-5 w-64 max-w-full rounded-lg" tone="strong" />
            <Sk className="h-11 w-40 rounded-full shrink-0" delay={1} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'announcements') {
    return (
      <div
        role="status"
        aria-label="A carregar demandas e editais"
        className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
      >
        <PageHeaderStripSkeleton widthClass="max-w-7xl" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
          <div className="flex justify-end">
            <Sk className="h-11 w-40 rounded-full" delay={1} />
          </div>
          {/* Rule banner */}
          <div className="p-4 sm:px-5 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <Sk className="h-4 flex-1 max-w-xl rounded-md" tone="soft" />
            <div className="flex items-center gap-2 shrink-0">
              <Sk className="h-10 w-32 rounded-full" tone="soft" delay={1} />
              <Sk className="h-10 w-28 rounded-full" tone="soft" delay={2} />
            </div>
          </div>
          {/* Compact inline metrics strip */}
          <Sk className="h-12 w-full rounded-[20px]" tone="soft" />
          {/* Search & filter card */}
          <div className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row gap-3">
              <Sk className="h-12 flex-1 rounded-full" tone="soft" />
              <Sk className="h-11 w-full sm:w-44 rounded-full" tone="soft" delay={1} />
            </div>
            <div className="flex flex-wrap gap-2 pt-3 border-t border-[#E1E3E8]">
              <Sk className="h-9 w-48 rounded-full" tone="soft" />
              <Sk className="h-9 w-44 rounded-full" tone="soft" delay={1} />
            </div>
          </div>
          {/* Stacked announcement cards */}
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1">
                    <Sk className="h-5 w-3/5 rounded-lg" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                    <Sk className="h-3.5 w-2/5 rounded-md" tone="soft" />
                  </div>
                  <Sk className="h-7 w-20 rounded-full shrink-0" tone="soft" />
                </div>
                <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={1} />
                <Sk className="h-3.5 w-4/5 rounded-md" tone="soft" delay={2} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'classes') {
    return (
      <div
        role="status"
        aria-label="A carregar classes"
        className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
      >
        <PageHeaderStripSkeleton widthClass="max-w-6xl" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 md:py-12 space-y-5 md:space-y-8">
          <MobileFilterStackSkeleton withChips />
          <DesktopToolbarSkeleton filtersCount={2} />
          <KpiStripSkeleton count={5} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-white rounded-[20px] md:rounded-[24px] border border-[#E1E3E8] p-5 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <Sk className="h-5 w-40 rounded-lg" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  <Sk className="h-6 w-16 rounded-full" tone="soft" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Sk className="h-14 rounded-[12px]" tone="soft" />
                  <Sk className="h-14 rounded-[12px]" tone="soft" delay={1} />
                  <Sk className="h-14 rounded-[12px]" tone="soft" delay={2} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  /* Rooms default */
  return (
    <div
      role="status"
      aria-label="A carregar salas"
      className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
    >
      <PageHeaderStripSkeleton widthClass="max-w-6xl" />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <KpiStripSkeleton count={4} />
        <MobileFilterStackSkeleton withChips />
        <DesktopToolbarSkeleton filtersCount={2} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 md:gap-5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-white rounded-[20px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Sk className="w-10 h-10 rounded-[14px] shrink-0" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  <div className="space-y-1.5">
                    <Sk className="h-4 w-36 rounded-md" tone="strong" />
                    <Sk className="h-3 w-24 rounded-md" tone="soft" />
                  </div>
                </div>
                <Sk className="h-6 w-16 rounded-full" tone="soft" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Sk className="h-12 rounded-[12px]" tone="soft" />
                <Sk className="h-12 rounded-[12px]" tone="soft" delay={1} />
                <Sk className="h-12 rounded-[12px]" tone="soft" delay={2} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ---------- 12. Meetings Hub & Active Rooms Skeleton ---------- */

export const MeetingsRoomsListSkeleton: React.FC = () => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
    {[0, 1, 2, 3].map((i) => (
      <div
        key={i}
        className="border border-[#E1E3E8] rounded-[16px] p-4 flex items-center justify-between gap-4 bg-[#FFFFFF]"
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2.5">
            <Sk className="h-3.5 w-24 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <Sk className="h-5 w-24 rounded-full" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
          </div>
          <Sk className="h-4 w-3/4 rounded-md" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          <Sk className="h-3 w-1/2 rounded-md" tone="soft" delay={(((i + 2) % 4) as 0 | 1 | 2 | 3)} />
        </div>
        <Sk className="h-10 w-20 rounded-full shrink-0" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
      </div>
    ))}
  </div>
);

export const MeetingsHubSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar reuniões"
    className="min-h-screen bg-[#FFFFFF] pb-24 md:pb-12"
  >
    <PageHeaderStripSkeleton withSubtitle withActions widthClass="max-w-7xl" />
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Join by code banner */}
      <div className="bg-[#F3F5F8] rounded-[20px] p-4 sm:p-5 border border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <Sk className="h-4 w-48 rounded-md" tone="strong" />
          <Sk className="h-3 w-72 max-w-full rounded-md" tone="soft" delay={1} />
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          <Sk className="h-12 w-full sm:w-64 rounded-[10px]" tone="soft" delay={1} />
          <Sk className="h-12 w-full sm:w-28 rounded-full" delay={2} />
        </div>
      </div>

      {/* Active rooms card */}
      <div className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E1E3E8]">
          <div className="space-y-1.5">
            <Sk className="h-5 w-40 rounded-lg" tone="strong" />
            <Sk className="h-3.5 w-64 max-w-full rounded-md" tone="soft" delay={1} />
          </div>
          <div className="flex items-center gap-2.5">
            <Sk className="h-12 flex-1 sm:w-64 rounded-[10px]" tone="soft" delay={1} />
            <Sk className="h-12 w-12 sm:w-28 rounded-full shrink-0" tone="soft" delay={2} />
          </div>
        </div>
        <MeetingsRoomsListSkeleton />
      </div>
    </main>
  </div>
);

/* ---------- 13. Maps & Routes Skeleton ---------- */

export const MapsRoutesSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar mapa e rotas"
    className="min-h-screen bg-[#FFFFFF] pb-24 md:pb-20 pt-6 sm:pt-8"
  >
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
      <div className="space-y-2">
        <Sk className="h-6 w-36 rounded-full" tone="soft" />
        <Sk className="h-7 sm:h-8 w-64 sm:w-80 rounded-lg" tone="strong" delay={1} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 xl:col-span-4 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-6 space-y-4">
          <Sk className="h-11 w-full rounded-[12px]" tone="soft" />
          <Sk className="h-11 w-full rounded-[12px]" tone="soft" delay={1} />
          <div className="grid grid-cols-3 gap-2.5">
            <Sk className="h-16 rounded-[14px]" tone="soft" />
            <Sk className="h-16 rounded-[14px]" tone="soft" delay={1} />
            <Sk className="h-16 rounded-[14px]" tone="soft" delay={2} />
          </div>
          <Sk className="h-11 w-full rounded-full" delay={2} />
          <div className="space-y-2.5 pt-2">
            {[0, 1, 2].map((i) => (
              <Sk key={i} className="h-14 w-full rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            ))}
          </div>
        </div>
        <div className="lg:col-span-7 xl:col-span-8 bg-white rounded-[20px] border border-[#E1E3E8] p-2">
          <Sk className="w-full h-[360px] sm:h-[480px] lg:h-[580px] rounded-[16px]" tone="soft" delay={1} />
        </div>
      </div>
    </div>
  </div>
);

/* ---------- 13b. Quick Requests List Skeleton ---------- */

export const QuickRequestsListSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar pedidos rápidos"
    className="grid grid-cols-1 gap-4"
  >
    {[0, 1, 2].map((i) => (
      <div
        key={i}
        className="bg-[#FFFFFF] rounded-[24px] md:rounded-[28px] p-4 sm:p-6 border border-[#E1E3E8] space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Sk className="w-10 h-10 rounded-full shrink-0" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <div className="space-y-1.5 min-w-0">
              <Sk className="h-4 w-44 sm:w-56 rounded-md" tone="strong" />
              <Sk className="h-3 w-32 rounded-md" tone="soft" delay={1} />
            </div>
          </div>
          <Sk className="h-7 w-24 rounded-full shrink-0" tone="soft" delay={2} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Sk className="h-12 rounded-[14px]" tone="soft" />
          <Sk className="h-12 rounded-[14px]" tone="soft" delay={1} />
          <Sk className="h-12 rounded-[14px]" tone="soft" delay={2} />
        </div>
      </div>
    ))}
  </div>
);

/* ---------- 14. Editorial / Legal / FAQ / ThankYou / NotFound / Pending ---------- */

export const EditorialPageSkeleton: React.FC<{
  variant?: 'faq' | 'legal' | 'thank-you' | 'not-found' | 'pending';
}> = ({ variant = 'legal' }) => {
  if (variant === 'pending') {
    return (
      <div
        role="status"
        aria-label="A carregar estado de aprovação"
        className="min-h-screen w-full bg-[#FFFFFF] flex flex-col items-center px-4 sm:px-8 py-8 sm:py-12 space-y-6"
      >
        <div className="w-full max-w-2xl flex flex-col items-center space-y-4">
          <Sk className="w-16 h-16 rounded-full" tone="strong" />
          <Sk className="h-7 w-64 sm:w-80 rounded-lg" tone="strong" delay={1} />
          <Sk className="h-4 w-full max-w-md rounded-md" tone="soft" delay={2} />
          {/* Progress stepper */}
          <div className="w-full max-w-md flex items-center justify-between py-4">
            <Sk className="w-10 h-10 rounded-full" />
            <Sk className="h-1 flex-1 mx-2 rounded-full" tone="soft" />
            <Sk className="w-10 h-10 rounded-full" tone="soft" delay={1} />
            <Sk className="h-1 flex-1 mx-2 rounded-full" tone="soft" />
            <Sk className="w-10 h-10 rounded-full" tone="soft" delay={2} />
          </div>
          {/* Profile summary card */}
          <div className="w-full rounded-[24px] border border-[#E1E3E8] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3.5">
              <Sk className="w-12 h-12 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Sk className="h-4 w-44 rounded-md" tone="strong" />
                <Sk className="h-3.5 w-52 max-w-full rounded-md" tone="soft" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#E8E8ED]">
              {[0, 1, 2, 3].map((i) => (
                <Sk key={i} className="h-12 rounded-[12px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'thank-you') {
    return (
      <div
        role="status"
        aria-label="A carregar confirmação"
        className="min-h-screen bg-[#FFFFFF] px-4 sm:px-6 lg:px-8 py-10 sm:py-16 pb-24"
      >
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="rounded-[24px] border border-[#E1E3E8] p-6 sm:p-8 space-y-5">
            <Sk className="h-8 w-64 sm:w-80 rounded-xl" tone="strong" />
            <Sk className="h-4 w-full max-w-2xl rounded-md" tone="soft" delay={1} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-5 border-y border-[#E8E8ED]">
              <Sk className="h-14 rounded-[14px]" tone="soft" />
              <Sk className="h-14 rounded-[14px]" tone="soft" delay={1} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Sk className="h-24 rounded-[16px]" tone="soft" />
              <Sk className="h-24 rounded-[16px]" tone="soft" delay={1} />
              <Sk className="h-24 rounded-[16px]" tone="soft" delay={2} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'not-found') {
    return (
      <div
        role="status"
        aria-label="A carregar página"
        className="min-h-screen bg-[#FFFFFF] px-4 sm:px-6 lg:px-8 py-12 sm:py-16 pb-24"
      >
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="space-y-3">
            <Sk className="h-10 w-72 max-w-full rounded-xl" tone="strong" />
            <Sk className="h-4 w-full max-w-xl rounded-md" tone="soft" delay={1} />
            <Sk className="h-11 w-44 rounded-full mt-2" delay={2} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="rounded-[20px] border border-[#E1E3E8] p-5 space-y-2.5">
                <Sk className="w-9 h-9 rounded-[12px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-4 w-3/4 rounded-md" tone="strong" />
                <Sk className="h-3.5 w-full rounded-md" tone="soft" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'faq') {
    return (
      <div
        role="status"
        aria-label="A carregar perguntas frequentes"
        className="min-h-screen bg-[#FFFFFF] pb-24 pt-8 sm:pt-12"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="max-w-3xl space-y-3">
            <Sk className="h-8 sm:h-9 w-72 sm:w-96 max-w-full rounded-xl" tone="strong" />
            <Sk className="h-4 w-full max-w-2xl rounded-md" tone="soft" delay={1} />
            <Sk className="h-12 w-full max-w-xl rounded-full mt-3" tone="soft" delay={2} />
          </div>
          <div className="space-y-3 max-w-4xl">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="rounded-[20px] border border-[#E1E3E8] p-5 flex items-center justify-between gap-4"
              >
                <Sk className="h-4 w-3/4 rounded-md" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="w-8 h-8 rounded-full shrink-0" tone="soft" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  /* Legal / About / Privacy / Security / Terms (#F3F5F8 canvas) */
  return (
    <div
      role="status"
      aria-label="A carregar conteúdo institucional"
      className="w-full min-h-screen bg-[#F3F5F8] py-8 sm:py-12 px-4 sm:px-6 lg:px-8 pb-24"
    >
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="bg-white rounded-[24px] p-6 sm:p-10 border border-[#E8E8ED] space-y-4">
          <Sk className="h-8 sm:h-10 w-72 sm:w-96 max-w-full rounded-xl" tone="strong" />
          <Sk className="h-4 w-full max-w-3xl rounded-md" tone="soft" delay={1} />
          <Sk className="h-4 w-4/5 max-w-2xl rounded-md" tone="soft" delay={2} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-3">
              <Sk className="w-11 h-11 rounded-[14px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              <Sk className="h-5 w-36 rounded-lg" tone="strong" />
              <Sk className="h-3.5 w-full rounded-md" tone="soft" delay={1} />
              <Sk className="h-3.5 w-5/6 rounded-md" tone="soft" delay={2} />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-[24px] p-6 sm:p-10 border border-[#E8E8ED] space-y-5">
          <Sk className="h-7 w-64 max-w-full rounded-lg" tone="strong" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[0, 1, 2, 3].map((i) => (
              <Sk key={i} className="h-28 rounded-[18px]" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- 15. Inline Below-the-Fold Home Section Skeletons ---------- */

export const TeamSectionSkeleton: React.FC = () => (
  <section
    aria-label="A carregar professores registados"
    className="w-full bg-[#FFFFFF] py-6 md:py-10 pb-24 md:pb-14"
  >
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 mb-4 md:mb-6 flex items-center justify-between gap-3">
      <Sk className="h-6 w-52 sm:w-64 rounded-lg" tone="strong" />
      <Sk className="h-7 w-24 rounded-full shrink-0" tone="soft" delay={1} />
    </div>

    {/* Mobile (< 768px): horizontal peek carousel */}
    <div className="md:hidden flex overflow-hidden gap-3 px-4 pb-2">
      {[0, 1].map((i) => (
        <div
          key={i}
          className="shrink-0 w-[68vw] max-w-[236px] rounded-[16px] bg-[#F3F5F8] border border-[#E1E3E8] p-3.5 flex items-center gap-3"
        >
          <Sk className="w-12 h-12 rounded-full shrink-0" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
          <div className="flex-1 min-w-0 space-y-1.5">
            <Sk className="h-4 w-4/5 rounded-md" tone="strong" />
            <Sk className="h-3 w-3/5 rounded-md" tone="soft" delay={1} />
            <Sk className="h-3 w-full rounded-md" tone="soft" delay={2} />
          </div>
        </div>
      ))}
    </div>

    {/* Desktop (>= 768px): marquee strip */}
    <div className="hidden md:block mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="grid grid-cols-3 lg:grid-cols-4 gap-4 py-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] p-4 flex items-center gap-3.5"
          >
            <Sk className="w-12 h-12 rounded-full shrink-0" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
            <div className="flex-1 min-w-0 space-y-1.5">
              <Sk className="h-4 w-4/5 rounded-md" tone="strong" />
              <Sk className="h-3 w-3/5 rounded-md" tone="soft" delay={1} />
            </div>
          </div>
        ))}
      </div>
    </div>
  </section>
);

/**
 * Mirrors authenticated Home dashboard:
 * Compact pure-white Hero greeting (no border-b, no coral band) +
 * StatCards (7/5 bento: 2x2 KPIs + Acesso Rápido 2-col panel) + SchoolTeamSection.
 */
export const HomeDashboardSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar painel principal"
    className="w-full min-h-screen bg-[#FFFFFF]"
  >
    {/* Compact Dashboard Greeting Header */}
    <div className="w-full bg-[#FFFFFF] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-3 sm:pb-4">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2 min-w-0">
          <Sk className="h-7 sm:h-8 w-56 sm:w-80 rounded-lg" tone="strong" />
          <Sk className="h-7 w-48 sm:w-64 rounded-full" tone="soft" delay={1} />
        </div>
      </div>
    </div>

    {/* StatCards 7/5 Bento */}
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 sm:pt-3 pb-6 sm:pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 grid grid-cols-2 gap-3 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-[#FFFFFF] rounded-[20px] md:rounded-[24px] border border-[#E1E3E8] p-4 sm:p-5 flex flex-col justify-between min-h-[116px] sm:min-h-[132px]"
            >
              <div className="flex items-center justify-between gap-2">
                <Sk className="h-3.5 w-20 sm:w-24 rounded-md" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="w-8 h-8 sm:w-9 sm:h-9 rounded-full shrink-0" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              </div>
              <div className="space-y-1.5 mt-3">
                <Sk className="h-7 sm:h-8 w-16 sm:w-20 rounded-lg" tone="strong" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="h-3 w-24 max-w-full rounded-md" tone="soft" />
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-5 bg-[#FFFFFF] rounded-none md:rounded-[24px] md:border md:border-[#E1E3E8] p-0 md:p-6 flex flex-col justify-between gap-3 md:gap-4">
          <Sk className="h-5 w-32 rounded-lg" tone="strong" delay={1} />
          <div className="grid grid-cols-2 gap-2.5 flex-1">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="min-h-[56px] md:min-h-[72px] rounded-[16px] bg-[#F3F5F8] border border-[#E1E3E8] px-3.5 py-3 md:p-4 flex items-center justify-between gap-2"
              >
                <Sk className="h-3.5 w-16 sm:w-20 rounded" tone="strong" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                <Sk className="w-9 h-9 md:w-10 md:h-10 rounded-full shrink-0" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>

    <TeamSectionSkeleton />
  </div>
);

/**
 * Mirrors PublicLandingPage.tsx:
 * Centered #F3F5F8 hero with headline, subtitle, 2 pill CTAs, divider + 2 municipal emblems.
 */
export const PublicLandingSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="A carregar página inicial"
    className="w-full min-h-[calc(100dvh-56px)] sm:min-h-[calc(100dvh-72px)] flex flex-col items-center justify-center bg-[#F3F5F8] px-4 sm:px-6 pt-12 sm:pt-20 pb-24 sm:pb-20"
  >
    <div className="max-w-4xl w-full mx-auto flex flex-col items-center text-center gap-8">
      <div className="space-y-4 w-full flex flex-col items-center">
        <Sk className="h-10 sm:h-14 w-4/5 max-w-2xl rounded-2xl" tone="strong" />
        <Sk className="h-10 sm:h-14 w-3/5 max-w-xl rounded-2xl" tone="strong" delay={1} />
        <Sk className="h-4 sm:h-5 w-full max-w-2xl rounded-md mt-2" tone="soft" delay={2} />
        <Sk className="h-4 sm:h-5 w-4/5 max-w-lg rounded-md" tone="soft" delay={3} />
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 sm:gap-4 w-full sm:w-auto">
        <Sk className="h-13 sm:h-14 w-full sm:w-48 rounded-full" tone="strong" delay={1} />
        <Sk className="h-13 sm:h-14 w-full sm:w-48 rounded-full" tone="soft" delay={2} />
      </div>

      <div className="pt-8 border-t border-[#232529]/[0.06] flex flex-wrap items-center justify-center gap-10 sm:gap-14 w-full max-w-xl">
        <Sk className="w-16 h-16 sm:w-20 sm:h-20 rounded-full" tone="soft" delay={1} />
        <Sk className="w-16 h-16 sm:w-20 sm:h-20 rounded-full" tone="soft" delay={2} />
      </div>
    </div>
  </div>
);

/* ---------- 16. Modal Suspense Fallback Skeleton ---------- */

const MODAL_SIZE_MAP: Record<string, string> = {
  sm: 'md:max-w-md',
  md: 'md:max-w-2xl',
  lg: 'md:max-w-3xl',
  xl: 'md:max-w-4xl',
  '2xl': 'md:max-w-5xl',
};

/**
 * Mirrors ModalShell responsively:
 * - Mobile (< 768px): bottom sheet with drag handle (or full-screen 100dvh when mobileFullScreen).
 * - Desktop (>= 768px): centered rounded-[28px] dialog.
 */
export const ModalLoadingSkeleton: React.FC<{
  label?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  mobileFullScreen?: boolean;
}> = ({
  label = 'A carregar janela...',
  size = 'md',
  mobileFullScreen = false,
}) => {
  const { isNativeAppShell } = useAppEnvironment();
  const effectiveMobileFullScreen = isNativeAppShell ? mobileFullScreen : false;

  if (!isNativeAppShell) {
    return (
      <div
        role="status"
        aria-label={label}
        className="fixed inset-0 z-[100] flex items-center justify-center bg-[#232529]/50 backdrop-blur-[2px] p-4 sm:p-5 overflow-hidden"
      >
        <div
          className={`relative w-full sm:w-[94vw] ${MODAL_SIZE_MAP[size] || MODAL_SIZE_MAP.md} max-h-[90dvh] rounded-[24px] md:rounded-[28px] shadow-[var(--shadow-soft-modal,0_24px_64px_rgba(35,37,41,0.20))] ring-1 ring-[#232529]/[0.08] bg-[#FFFFFF] flex flex-col overflow-hidden`}
        >
          <div className="px-5 py-4 sm:px-7 sm:py-5 border-b border-[#E8E8ED] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <Sk className="w-10 h-10 sm:w-11 sm:h-11 rounded-full shrink-0" />
              <div className="space-y-1.5 min-w-0">
                <Sk className="h-4 w-40 sm:w-52 rounded-md" tone="strong" />
                <Sk className="h-3 w-28 sm:w-40 rounded-md" tone="soft" delay={1} />
              </div>
            </div>
            <Sk className="w-9 h-9 rounded-full shrink-0" tone="soft" />
          </div>
          <div className="p-5 sm:p-7 space-y-4 overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-1.5">
                  <Sk className="h-3 w-24 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
                  <Sk className="h-10 w-full rounded-[14px]" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={label}
      className={`fixed inset-0 z-[100] flex ${
        effectiveMobileFullScreen
          ? 'items-stretch md:items-center bg-[#FFFFFF] md:bg-[#232529]/50'
          : 'items-end md:items-center bg-black/45 md:bg-[#232529]/50'
      } justify-center md:p-5 overflow-hidden`}
    >
      <div
        className={`relative w-full md:w-[94vw] ${MODAL_SIZE_MAP[size] || MODAL_SIZE_MAP.md} ${
          effectiveMobileFullScreen
            ? 'max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:rounded-none md:max-h-[90dvh] md:rounded-[28px] md:shadow-[0_24px_64px_rgba(35,37,41,0.20)] md:ring-1 md:ring-[#232529]/[0.08]'
            : 'max-md:max-h-[92dvh] md:max-h-[90dvh] rounded-t-[28px] md:rounded-[28px] shadow-[0_-8px_32px_rgba(31,31,31,0.16)] md:shadow-[0_24px_64px_rgba(35,37,41,0.20)] ring-1 ring-[#E1E3E8] md:ring-[#232529]/[0.08]'
        } bg-[#FFFFFF] flex flex-col overflow-hidden`}
      >
        {/* Mobile drag handle */}
        {!effectiveMobileFullScreen && (
          <div className="md:hidden flex justify-center pt-3 pb-1 shrink-0">
            <span aria-hidden="true" className="w-8 h-1 rounded-full bg-[#C4C7C5]" />
          </div>
        )}

        {/* Modal Header */}
        <div
          className={`${
            effectiveMobileFullScreen
              ? 'px-4 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-3 md:px-7 md:py-5 md:pt-5'
              : 'px-5 pt-2 pb-3.5 md:px-7 md:py-5'
          } border-b border-[#E1E3E8] md:border-[#E8E8ED] flex items-center justify-between gap-3 shrink-0`}
        >
        <div className="flex items-center gap-3 min-w-0">
          <Sk className="w-10 h-10 md:w-11 md:h-11 rounded-full shrink-0" />
          <div className="space-y-1.5 min-w-0">
            <Sk className="h-4 w-40 sm:w-52 rounded-md" tone="strong" />
            <Sk className="h-3 w-28 sm:w-40 rounded-md" tone="soft" delay={1} />
          </div>
        </div>
        <Sk className="w-9 h-9 rounded-full shrink-0" tone="soft" />
      </div>

      {/* Modal Body */}
      <div className="p-5 sm:p-7 space-y-4 overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-1.5">
              <Sk className="h-3 w-24 rounded" tone="soft" delay={((i % 4) as 0 | 1 | 2 | 3)} />
              <Sk className="h-11 w-full rounded-[12px]" tone="soft" delay={(((i + 1) % 4) as 0 | 1 | 2 | 3)} />
            </div>
          ))}
        </div>
        <Sk className="h-24 w-full rounded-[16px]" tone="soft" delay={2} />
      </div>

      {/* Modal Footer */}
      <div className="px-5 py-4 md:px-7 border-t border-[#E1E3E8] md:border-[#E8E8ED] flex items-center justify-end gap-2.5 max-md:pb-[calc(1rem+env(safe-area-inset-bottom,0px))] shrink-0">
        <Sk className="h-10 w-24 rounded-full" tone="soft" />
        <Sk className="h-10 w-32 rounded-full" delay={1} />
      </div>
    </div>
  </div>
  );
};

/* ---------- Smart Route-Aware Skeleton Dispatcher ---------- */

interface PageRouteSkeletonProps {
  view: string;
  page: string;
  isSessionStarted: boolean;
  isNativeAppShell?: boolean;
}

export const PageRouteSkeleton: React.FC<PageRouteSkeletonProps> = React.memo(
  ({ view, page, isSessionStarted, isNativeAppShell = false }) => {
    if (page === 'login' || page === 'register') {
      return <AuthPageSkeleton mode={page === 'register' ? 'register' : 'login'} />;
    }

    switch (view) {
      case 'admin-aplicativos':
      case 'aplicativos':
        return (
          <div className="min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6 sm:space-y-7 animate-pulse">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-14 h-14 rounded-[14px] bg-[#FDECEB] shrink-0" />
                  <div className="space-y-2">
                    <div className="h-7 w-64 rounded-lg bg-[#E8EAED]" />
                    <div className="h-4 w-72 sm:w-96 rounded bg-[#F1F3F4]" />
                  </div>
                </div>
                <div className="h-11 w-48 rounded-full bg-[#F3F5F8] border border-[#E1E3E8]" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {[0, 1].map((card) => (
                  <div
                    key={card}
                    className="rounded-[24px] border border-[#E1E3E8] bg-[#FFFFFF] p-5 sm:p-6 space-y-5"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-16 h-16 rounded-[18px] bg-[#FDECEB] shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-5 w-28 rounded-full bg-[#F3F5F8]" />
                        <div className="h-6 w-48 rounded bg-[#E8EAED]" />
                        <div className="h-3.5 w-60 max-w-full rounded bg-[#F1F3F4]" />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 divide-x divide-[#E1E3E8] py-3 border-y border-[#E1E3E8]">
                      {[0, 1, 2].map((cell) => (
                        <div key={cell} className="px-2 flex flex-col items-center gap-1.5">
                          <div className="h-4 w-16 rounded bg-[#E8EAED]" />
                          <div className="h-3 w-12 rounded bg-[#F1F3F4]" />
                        </div>
                      ))}
                    </div>

                    <div className="h-14 rounded-[14px] bg-[#F3F5F8]" />

                    <div className="space-y-2.5">
                      <div className="h-[46px] w-full rounded-full bg-[#E8EAED]" />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="h-[46px] rounded-full bg-[#F3F5F8]" />
                        <div className="h-[46px] rounded-full bg-[#F3F5F8]" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="h-20 rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8]" />

              <div className="space-y-[3px]">
                <div className="h-3 w-44 rounded bg-[#E8EAED] mb-2" />
                <div className="h-16 rounded-t-[16px] rounded-b-[4px] bg-[#F3F5F8]" />
                <div className="h-16 rounded-[4px] bg-[#F3F5F8]" />
                <div className="h-16 rounded-t-[4px] rounded-b-[16px] bg-[#F3F5F8]" />
              </div>
            </div>
          </div>
        );

      case 'admin-alunos':
        return <StudentsPageSkeleton variant="admin" />;

      case 'diretor-alunos':
        return <StudentsPageSkeleton variant="director" />;

      case 'admin-escolas':
        return <SchoolsPageSkeleton />;

      case 'admin-directores':
        return <DirectoryTableSkeleton variant="admin-directors" />;

      case 'admin-professores':
        return <DirectoryTableSkeleton variant="admin-teachers" />;

      case 'diretor-professores':
        return <DirectoryTableSkeleton variant="director-teachers" />;

      case 'professor-turma':
      case 'minha-turma':
      case 'turma':
        return <DirectoryTableSkeleton variant="teacher-class" />;

      case 'admin-estatisticas':
        return <StatisticsPageSkeleton variant="admin" />;

      case 'diretor-estatisticas':
        return <StatisticsPageSkeleton variant="director" />;

      case 'professor-estatisticas':
      case 'estatisticas':
        return <StatisticsPageSkeleton variant="teacher" />;

      case 'diretor-pautas':
        return <PautasPageSkeleton />;

      case 'admin-aprovacoes':
      case 'admin-inscricoes':
        return <ApprovalsPageSkeleton variant="admin" />;

      case 'diretor-aprovacoes':
      case 'diretor-inscricoes':
        return <ApprovalsPageSkeleton variant="director" />;

      case 'diretor-presenca':
        return <AttendancePageSkeleton variant="director" />;

      case 'professor-presenca':
        return <AttendancePageSkeleton variant="teacher" />;

      case 'admin-perfil':
        return <ProfilePageSkeleton variant="admin" />;

      case 'diretor-perfil':
        return <ProfilePageSkeleton variant="director" />;

      case 'professor-perfil':
      case 'perfil-professor':
        return <ProfilePageSkeleton variant="teacher" />;

      case 'aluno-perfil':
        return <ProfilePageSkeleton variant="student" />;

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
        return <OfficialDocumentPageSkeleton />;

      case 'servicos-rapidos':
      case 'servicos-sem-login':
      case 'servicos-cidadao':
      case 'balcao-rapido':
      case 'pedidos-rapidos':
      case 'admin-servicos-rapidos':
      case 'diretor-servicos-rapidos':
        return <QuickServicesPageSkeleton />;

      case 'diretor-salas':
        return <CardGridPageSkeleton variant="rooms" />;

      case 'diretor-classes':
      case 'diretor-turmas':
        return <CardGridPageSkeleton variant="classes" />;

      case 'admin-anuncios':
        return <CardGridPageSkeleton variant="announcements" />;

      case 'cases':
      case 'casos':
      case 'casos-de-sucesso':
      case 'sucesso':
        return <CardGridPageSkeleton variant="cases" />;

      case 'reunioes':
      case 'reunioes-salas':
        return <MeetingsHubSkeleton />;

      case 'mapas':
      case 'rotas':
      case 'mapa':
        return <MapsRoutesSkeleton />;

      case 'faq':
      case 'perguntas':
        return <EditorialPageSkeleton variant="faq" />;

      case 'sobre':
      case 'termos':
      case 'privacidade':
      case 'seguranca':
        return <EditorialPageSkeleton variant="legal" />;

      case 'obrigado':
      case 'thank-you':
      case 'agradecimento':
      case 'confirmacao':
        return <EditorialPageSkeleton variant="thank-you" />;

      case '404':
      case 'not-found':
      case 'erro-404':
        return <EditorialPageSkeleton variant="not-found" />;

      case 'pendente':
      case 'pending-approval':
        return <EditorialPageSkeleton variant="pending" />;

      case 'home':
      default:
        return isSessionStarted
          ? <HomeDashboardSkeleton />
          : isNativeAppShell
          ? <AuthPageSkeleton mode="login" />
          : <PublicLandingSkeleton />;
    }
  }
);

PageRouteSkeleton.displayName = 'PageRouteSkeleton';
