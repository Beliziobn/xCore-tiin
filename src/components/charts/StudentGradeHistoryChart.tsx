import React, { useMemo, useState } from 'react';
import { ChartHeader } from './ChartHeader';
import { StudentGrade } from '../../data/teacherData';
import { EducationalRegime } from '../pages/StudentProfilePage';
import { SigreIcon } from '../ui/SigreIcon';

export interface StudentGradeHistoryChartProps {
  grades: StudentGrade[];
  studentName?: string;
  studentId?: string;
  regime: EducationalRegime;
  selectedSubject?: string;
  onSelectSubject?: (subject: string) => void;
}

export interface TrimesterDataPoint {
  subject: string;
  shortSubject: string;
  trim1: number | null;
  trim2: number;
  trim3: number | null;
  delta12: number | null;
  status: 'Aprovado' | 'Recuperação';
  p1: number;
  p2: number;
  trabalho: number;
}

const SUBJECT_ABBREVIATIONS: Record<string, string> = {
  'Comunicação Linguística': 'Com. Ling.',
  'Representação Matemática': 'Rep. Mat.',
  'Meio Físico e Social': 'M. Fís/Soc.',
  'Expressão Manual e Plástica': 'Exp. Plást.',
  'Expressão Musical': 'Exp. Mus.',
  'Expressão Motora': 'Exp. Mot.',
  'Língua Portuguesa': 'Português',
  'Matemática': 'Matemática',
  'Estudo do Meio': 'Est. Meio',
  'Educação Manual e Plástica': 'E.M.P.',
  'Educação Musical': 'Ed. Musical',
  'Educação Física': 'Ed. Física',
  'Ciências da Natureza': 'C. Natureza',
  'História': 'História',
  'Geografia': 'Geografia',
  'Educação Moral e Cívica': 'E.M.C.',
  'Educação Visual e Plástica (EVP)': 'E.V.P.',
  'Língua Estrangeira (Inglês)': 'Inglês',
  'Biologia': 'Biologia',
  'Física': 'Física',
  'Química': 'Química',
  'Educação Laboral': 'Ed. Laboral',
  'Informática': 'Informática',
  'Filosofia': 'Filosofia',
  'Ciências Integradas': 'C. Integ.',
  'Cidadania e Desenvolvimento': 'Cid. Des.',
  'Educação Física e Artística': 'Ed. Fís/Art.',
  'Língua Francesa': 'Francês',
  'Língua de Angola': 'L. Angola',
};

const SVG_W = 620;
const SVG_H = 224;
const PAD_L = 36;
const PAD_R = 16;
const PAD_T = 24;
const PAD_B = 32;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function roundedTopRectPath(x: number, y: number, w: number, h: number, rTop: number): string {
  if (h <= 0 || w <= 0) return '';
  const r = Math.min(rTop, w / 2, h);
  return [
    `M ${x} ${y + h}`,
    `L ${x} ${y + r}`,
    `Q ${x} ${y} ${x + r} ${y}`,
    `L ${x + w - r} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + r}`,
    `L ${x + w} ${y + h}`,
    'Z',
  ].join(' ');
}

