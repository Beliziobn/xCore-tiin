import React, { useMemo, useState } from 'react';
import { ModalShell, ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
} from '../ui/SaveFeedbackProvider';
import { exportStudentBoletimNotasToPDF } from '../../utils/boletimPdfExporter';
import {
  consolidateTurmaPauta,
  formatGradeForClass,
  getGradingScaleForClass,
  getStoredMiniPautas,
  getTurmaRosterAndTeacherInfo,
  isPassingGradeForClass,
  normalizeStudentMatchKey,
} from '../../utils/miniPautaStorage';
import { getStoredStudentAttendance } from '../../utils/attendanceStorage';
import {
  getAllMiniPautaWorkflows,
  getWorkflowStatusMeta,
  type MiniPautaWorkflowStatus,
} from '../../services/miniPautaWorkflowService';
import { getCachedRealTurmas } from '../../services/schoolStructureService';
import { areSameCanonicalSchool } from '../../utils/schoolMatcher';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { resolveSchoolLeadership } from '../../utils/authApprovalStorage';
import type { StudentProfile } from '../../data/teacherData';
import type { TeacherTurmaAssignment } from '../../types';
import { safeArray, safeTrim } from '../../utils/gradeDataSanitizer';

interface TeacherBoletimNotasModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolName: string;
  schoolId?: string;
  teacherName: string;
  assignedTurmas: TeacherTurmaAssignment[];
  allStudents: StudentProfile[];
  initialClasse?: string;
  initialTurma?: string;
  initialSala?: string;
}

interface BoletimCandidateRow {
  key: string;
  studentId: string;
  name: string;
  classe: string;
  turma: string;
  sala: string;
  numeroChamada: number;
  attendancePercent: number | null;
  miniPautaStatus: MiniPautaWorkflowStatus;
  mediaNum: number;
  mediaFormatted: string;
  grades: Array<{
    subject: string;
    mac: number;
    nt?: number;
    npt?: number;
    media: number;
    qualitativa?: string;
    status?: string;
  }>;
  albinismo?: boolean;
  temNecessidadesEspeciais?: boolean;
  tiposDeficiencia?: string[];
  apreciacaoDescritiva?: string;
}

function resolveAggregateWorkflowStatus(statuses: MiniPautaWorkflowStatus[]): MiniPautaWorkflowStatus {
  if (statuses.length === 0) return 'rascunho';
  if (statuses.includes('devolvida')) return 'devolvida';
  if (statuses.every((s) => s === 'aprovada')) return 'aprovada';
  if (statuses.includes('reenviada')) return 'reenviada';
  if (statuses.includes('submetida')) return 'submetida';
  return 'rascunho';
}

