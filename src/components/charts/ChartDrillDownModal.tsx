import React, { useState, useMemo } from 'react';
import type { StudentProfile } from '../../data/teacherData';
import { ModalShell, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';

export interface DrillDownFilter {
  type: 'gender' | 'docs' | 'attendance' | 'performance';
  value: string;
  title: string;
  subtitle?: string;
}

interface ChartDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  filter: DrillDownFilter | null;
  students: StudentProfile[];
  onSelectStudent?: (studentId: string) => void;
}

export const ChartDrillDownModal: React.FC<ChartDrillDownModalProps> = ({
  isOpen,
  onClose,
  filter,
  students,
  onSelectStudent,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredStudents = useMemo(() => {
    if (!filter) return [];

    let list = [...students];

    if (filter.type === 'gender') {
      const g = filter.value === 'Feminino' || filter.value === 'F' ? 'F' : 'M';
      list = list.filter((s) => s.genero === g);
    } else if (filter.type === 'docs') {
      const wantsDocs = filter.value === 'com_docs';
      list = list.filter((s) => s.temDocumentos === wantsDocs);
    } else if (filter.type === 'attendance') {
      if (filter.value === 'baixo') {
        list = list.filter((s) => s.presencaPercent < 90);
      } else if (filter.value === 'alto') {
        list = list.filter((s) => s.presencaPercent >= 95);
      }
    } else if (filter.type === 'performance') {
      if (filter.value === 'recuperacao') {
        list = list.filter((s) => {
          const avg = s.grades.reduce((a, g) => a + g.media, 0) / (s.grades.length || 1);
          return avg < 10;
        });
      } else if (filter.value === 'aprovados') {
        list = list.filter((s) => {
          const avg = s.grades.reduce((a, g) => a + g.media, 0) / (s.grades.length || 1);
          return avg >= 10;
        });
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          String(s.numeroChamada).includes(q) ||
          s.encarregado.toLowerCase().includes(q)
      );
    }

    return list;
  }, [students, filter, searchQuery]);

  if (!isOpen || !filter) return null;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={filter.title}
      subtitle={`${filteredStudents.length} ${filteredStudents.length === 1 ? 'estudante encontrado' : 'estudantes encontrados'}`}
      size="lg"
      footer={
        <div className="flex items-center justify-end w-full">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="relative">
          <SigreIcon
            name="search"
            size={18}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6E73] pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar por nome do aluno ou número de chamada..."
            className="w-full pl-10 pr-4 py-2.5 text-xs bg-[#FBFBFD] border border-[#E8E8ED] rounded-[14px] text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#f75142]/20 focus:border-[#f75142] transition-all"
          />
        </div>

        <div className="space-y-2.5">
          {filteredStudents.length === 0 ? (
            <div className="text-center py-12 px-4 rounded-[20px] bg-[#FBFBFD]">
              <SigreIcon name="person_search" size={32} className="text-[#6E6E73] mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-[#232529]">Nenhum estudante encontrado</p>
              <p className="text-xs text-[#6E6E73] mt-1">
                Ajuste os termos de pesquisa ou seleccione outro grupo estatístico.
              </p>
            </div>
          ) : (
            filteredStudents.map((s) => {
              const gradesList = Array.isArray(s.grades) ? s.grades : [];
              const avg =
                gradesList.length > 0
                  ? (
                      gradesList.reduce((acc, g) => acc + (Number(g?.media) || 0), 0) /
                      gradesList.length
                    ).toFixed(1)
                  : '—';

              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSelectStudent?.(s.id);
                    onClose();
                  }}
                  className="w-full text-left p-3.5 rounded-[20px] bg-[#FBFBFD] hover:bg-[#F2F2F7] ring-1 ring-[#232529]/[0.04] flex items-center justify-between gap-3 transition-all duration-200 cursor-pointer group border-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-white ring-1 ring-[#E8E8ED] flex items-center justify-center text-xs font-semibold text-[#232529] shrink-0 overflow-hidden tabular-nums">
                      {s.foto ? (
                        <img src={s.foto} alt={s.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>N.º {s.numeroChamada}</span>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#232529] truncate">
                          {s.name}
                        </span>
                        <StatusPill
                          tone={s.genero === 'F' ? 'coral' : 'neutral'}
                          label={s.genero === 'F' ? 'Fem' : 'Masc'}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#6E6E73] mt-0.5">
                        <span className="font-mono">N.º {s.numeroChamada}</span>
                        <span className="truncate">Enc. {s.encarregado}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right hidden sm:block tabular-nums">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#232529] justify-end">
                        <SigreIcon name="calendar_today" size={14} className="text-[#6E6E73]" />
                        <span>{s.presencaPercent}% assiduidade</span>
                      </div>
                      <div className="text-[11px] font-medium text-[#6E6E73] mt-0.5">
                        Média Geral <strong className="text-[#232529] font-mono">{avg}</strong>
                      </div>
                    </div>

                    <div className="w-8 h-8 rounded-full bg-white ring-1 ring-[#E8E8ED] flex items-center justify-center text-[#6E6E73] group-hover:text-[#232529] transition-colors">
                      <SigreIcon name="arrow_forward" size={16} />
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </ModalShell>
  );
};