export const StudentGradeHistoryChart: React.FC<StudentGradeHistoryChartProps> = ({
  grades,
  studentName = 'Estudante',
  regime,
  selectedSubject,
  onSelectSubject,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [internalSelectedSubject, setInternalSelectedSubject] = useState<string>(
    selectedSubject || grades[0]?.subject || ''
  );

  const currentSelectedSubject = selectedSubject || internalSelectedSubject;

  const handleSelectSubject = (subj: string) => {
    setInternalSelectedSubject(subj);
    onSelectSubject?.(subj);
  };

  const { maxScale, passingThreshold, unitLabel, yTicks } = useMemo(() => {
    if (regime === 'primario_1_6') {
      return { maxScale: 10, passingThreshold: 5.0, unitLabel: 'val', yTicks: [0, 5, 10] };
    }
    if (regime === 'secundario_7_9') {
      return { maxScale: 20, passingThreshold: 10.0, unitLabel: 'val', yTicks: [0, 10, 20] };
    }
    return { maxScale: 10, passingThreshold: 5.0, unitLabel: 'pts', yTicks: [0, 5, 10] };
  }, [regime]);

  const dataset: TrimesterDataPoint[] = useMemo(() => {
    return (grades || []).map((g) => {
      const shortSubject = SUBJECT_ABBREVIATIONS[g.subject] || g.subject;
      const trim2 = Number((Number(g.media) || 0).toFixed(1));
      const rawT1 = (g as any).trim1;
      const rawT3 = (g as any).trim3;
      const trim1 = typeof rawT1 === 'number' && Number.isFinite(rawT1) && rawT1 > 0 ? Number(rawT1.toFixed(1)) : null;
      const trim3 = typeof rawT3 === 'number' && Number.isFinite(rawT3) && rawT3 > 0 ? Number(rawT3.toFixed(1)) : null;
      const delta12 = trim1 !== null ? Number((trim2 - trim1).toFixed(1)) : null;

      return {
        subject: g.subject,
        shortSubject,
        trim1,
        trim2,
        trim3,
        delta12,
        status: trim2 >= passingThreshold ? 'Aprovado' : 'Recuperação',
        p1: g.p1,
        p2: g.p2,
        trabalho: g.trabalho,
      };
    });
  }, [grades, passingThreshold]);

  const avgGrade = useMemo(() => {
    if (!dataset.length) return 0;
    return Number((dataset.reduce((acc, d) => acc + d.trim2, 0) / dataset.length).toFixed(1));
  }, [dataset]);

  const barsGeometry = useMemo(() => {
    if (!dataset.length) return [];
    const n = dataset.length;
    const step = PLOT_W / n;
    const barW = Math.min(34, Math.max(12, step * 0.56));
    const baseY = PAD_T + PLOT_H;

    return dataset.map((d, idx) => {
      const cx = PAD_L + step * (idx + 0.5);
      const val = Math.max(0, Math.min(maxScale, d.trim2));
      const h = val > 0 ? Math.max(5, (val / maxScale) * PLOT_H) : 0;
      const isPassing = val >= passingThreshold;
      return {
        ...d,
        idx,
        cx,
        step,
        x: cx - barW / 2,
        y: baseY - h,
        w: barW,
        h,
        val,
        fill: isPassing ? '#1E2024' : '#E05A4F',
      };
    });
  }, [dataset, maxScale, passingThreshold]);

  const activeItem = useMemo(() => {
    if (hoveredIdx !== null && dataset[hoveredIdx]) return dataset[hoveredIdx];
    return dataset.find((d) => d.subject === currentSelectedSubject) || dataset[0] || null;
  }, [dataset, hoveredIdx, currentSelectedSubject]);

  const thresholdY = PAD_T + ((maxScale - passingThreshold) / maxScale) * PLOT_H;

  return (
    <div
      id="student-grade-history-chart"
      className="bg-white rounded-[24px] p-5 sm:p-6 border border-[#E8E8ED] flex flex-col justify-between"
      onMouseLeave={() => setHoveredIdx(null)}
    >
      <ChartHeader
        title="Notas por Disciplina"
        highlightMetric={{
          value: `${avgGrade.toFixed(1).replace('.', ',')} ${unitLabel}`,
        }}
      />

      <div className="relative w-full flex items-center justify-center my-1">
        {!dataset.length ? (
          <div className="flex flex-col items-center justify-center rounded-[18px] bg-[#F3F5F8] px-4 py-10 text-center w-full">
            <SigreIcon name="bar_chart" size={22} className="text-[#6E6E73] mb-1.5" />
            <span className="text-[12px] font-medium text-[#6E6E73]">Sem notas lançadas</span>
          </div>
        ) : (
          <svg
            className="w-full h-auto block overflow-visible"
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`Notas de ${studentName}`}
          >
            {/* Grelha leve */}
            {yTicks.map((tick) => {
              const y = PAD_T + ((maxScale - tick) / maxScale) * PLOT_H;
              return (
                <g key={tick}>
                  <line
                    x1={PAD_L}
                    y1={y}
                    x2={SVG_W - PAD_R}
                    y2={y}
                    stroke="#E8E8ED"
                    strokeWidth={1}
                    strokeDasharray={tick === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={PAD_L - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#6E6E73"
                    fontSize={10.5}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Linha horizontal de aprovação deslizando da esquerda para a direita */}
            <g className="sigre-target-alive">
              <line
                x1={PAD_L}
                y1={thresholdY}
                x2={SVG_W - PAD_R}
                y2={thresholdY}
                stroke="#6E6E73"
                strokeDasharray="4 4"
                strokeWidth={1}
                strokeOpacity={0.7}
              />
              <text
                x={SVG_W - PAD_R}
                y={thresholdY - 5}
                textAnchor="end"
                fill="#6E6E73"
                fontSize={10}
                fontWeight={500}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                Mín. {passingThreshold.toFixed(0)}
              </text>
            </g>

            {/* Barras limpas em onda (scaleY 0 -> 1 via GPU) */}
            {barsGeometry.map((g) => {
              const isSelected = activeItem?.subject === g.subject;
              const isDimmed = hoveredIdx !== null && hoveredIdx !== g.idx;
              const d = roundedTopRectPath(g.x, g.y, g.w, g.h, 6);

              return (
                <g
                  key={g.subject}
                  className="cursor-pointer transition-opacity duration-200"
                  style={{ opacity: isDimmed ? 0.35 : 1 }}
                  onMouseEnter={() => setHoveredIdx(g.idx)}
                  onClick={() => handleSelectSubject(g.subject)}
                >
                  <rect
                    x={g.cx - g.step * 0.45}
                    y={PAD_T}
                    width={g.step * 0.9}
                    height={PLOT_H + PAD_B}
                    fill="transparent"
                  />

                  {d && (
                    <path
                      d={d}
                      fill={g.fill}
                      className="sigre-bar-wave"
                      style={{
                        transformBox: 'fill-box',
                        transformOrigin: 'center bottom',
                        animationDelay: `${g.idx * 55}ms`,
                      }}
                    />
                  )}

                  {isSelected && g.val > 0 && (
                    <text
                      x={g.cx}
                      y={Math.max(12, g.y - 6)}
                      textAnchor="middle"
                      fill={g.fill}
                      fontSize={10.5}
                      fontWeight={600}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {g.val.toFixed(1).replace('.', ',')}
                    </text>
                  )}

                  <text
                    x={g.cx}
                    y={SVG_H - 8}
                    textAnchor="middle"
                    fill={isSelected ? '#1E2024' : '#6E6E73'}
                    fontSize={dataset.length > 9 ? 9.5 : 10.5}
                    fontWeight={isSelected ? 600 : 400}
                  >
                    {g.shortSubject}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Linha única compacta de detalhe da disciplina tocada */}
      {activeItem && (
        <div className="pt-3 mt-2 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: activeItem.trim2 >= passingThreshold ? '#1E2024' : '#E05A4F' }}
            />
            <span className="font-semibold text-[#1E2024] truncate">{activeItem.subject}</span>
            <span className="font-semibold text-[#1E2024]">
              {activeItem.trim2.toFixed(1).replace('.', ',')} {unitLabel}
            </span>
          </div>
          <span className="text-[#6E6E73] shrink-0">
            MAC {activeItem.p1} · NPT {activeItem.trabalho}
          </span>
        </div>
      )}
    </div>
  );
};
