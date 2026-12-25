import React, { useMemo, useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import { motion } from 'motion/react';
import { ChartHeader } from './ChartHeader';
import { SigreIcon } from '../ui/SigreIcon';

interface DocumentStatusChartProps {
  totalWithDocs: number;
  totalWithoutDocs: number;
  femaleWithDocs?: number;
  maleWithDocs?: number;
  femaleWithoutDocs?: number;
  maleWithoutDocs?: number;
  title?: string;
  badgeText?: string;
  subtitle?: string;
  isFocusWithoutDocs?: boolean;
  onSelectDocStatus?: (status: 'com_docs' | 'sem_docs') => void;
}

const DOC_COLORS = {
  regularized: '#232529',
  pending: '#f75142',
};

export const DocumentStatusChart: React.FC<DocumentStatusChartProps> = ({
  totalWithDocs,
  totalWithoutDocs,
  title = 'Regularização Documental',
  badgeText = 'Documentos',
  subtitle = 'Conformidade com certidão de nascimento, cédula ou BI',
  isFocusWithoutDocs = false,
  onSelectDocStatus,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [autoIndex, setAutoIndex] = useState<number | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<'com_docs' | 'sem_docs' | null>(null);
  const [displayUnit, setDisplayUnit] = useState<'percent' | 'count'>('percent');

  const grandTotal = totalWithDocs + totalWithoutDocs;
  const docRate = grandTotal > 0 ? Math.round((totalWithDocs / grandTotal) * 100) : 0;
  const pendingRate = grandTotal > 0 ? 100 - docRate : 0;

  const pieData = useMemo(
    () => [
      {
        id: 'com_docs' as const,
        name: 'Com Documentos',
        shortName: 'Regularizados',
        value: totalWithDocs,
        percent: docRate,
        color: DOC_COLORS.regularized,
      },
      {
        id: 'sem_docs' as const,
        name: 'Sem Documentos',
        shortName: 'Pendentes',
        value: totalWithoutDocs,
        percent: pendingRate,
        color: DOC_COLORS.pending,
      },
    ],
    [totalWithDocs, totalWithoutDocs, docRate, pendingRate]
  );

  const focusedData = isFocusWithoutDocs ? [pieData[1], pieData[0]] : pieData;

  useEffect(() => {
    if (hoveredIndex !== null || selectedStatus !== null || grandTotal <= 0) {
      if (hoveredIndex !== null || selectedStatus !== null) setAutoIndex(null);
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setAutoIndex((prev) => (prev === null ? 0 : (prev + 1) % 2));
    }, 3800);
    return () => window.clearInterval(timer);
  }, [hoveredIndex, selectedStatus, grandTotal]);

  const activeIdx =
    hoveredIndex !== null
      ? hoveredIndex
      : selectedStatus
        ? focusedData.findIndex((d) => d.id === selectedStatus)
        : autoIndex;
  const activeItem = activeIdx !== null && activeIdx >= 0 ? focusedData[activeIdx] : null;

  const displayRate = isFocusWithoutDocs ? pendingRate : docRate;
  const displayLabel = isFocusWithoutDocs ? 'Pendências' : 'Regularizados';

  const handleStatusClick = (status: 'com_docs' | 'sem_docs') => {
    setSelectedStatus(selectedStatus === status ? null : status);
    onSelectDocStatus?.(status);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between relative"
    >
      <ChartHeader
        title={title}
        badgeText={badgeText}
        subtitle={subtitle}
        icon={
          <SigreIcon
            name={isFocusWithoutDocs ? 'warning' : 'verified'}
            size={16}
            className={isFocusWithoutDocs ? 'text-[#f75142]' : 'text-[#232529]'}
          />
        }
        highlightMetric={{
          value: `${displayRate}%`,
          status: isFocusWithoutDocs ? `${totalWithoutDocs} pendentes` : 'Conforme',
          trend: isFocusWithoutDocs ? 'down' : 'good',
        }}
        segmentedControl={{
          options: ['% Taxa', 'N.º Alunos'],
          selected: displayUnit === 'percent' ? '% Taxa' : 'N.º Alunos',
          onChange: (val) => setDisplayUnit(val === '% Taxa' ? 'percent' : 'count'),
        }}
      />

      {/* Donut with animated dashed track & breathing halo */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 240 240">
          <circle
            cx="120"
            cy="120"
            r="102"
            fill="none"
            stroke="#E8E8ED"
            strokeWidth="1.25"
            strokeDasharray="4 5"
            className="sigre-dash-alive"
          />
          <circle
            cx="120"
            cy="120"
            r="60"
            fill="none"
            stroke="#F2F2F7"
            strokeWidth="2"
            className="sigre-center-halo"
            style={{ transformOrigin: '120px 120px' }}
          />
        </svg>

        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const item = payload[0].payload;
                  return (
                    <div className="bg-[#232529] text-white px-3.5 py-2 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs pointer-events-none">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="font-semibold text-white">{item.name}</span>
                      </div>
                      <div className="text-sm font-semibold text-white tabular-nums">
                        {item.value.toLocaleString('pt-AO')}{' '}
                        <span className="text-[#E8E8ED] text-xs font-normal">alunos</span>
                      </div>
                      <p className="text-[11px] text-[#E8E8ED] mt-0.5 tabular-nums m-0">
                        Proporção: <strong className="text-white">{item.percent}%</strong>
                      </p>
                    </div>
                  );
                }
                return null;
              }}
            />
            <Pie
              data={focusedData}
              cx="50%"
              cy="50%"
              innerRadius={68}
              outerRadius={94}
              paddingAngle={4}
              cornerRadius={10}
              dataKey="value"
              isAnimationActive={true}
              animationDuration={900}
              animationEasing="ease-out"
              onClick={(entry) => handleStatusClick((entry as unknown as { id: 'com_docs' | 'sem_docs' }).id)}
              onMouseEnter={(_, index) => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {focusedData.map((entry, index) => {
                const isSelected = selectedStatus === entry.id;
                const isHighlighted = activeIdx === index;
                return (
                  <Cell
                    key={`doc-cell-${index}`}
                    fill={entry.color}
                    stroke="#FFFFFF"
                    strokeWidth={isSelected ? 3 : 1.5}
                    className="transition-all duration-300 cursor-pointer"
                    style={{
                      opacity: selectedStatus && !isSelected ? 0.4 : 1,
                      transform: isHighlighted ? 'scale(1.04)' : 'scale(1)',
                      transformOrigin: 'center center',
                    }}
                  />
                );
              })}
            </Pie>
          </PieChart>
        </ResponsiveContainer>

        {/* Center Readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[11px] font-medium text-[#6E6E73]">
            {activeItem ? activeItem.shortName : displayLabel}
          </span>
          <span className="text-[28px] font-semibold text-[#232529] tracking-[-0.03em] tabular-nums leading-tight mt-0.5 transition-all duration-300">
            {activeItem
              ? displayUnit === 'percent'
                ? `${activeItem.percent}%`
                : activeItem.value.toLocaleString('pt-AO')
              : displayUnit === 'percent'
                ? `${displayRate}%`
                : grandTotal.toLocaleString('pt-AO')}
          </span>
          <span className="text-[11px] font-medium text-[#6E6E73] flex items-center gap-1.5 mt-0.5 tabular-nums">
            <span className="w-1.5 h-1.5 rounded-full bg-[#f75142] sigre-line-alive" />
            {selectedStatus
              ? 'Clique p/ limpar'
              : isFocusWithoutDocs
                ? `${totalWithoutDocs.toLocaleString('pt-AO')} pendências`
                : `${totalWithDocs.toLocaleString('pt-AO')} validados`}
          </span>
        </div>
      </div>

      {/* Structured Legend */}
      <div className="pt-3 border-t border-[#E8E8ED] grid grid-cols-2 gap-3">
        {[
          {
            id: 'com_docs' as const,
            label: 'Com docs',
            count: totalWithDocs,
            rate: docRate,
            sub: 'regulares',
            color: DOC_COLORS.regularized,
            idx: isFocusWithoutDocs ? 1 : 0,
          },
          {
            id: 'sem_docs' as const,
            label: 'Sem docs',
            count: totalWithoutDocs,
            rate: pendingRate,
            sub: 'pendentes',
            color: DOC_COLORS.pending,
            idx: isFocusWithoutDocs ? 0 : 1,
          },
        ].map((item) => {
          const isSelected = selectedStatus === item.id;
          const isHighlighted = activeIdx === item.idx;
          return (
            <button
              key={item.id}
              type="button"
              className={`p-3 rounded-[18px] text-left border-0 transition-all duration-200 cursor-pointer ${
                isSelected
                  ? 'bg-[#F2F2F7] ring-1 ring-[#232529]/15'
                  : isHighlighted
                    ? 'bg-[#F2F2F7]'
                    : 'bg-[#FBFBFD] hover:bg-[#F2F2F7]'
              }`}
              onClick={() => handleStatusClick(item.id)}
              onMouseEnter={() => setHoveredIndex(item.idx)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-xs font-semibold text-[#232529] truncate">{item.label}</span>
                </span>
                <span className="text-xs font-semibold text-[#232529] tabular-nums">
                  {displayUnit === 'percent' ? `${item.rate}%` : item.count.toLocaleString('pt-AO')}
                </span>
              </div>
              <div className="text-[11px] text-[#6E6E73] mb-2 tabular-nums">
                {item.count.toLocaleString('pt-AO')} {item.sub}
              </div>
              <div className="w-full bg-[#E8E8ED] h-1.5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${item.rate}%` }}
                  transition={{ duration: 0.85, delay: 0.15 + item.idx * 0.1, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full rounded-full sigre-progress-sheen"
                  style={{ backgroundColor: item.color }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
};