export const TeacherBoletimNotasModal: React.FC<TeacherBoletimNotasModalProps> = ({
  isOpen,
  onClose,
  schoolName,
  schoolId,
  teacherName,
  assignedTurmas,
  allStudents,
  initialClasse,
  initialTurma,
  initialSala,
}) => {
  const [selectedTurmaKey, setSelectedTurmaKey] = useState<string>(() =>
    initialClasse && initialTurma
      ? `${normalizeClasseName(initialClasse)}::${normalizeTurmaName(initialTurma)}`
      : 'ALL'
  );
  const [selectedSala, setSelectedSala] = useState<string>(initialSala || 'ALL');
  const [selectedPeriodo, setSelectedPeriodo] = useState<'I' | 'II' | 'III' | 'FINAL'>('FINAL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentKeys, setSelectedStudentKeys] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);

  const realTurmasSalaMap = useMemo(() => {
    const map = new Map<string, string>();
    const cached = getCachedRealTurmas();
    cached.forEach((rt) => {
      if (
        schoolName &&
        rt.schoolName &&
        !areSameCanonicalSchool({ name: rt.schoolName }, { name: schoolName })
      ) {
        return;
      }
      const key = `${normalizeClasseName(rt.classe)}::${normalizeTurmaName(rt.nome)}`;
      if (rt.salaNome && !map.has(key)) {
        map.set(key, rt.salaNome);
      }
    });
    return map;
  }, [isOpen, schoolName]);

  const uniqueTurmaPairs = useMemo(() => {
    const map = new Map<string, { key: string; classe: string; turma: string; sala: string }>();
    safeArray(assignedTurmas).forEach((asg) => {
      if (!asg) return;
      const c = normalizeClasseName(asg.gradeClass);
      const t = normalizeTurmaName(asg.turma);
      const k = `${c}::${t}`;
      if (!map.has(k)) {
        const realSala = asg.room || realTurmasSalaMap.get(k) || 'Sala por confirmar';
        map.set(k, { key: k, classe: c, turma: t, sala: realSala });
      }
    });
    if (map.size === 0 && initialClasse && initialTurma) {
      const c = normalizeClasseName(initialClasse);
      const t = normalizeTurmaName(initialTurma);
      const k = `${c}::${t}`;
      map.set(k, {
        key: k,
        classe: c,
        turma: t,
        sala: initialSala || realTurmasSalaMap.get(k) || 'Sala por confirmar',
      });
    }
    return Array.from(map.values());
  }, [assignedTurmas, initialClasse, initialTurma, initialSala, realTurmasSalaMap]);

  // Build candidate rows across all assigned turmas & salas with live consolidated grades, real attendance & workflow status
  const allCandidates = useMemo<BoletimCandidateRow[]>(() => {
    if (!isOpen) return [];
    const results: BoletimCandidateRow[] = [];
    const seen = new Set<string>();

    // Index real attendance records from attendanceStorage by studentId and normalized studentName
    const attendanceStatsByKey = new Map<string, { present: number; total: number }>();
    getStoredStudentAttendance().forEach((rec) => {
      const keys = [
        rec.studentId,
        normalizeStudentMatchKey(rec.studentName || ''),
      ].filter(Boolean);
      keys.forEach((k) => {
        const prev = attendanceStatsByKey.get(k) || { present: 0, total: 0 };
        prev.total += 1;
        if (rec.status === 'presente') prev.present += 1;
        attendanceStatsByKey.set(k, prev);
      });
    });

    const storedMiniPautas = getStoredMiniPautas();
    const allWorkflows = getAllMiniPautaWorkflows();
    const workflowByKey = new Map(allWorkflows.map((w) => [w.id, w]));

    const resolveTurmaMiniPautaStatus = (
      classe: string,
      turma: string
    ): MiniPautaWorkflowStatus => {
      const matchingPautas = storedMiniPautas.filter(
        (mp) =>
          normalizeClasseName(mp.classe) === classe &&
          normalizeTurmaName(mp.turma) === turma &&
          (!schoolName ||
            !mp.schoolName ||
            areSameCanonicalSchool({ name: mp.schoolName }, { name: schoolName }))
      );
      const targetTrims: Array<'I' | 'II' | 'III'> =
        selectedPeriodo === 'FINAL' ? ['I', 'II', 'III'] : [selectedPeriodo];

      const statuses: MiniPautaWorkflowStatus[] = [];
      matchingPautas.forEach((mp) => {
        targetTrims.forEach((trim) => {
          const wf = workflowByKey.get(`${mp.id}::T${trim}`);
          if (wf?.estado) {
            statuses.push(wf.estado);
          } else if (mp.trimestresSubmetidos?.includes(trim)) {
            statuses.push(mp.status === 'submetida' ? 'submetida' : 'rascunho');
          }
        });
      });

      if (statuses.length === 0) {
        // Also check workflows that may exist directly by classe/turma
        allWorkflows.forEach((wf) => {
          if (
            normalizeClasseName(wf.classe) === classe &&
            normalizeTurmaName(wf.turma) === turma &&
            targetTrims.includes(wf.trimestre) &&
            (!schoolName ||
              !wf.schoolName ||
              areSameCanonicalSchool({ name: wf.schoolName }, { name: schoolName }))
          ) {
            statuses.push(wf.estado);
          }
        });
      }

      return resolveAggregateWorkflowStatus(statuses);
    };

    uniqueTurmaPairs.forEach((pair) => {
      const pauta = consolidateTurmaPauta(pair.classe, pair.turma, schoolName, undefined, schoolId);
      const roster = getTurmaRosterAndTeacherInfo(schoolName, pair.classe, pair.turma, undefined, schoolId);
      const turmaWorkflowStatus = resolveTurmaMiniPautaStatus(pair.classe, pair.turma);
      const resolvedPairSala =
        pair.sala && pair.sala !== 'Sala por confirmar'
          ? pair.sala
          : roster.sala || realTurmasSalaMap.get(pair.key) || 'Sala por confirmar';

      // Map profile students for real attendance & special flags
      const profileMap = new Map<string, StudentProfile>();
      safeArray(allStudents).forEach((sp) => {
        if (!sp) return;
        if (sp.id) profileMap.set(sp.id, sp);
        const normName = normalizeStudentMatchKey(sp.name || '');
        if (normName && !profileMap.has(normName)) profileMap.set(normName, sp);
      });

      const pautaStudents = safeArray(pauta?.students);
      const rosterStudents = safeArray(roster?.students);
      const mergedList = pautaStudents.length > 0
        ? pautaStudents.map((cs, idx) => ({
            studentId: cs?.studentId || `stu-${pair.key}-${idx}`,
            name: safeTrim(cs?.nomeCompleto, `Aluno ${idx + 1}`),
            sala: cs?.sala || resolvedPairSala,
            numeroChamada: cs?.numero || idx + 1,
            consolidated: cs,
          }))
        : rosterStudents.map((rs, idx) => ({
            studentId: rs?.id || `stu-${pair.key}-${idx}`,
            name: safeTrim(rs?.nomeCompleto, `Aluno ${idx + 1}`),
            sala: rs?.sala || resolvedPairSala,
            numeroChamada: idx + 1,
            consolidated: null as any,
          }));

      mergedList.forEach((entry) => {
        const dedupKey = `${pair.key}::${entry.studentId || normalizeStudentMatchKey(entry.name)}`;
        if (seen.has(dedupKey)) return;
        seen.add(dedupKey);

        const prof =
          profileMap.get(entry.studentId) ||
          profileMap.get(normalizeStudentMatchKey(entry.name));

        const grades: BoletimCandidateRow['grades'] = [];
        if (entry.consolidated && Object.keys(entry.consolidated.byDiscipline || {}).length > 0) {
          Object.entries(entry.consolidated.byDiscipline).forEach(([disc, d]: [string, any]) => {
            const trimData =
              selectedPeriodo === 'I'
                ? d.t1
                : selectedPeriodo === 'II'
                  ? d.t2
                  : selectedPeriodo === 'III'
                    ? d.t3
                    : null;
            const mac = trimData ? Number(trimData.mac || 0) : Number(d.t1?.mac || d.t2?.mac || d.t3?.mac || 0);
            const npt = trimData ? Number(trimData.nt || trimData.npt || 0) : Number(d.t1?.nt || d.t2?.nt || d.t3?.nt || 0);
            const media = trimData ? Number(trimData.mt || 0) : Number(d.mfd || 0);
            const qualitativa = trimData?.qualitativa || d.t3?.qualitativa || d.t2?.qualitativa || d.t1?.qualitativa || undefined;
            grades.push({
              subject: disc,
              mac,
              nt: npt,
              npt,
              media,
              qualitativa,
              status: media > 0 ? (isPassingGradeForClass(media, pair.classe) ? 'Aprovado' : 'Reprovado') : 'Em Avaliação',
            });
          });
        } else if (prof?.grades && prof.grades.length > 0) {
          prof.grades.forEach((g) => {
            grades.push({
              subject: g.subject,
              mac: Number(g.p1 || g.trabalho || g.media || 0),
              npt: Number(g.p2 || g.media || 0),
              media: Number(g.media || 0),
              status: isPassingGradeForClass(Number(g.media || 0), pair.classe) ? 'Aprovado' : 'Reprovado',
            });
          });
        }

        const validGrades = grades.filter((g) => g.media > 0);
        const mediaNum =
          validGrades.length > 0
            ? Number(
                (validGrades.reduce((sum, g) => sum + g.media, 0) / validGrades.length).toFixed(1)
              )
            : 0;

        // Honest attendance: real attendanceStorage records first, then real profile metric; never fabricate 100%
        const realAttStats =
          attendanceStatsByKey.get(entry.studentId) ||
          attendanceStatsByKey.get(normalizeStudentMatchKey(entry.name));
        const attendancePercent: number | null =
          realAttStats && realAttStats.total > 0
            ? Math.round((realAttStats.present / realAttStats.total) * 100)
            : typeof prof?.presencaPercent === 'number' && Number.isFinite(prof.presencaPercent)
              ? Math.round(prof.presencaPercent)
              : null;

        results.push({
          key: dedupKey,
          studentId: entry.studentId,
          name: entry.name,
          classe: pair.classe,
          turma: pair.turma,
          sala: entry.sala || resolvedPairSala || 'Sala por confirmar',
          numeroChamada: entry.numeroChamada,
          attendancePercent,
          miniPautaStatus: turmaWorkflowStatus,
          mediaNum,
          mediaFormatted: mediaNum > 0 ? formatGradeForClass(mediaNum, pair.classe) : 'Sem notas',
          grades,
          albinismo: (prof as any)?.albinismo,
          temNecessidadesEspeciais: (prof as any)?.temNecessidadesEspeciais,
          tiposDeficiencia: (prof as any)?.tiposDeficiencia,
        });
      });
    });

    return results.sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  }, [isOpen, uniqueTurmaPairs, schoolName, schoolId, allStudents, selectedPeriodo, realTurmasSalaMap]);

  const availableSalas = useMemo(() => {
    const set = new Set<string>();
    allCandidates.forEach((c) => {
      if (c.sala) set.add(c.sala);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }));
  }, [allCandidates]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCandidates.filter((c) => {
      if (selectedTurmaKey !== 'ALL' && `${c.classe}::${c.turma}` !== selectedTurmaKey) {
        return false;
      }
      if (selectedSala !== 'ALL' && c.sala !== selectedSala) {
        return false;
      }
      if (q) {
        return (
          c.name.toLowerCase().includes(q) ||
          c.turma.toLowerCase().includes(q) ||
          c.classe.toLowerCase().includes(q) ||
          c.sala.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allCandidates, selectedTurmaKey, selectedSala, searchQuery]);

  const leadership = useMemo(
    () => resolveSchoolLeadership(null, schoolName),
    [schoolName]
  );

  const emitForList = async (targets: BoletimCandidateRow[]) => {
    if (targets.length === 0) return;
    setIsExporting(true);
    showGlobalSaveSpinner(
      targets.length === 1
        ? `A emitir boletim de ${targets[0].name}...`
        : `A emitir ${targets.length} boletins de notas...`
    );
    try {
      for (const stu of targets) {
        const scale = getGradingScaleForClass(stu.classe);
        await exportStudentBoletimNotasToPDF({
          studentName: stu.name,
          studentId: stu.studentId,
          classe: stu.classe,
          turma: stu.turma,
          sala: stu.sala,
          schoolName,
          numeroChamada: stu.numeroChamada,
          anoLectivo: '2026/2027',
          grades: stu.grades,
          scaleLabel: scale.badgeText,
          isQualitative: scale.showQualitative,
          passingThreshold: scale.minPassNumeric ?? scale.passingScore,
          maxScale: scale.maxNumeric,
          directorName: leadership.directorName,
          teacherName,
          attendancePercent: stu.attendancePercent,
          albinismo: stu.albinismo,
          temNecessidadesEspeciais: stu.temNecessidadesEspeciais,
          tiposDeficiencia: stu.tiposDeficiencia,
        });
      }
      showGlobalSaveToast(
        'success',
        targets.length === 1
          ? `Boletim de notas de ${targets[0].name} emitido em PDF.`
          : `${targets.length} boletins de notas emitidos em PDF.`
      );
    } catch (err: any) {
      showGlobalSaveToast('error', err?.message || 'Erro ao emitir boletim de notas.');
    } finally {
      setIsExporting(false);
      hideGlobalSaveSpinner();
    }
  };

  const toggleSelect = (key: string) => {
    setSelectedStudentKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const allFilteredSelected =
    filteredCandidates.length > 0 &&
    filteredCandidates.every((c) => selectedStudentKeys.includes(c.key));

  const selectedTargets = filteredCandidates.filter((c) => selectedStudentKeys.includes(c.key));

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      icon="description"
      title="Emitir Boletins de Notas"
      subtitle={`${schoolName || 'Escola'} — Seleccione alunos por turma ou sala`}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#6E6E73] tabular-nums">
            {selectedTargets.length}{' '}
            {selectedTargets.length === 1 ? 'aluno seleccionado' : 'alunos seleccionados'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] text-xs font-semibold cursor-pointer"
            >
              Fechar
            </button>
            <ActionProgressButton
              type="button"
              isLoading={isExporting}
              disabled={selectedTargets.length === 0}
              label={
                selectedTargets.length <= 1
                  ? 'Emitir Boletim (PDF)'
                  : `Emitir ${selectedTargets.length} Boletins (PDF)`
              }
              loadingLabel="A emitir..."
              icon="download"
              onClick={() => void emitForList(selectedTargets)}
            />
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Filtros: Turma, Sala, Período e Pesquisa */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">
              Turma
            </label>
            <select
              value={selectedTurmaKey}
              onChange={(e) => {
                setSelectedTurmaKey(e.target.value);
                setSelectedStudentKeys([]);
              }}
              className="w-full h-10 px-3 rounded-[14px] bg-[#F2F2F7] text-xs font-semibold text-[#232529] outline-none cursor-pointer"
            >
              <option value="ALL">Todas as minhas turmas ({uniqueTurmaPairs.length})</option>
              {uniqueTurmaPairs.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.classe} — {p.turma}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">
              Sala
            </label>
            <select
              value={selectedSala}
              onChange={(e) => {
                setSelectedSala(e.target.value);
                setSelectedStudentKeys([]);
              }}
              className="w-full h-10 px-3 rounded-[14px] bg-[#F2F2F7] text-xs font-semibold text-[#232529] outline-none cursor-pointer"
            >
              <option value="ALL">Todas as salas ({availableSalas.length})</option>
              {availableSalas.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">
              Período de Avaliação
            </label>
            <select
              value={selectedPeriodo}
              onChange={(e) => setSelectedPeriodo(e.target.value as any)}
              className="w-full h-10 px-3 rounded-[14px] bg-[#F2F2F7] text-xs font-semibold text-[#232529] outline-none cursor-pointer"
            >
              <option value="FINAL">Consolidado / Final</option>
              <option value="I">Iº Trimestre</option>
              <option value="II">IIº Trimestre</option>
              <option value="III">IIIº Trimestre</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">
              Pesquisar aluno
            </label>
            <div className="relative">
              <SigreIcon
                name="search"
                size={16}
                className="text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                placeholder="Nome do aluno..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-10 pl-9 pr-3 rounded-[14px] bg-[#F2F2F7] text-xs font-medium text-[#232529] outline-none focus:bg-white focus:ring-2 focus:ring-[#f75142]/25"
              />
            </div>
          </div>
        </div>

        {/* Selecção em massa */}
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-xs font-semibold text-[#6E6E73] tabular-nums">
            {filteredCandidates.length}{' '}
            {filteredCandidates.length === 1 ? 'aluno encontrado' : 'alunos encontrados'}
          </span>
          {filteredCandidates.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (allFilteredSelected) {
                  setSelectedStudentKeys([]);
                } else {
                  setSelectedStudentKeys(filteredCandidates.map((c) => c.key));
                }
              }}
              className="text-xs font-semibold text-[#f75142] hover:underline cursor-pointer"
            >
              {allFilteredSelected ? 'Limpar selecção' : 'Seleccionar todos'}
            </button>
          )}
        </div>

        {/* Lista de alunos com notas e % de presença */}
        {filteredCandidates.length === 0 ? (
          <div className="rounded-[20px] bg-[#FBFBFD] p-8 text-center text-xs text-[#6E6E73]">
            Nenhum aluno encontrado para a turma e sala seleccionadas.
          </div>
        ) : (
          <div className="max-h-[380px] overflow-y-auto divide-y divide-[#E8E8ED] rounded-[20px] ring-1 ring-[#E8E8ED] bg-white">
            {filteredCandidates.map((stu) => {
              const checked = selectedStudentKeys.includes(stu.key);
              const wfMeta = getWorkflowStatusMeta(stu.miniPautaStatus);
              return (
                <div
                  key={stu.key}
                  className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    checked ? 'bg-[#f75142]/[0.04]' : 'hover:bg-[#FBFBFD]'
                  }`}
                >
                  <label className="flex items-center gap-3 min-w-0 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(stu.key)}
                      className="w-4 h-4 accent-[#f75142] shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-[#232529] truncate">
                        {stu.name}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                        <span>
                          {stu.classe}, {stu.turma}
                        </span>
                        <span>{stu.sala}</span>
                        <span className="tabular-nums font-semibold text-[#383B42]">
                          {stu.attendancePercent !== null
                            ? `Presença: ${stu.attendancePercent}%`
                            : 'Presença: Sem registo'}
                        </span>
                        <span className="tabular-nums">
                          {stu.grades.length}{' '}
                          {stu.grades.length === 1 ? 'disciplina' : 'disciplinas'}
                        </span>
                      </div>
                    </div>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
                    <StatusPill
                      tone={wfMeta.tone}
                      title={`Estado da mini-pauta (${selectedPeriodo === 'FINAL' ? 'Consolidado' : `${selectedPeriodo}º Trimestre`}): ${wfMeta.label}`}
                    >
                      {wfMeta.label}
                    </StatusPill>
                    <StatusPill variant={stu.mediaNum > 0 ? 'neutral' : 'coral'}>
                      {stu.mediaFormatted}
                    </StatusPill>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => void emitForList([stu])}
                      className="h-8 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <SigreIcon name="download" size={14} />
                      <span>Emitir PDF</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
