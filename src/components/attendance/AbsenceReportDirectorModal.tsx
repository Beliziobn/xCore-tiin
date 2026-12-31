import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Send,
  Download,
  RefreshCw,
  CheckCircle2,
  Clock,
  RotateCcw,
  Calendar,
} from 'lucide-react';
import { ModalShell } from '../ui/SigrePrimitives';
import { Textarea } from '@/components/ui/textarea';
import type { DirectorTeacher, UserAccount } from '../../types';
import { getStoredStudents } from '../../utils/studentStorage';
import { areSameCanonicalSchool } from '../../utils/schoolMatcher';
import {
  ABSENCE_REPORTS_UPDATED_EVENT,
  compileSchoolAbsenceReport,
  formatDatePtShort,
  getCurrentPeriodMonth,
  getStoredAbsenceReports,
  submitAbsenceReportToAdmin,
  syncAbsenceReportsFromCloud,
  type AbsenceReportRecord,
} from '../../utils/absenceReportStorage';
import { exportAbsenceReportOfficialPdf } from '../../utils/absenceReportPdfGenerator';

interface AbsenceReportDirectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolId?: string;
  schoolName: string;
  directorName: string;
  currentUser?: UserAccount | null;
  teachers: DirectorTeacher[];
  canManageAttendance: boolean;
  onToast?: (msg: string) => void;
}

function getPreviousPeriodMonth(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getStatusMeta(status: AbsenceReportRecord['status']): {
  label: string;
  colorClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  if (status === 'homologado') {
    return { label: 'Homologado pela DME', colorClass: 'text-[#232529]', Icon: CheckCircle2 };
  }
  if (status === 'devolvido') {
    return { label: 'Devolvido pela DME', colorClass: 'text-[#f75142]', Icon: RotateCcw };
  }
  return { label: 'Submetido à DME', colorClass: 'text-[#6E6E73]', Icon: Clock };
}

export const AbsenceReportDirectorModal: React.FC<AbsenceReportDirectorModalProps> = ({
  isOpen,
  onClose,
  schoolId,
  schoolName,
  directorName,
  currentUser,
  teachers,
  canManageAttendance,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
  const [periodMonth, setPeriodMonth] = useState<string>(() => getCurrentPeriodMonth());
  const [directorObservations, setDirectorObservations] = useState<string>('');
  const [sentReports, setSentReports] = useState<AbsenceReportRecord[]>(() =>
    getStoredAbsenceReports(schoolName)
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isExportingId, setIsExportingId] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<AbsenceReportRecord | null>(null);

  // Carregar histórico de relatórios enviados pela escola ao abrir o modal
  useEffect(() => {
    if (!isOpen) return;
    const refresh = () => setSentReports(getStoredAbsenceReports(schoolName));
    refresh();
    setIsSyncing(true);
    void syncAbsenceReportsFromCloud({ schoolName })
      .then((list) => setSentReports(list))
      .finally(() => setIsSyncing(false));

    window.addEventListener(ABSENCE_REPORTS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(ABSENCE_REPORTS_UPDATED_EVENT, refresh);
  }, [isOpen, schoolName]);

  const schoolStudents = useMemo(() => {
    if (!isOpen || !schoolName) return [];
    try {
      return getStoredStudents()
        .filter((s) => {
          if (!s) return false;
          const sid = (s as any).schoolId || (s as any).escolaId;
          const sName = s.nomeEscola || (s as any).escola || '';
          if (schoolId && sid && sid === schoolId) return true;
          return Boolean(sName) && areSameCanonicalSchool({ name: sName }, { name: schoolName });
        })
        .map((s) => ({
          id: s.id,
          name: s.nomeCompleto,
          nomeCompleto: s.nomeCompleto,
          turma: [s.classe, s.turma].filter(Boolean).join(' · ') || s.turma || 'Turma',
          schoolId: (s as any).schoolId || (s as any).escolaId,
          schoolName: s.nomeEscola || (s as any).escola || schoolName,
        }));
    } catch {
      return [];
    }
  }, [isOpen, schoolId, schoolName]);

  // Compila pré-visualização em tempo real com os dados reais do Livro de Ponto
  const compiledPreview = useMemo(() => {
    if (!isOpen) return null;
    return compileSchoolAbsenceReport({
      schoolId,
      schoolName,
      directorName: directorName || currentUser?.name || 'Direcção Escolar',
      directorRole: currentUser?.cargoTitle || 'Director(a) Escolar',
      authorId: currentUser?.id,
      periodMonth,
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.name,
        shift: t.shift,
        schoolName: t.schoolName || schoolName,
      })),
      students: schoolStudents,
      directorObservations,
    });
  }, [
    isOpen,
    schoolId,
    schoolName,
    directorName,
    currentUser?.name,
    currentUser?.cargoTitle,
    currentUser?.id,
    periodMonth,
    teachers,
    schoolStudents,
    directorObservations,
  ]);

  const handleExportPdf = async (report: AbsenceReportRecord) => {
    if (isExportingId) return;
    setIsExportingId(report.id);
    try {
      await exportAbsenceReportOfficialPdf(report);
      onToast?.(`PDF oficial (${report.protocolo}) gerado com sucesso.`);
    } catch (err) {
      console.error('[AbsenceReportDirectorModal] Erro ao gerar PDF:', err);
      onToast?.('Não foi possível gerar o PDF oficial. Tente novamente.');
    } finally {
      setIsExportingId(null);
    }
  };

  const handleSubmitToAdmin = async () => {
    if (!compiledPreview || !canManageAttendance || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await submitAbsenceReportToAdmin(compiledPreview);
      if (res.ok) {
        setLastSubmitted(res.report);
        setSentReports(getStoredAbsenceReports(schoolName));
        setDirectorObservations('');
        setActiveTab('history');
        onToast?.(
          `Relatório ${res.report.protocolo} (${res.report.periodLabel}) reencaminhado oficialmente à Administração (DME).`
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleManualRefresh = async () => {
    setIsSyncing(true);
    try {
      const list = await syncAbsenceReportsFromCloud({ force: true, schoolName });
      setSentReports(list);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <ModalShell
      id="director-absence-report-modal"
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      mobileFullScreen
      title="Relatório Oficial de Faltas · Envio à DME"
      subtitle={`${schoolName || 'Unidade Escolar'} · Livro de Ponto Docente e Discente`}
      headerRight={
        <div className="inline-flex items-center gap-1 p-1 bg-[#F3F5F8] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('compose')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'compose'
                ? 'bg-white text-[#1E2024] shadow-xs'
                : 'text-[#6E6E73] hover:text-[#1E2024]'
            }`}
          >
            Compilar e Enviar
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeTab === 'history'
                ? 'bg-white text-[#1E2024] shadow-xs'
                : 'text-[#6E6E73] hover:text-[#1E2024]'
            }`}
          >
            Enviados ({sentReports.length})
          </button>
        </div>
      }
      footer={
        activeTab === 'compose' && compiledPreview ? (
          <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <p className="text-xs text-[#6E6E73]">
              Documento estruturado com Insígnia da República de Angola e protocolo oficial.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => handleExportPdf(compiledPreview)}
                disabled={Boolean(isExportingId)}
                className="h-10 px-4 rounded-lg border border-[#D4D7DD] bg-white hover:bg-[#F7F8FA] text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {isExportingId === compiledPreview.id ? 'A gerar PDF...' : 'Baixar PDF Oficial'}
              </button>
              {canManageAttendance && (
                <button
                  type="button"
                  onClick={handleSubmitToAdmin}
                  disabled={isSubmitting}
                  className="h-10 px-4 rounded-lg bg-[#232529] hover:bg-[#111214] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {isSubmitting ? 'A reencaminhar...' : 'Reencaminhar à Administração (DME)'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isSyncing}
              className="h-9 px-3.5 rounded-lg border border-[#D4D7DD] bg-white hover:bg-[#F7F8FA] text-[#232529] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Actualizar Estado DME
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )
      }
    >
      {activeTab === 'compose' && compiledPreview ? (
        <div className="space-y-6">
          {/* Controlo de Período */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E8E8ED]">
            <div>
              <h3 className="text-sm font-semibold text-[#1E2024]">Período de Referência</h3>
              <p className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
                {compiledPreview.periodLabel} · {formatDatePtShort(compiledPreview.periodStart)} a{' '}
                {formatDatePtShort(compiledPreview.periodEnd)} · Ano Lectivo {compiledPreview.anoLectivo}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-[#F3F5F8] rounded-lg">
                <button
                  type="button"
                  onClick={() => setPeriodMonth(getPreviousPeriodMonth())}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    periodMonth === getPreviousPeriodMonth()
                      ? 'bg-white text-[#1E2024] shadow-xs'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  Mês Anterior
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodMonth(getCurrentPeriodMonth())}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    periodMonth === getCurrentPeriodMonth()
                      ? 'bg-white text-[#1E2024] shadow-xs'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  Mês Actual
                </button>
              </div>
              <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-[#D4D7DD] bg-white text-xs text-[#232529]">
                <Calendar className="w-3.5 h-3.5 text-[#6E6E73]" />
                <input
                  type="month"
                  value={periodMonth}
                  onChange={(e) => {
                    if (e.target.value) setPeriodMonth(e.target.value);
                  }}
                  aria-label="Mês de referência do relatório"
                  className="bg-transparent text-xs font-semibold text-[#1E2024] focus:outline-none tabular-nums"
                />
              </label>
            </div>
          </div>

          {/* Faixa Síntese de Indicadores (Single-Elevation, sem cartões aninhados) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E5E7EB] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7EB] bg-[#FAFAFB] tabular-nums">
            <div className="p-3.5">
              <div className="text-xs text-[#6E6E73]">Faltas Docentes</div>
              <div className="text-xl font-bold text-[#1E2024] mt-1">
                {compiledPreview.summary.faltasDocentes}
              </div>
              <div className="text-[11px] text-[#6E6E73] mt-0.5">
                {compiledPreview.summary.faltasDocentesJustificadas} just. ·{' '}
                {compiledPreview.summary.faltasDocentesInjustificadas} inj.
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-[#6E6E73]">Assiduidade Docente</div>
              <div className="text-xl font-bold text-[#1E2024] mt-1">
                {compiledPreview.summary.taxaAssiduidadeDocente === null
                  ? '—'
                  : `${compiledPreview.summary.taxaAssiduidadeDocente}%`}
              </div>
              <div className="text-[11px] text-[#6E6E73] mt-0.5">
                {compiledPreview.summary.totalRegistosDocentes} registo(s) no ponto
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-[#6E6E73]">Faltas Discentes</div>
              <div className="text-xl font-bold text-[#1E2024] mt-1">
                {compiledPreview.summary.faltasDiscentes}
              </div>
              <div className="text-[11px] text-[#6E6E73] mt-0.5">
                {compiledPreview.summary.alunosComFaltas} aluno(s) com falta
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-[#6E6E73]">Assiduidade Discente</div>
              <div className="text-xl font-bold text-[#1E2024] mt-1">
                {compiledPreview.summary.taxaAssiduidadeDiscente === null
                  ? '—'
                  : `${compiledPreview.summary.taxaAssiduidadeDiscente}%`}
              </div>
              <div className="text-[11px] text-[#6E6E73] mt-0.5">
                {compiledPreview.summary.totalTurmasAvaliadas} turma(s) avaliada(s)
              </div>
            </div>
          </div>

          {/* Secção I: Tabela Nominal de Faltas Docentes */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-[#1E2024]">
                I. Relação Nominal de Faltas do Pessoal Docente
              </h4>
              <span className="text-xs text-[#6E6E73] tabular-nums">
                {compiledPreview.teacherAbsenceRows.length} ocorrência(s)
              </span>
            </div>

            <div className="border border-[#E5E7EB] rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[#4B5563]">
                    <th className="py-2.5 px-3 font-semibold">Docente</th>
                    <th className="py-2.5 px-3 font-semibold">Turno</th>
                    <th className="py-2.5 px-3 font-semibold">Data</th>
                    <th className="py-2.5 px-3 font-semibold">Situação</th>
                    <th className="py-2.5 px-3 font-semibold">Justificativa / Observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEF]">
                  {compiledPreview.teacherAbsenceRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-5 px-3 text-center text-[#6E6E73]">
                        Nada a constar. Nenhuma falta docente registada neste mês — o relatório será
                        enviado com declaração oficial de assiduidade plena.
                      </td>
                    </tr>
                  ) : (
                    compiledPreview.teacherAbsenceRows.map((row, idx) => (
                      <tr key={`${row.teacherId}-${row.date}-${idx}`} className="hover:bg-[#FAFAFB]">
                        <td className="py-2.5 px-3 font-medium text-[#1E2024]">{row.teacherName}</td>
                        <td className="py-2.5 px-3 text-[#4B5563]">{row.shift}</td>
                        <td className="py-2.5 px-3 text-[#4B5563]">{formatDatePtShort(row.date)}</td>
                        <td className="py-2.5 px-3 font-semibold">
                          <span className={row.justified ? 'text-[#232529]' : 'text-[#f75142]'}>
                            {row.justified ? 'Justificada' : 'Injustificada'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[#4B5563] max-w-[260px] truncate" title={row.observacao}>
                          {row.observacao}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Secção II: Resumo Discente por Turma */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-[#1E2024]">
                II. Mapa Consolidado de Assiduidade Discente por Turma
              </h4>
              <span className="text-xs text-[#6E6E73] tabular-nums">
                {compiledPreview.studentTurmaSummaries.length} turma(s)
              </span>
            </div>

            <div className="border border-[#E5E7EB] rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[#4B5563]">
                    <th className="py-2.5 px-3 font-semibold">Turma / Classe</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Alunos Aval.</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Chamadas</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Presenças</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Faltas</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Taxa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEF]">
                  {compiledPreview.studentTurmaSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 px-3 text-center text-[#6E6E73]">
                        Sem chamadas discentes registadas para este período.
                      </td>
                    </tr>
                  ) : (
                    compiledPreview.studentTurmaSummaries.map((row) => (
                      <tr key={row.turma} className="hover:bg-[#FAFAFB]">
                        <td className="py-2.5 px-3 font-medium text-[#1E2024]">{row.turma}</td>
                        <td className="py-2.5 px-3 text-right text-[#4B5563]">{row.totalAlunosComRegisto}</td>
                        <td className="py-2.5 px-3 text-right text-[#4B5563]">{row.totalRegistos}</td>
                        <td className="py-2.5 px-3 text-right text-[#4B5563]">{row.presencas}</td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#1E2024]">{row.faltas}</td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#1E2024]">
                          {row.taxaAssiduidade === null ? '—' : `${row.taxaAssiduidade}%`}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Parecer / Observações da Direcção Escolar */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#1E2024]">
              III. Parecer e Observações da Direcção Escolar (incluído no PDF e enviado à DME)
            </label>
            <Textarea
              rows={3}
              value={directorObservations}
              onChange={(e) => setDirectorObservations(e.target.value)}
              disabled={!canManageAttendance}
              placeholder="Ex: As faltas docentes dos dias 12 e 14 encontram-se respaldadas por atestado médico arquivado na secretaria escolar..."
              className="w-full rounded-lg border border-[#D4D7DD] bg-white text-xs text-[#1E2024] placeholder:text-[#8E929B] p-3 focus-visible:ring-2 focus-visible:ring-[#232529]/15 resize-none"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {lastSubmitted && (
            <div className="p-3.5 rounded-lg border border-[#E8E8ED] bg-[#F3F5F8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#232529]">
                <span className="font-semibold">Envio confirmado · Protocolo {lastSubmitted.protocolo}</span>
                <span className="mx-1.5">·</span>
                <span>{lastSubmitted.periodLabel} já disponível no painel da Administração (DME).</span>
              </div>
              <button
                type="button"
                onClick={() => handleExportPdf(lastSubmitted)}
                disabled={Boolean(isExportingId)}
                className="h-8 px-3 rounded-md bg-[#232529] hover:bg-[#383B42] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar PDF Oficial
              </button>
            </div>
          )}

          {sentReports.length === 0 ? (
            <div className="py-12 px-4 text-center border border-[#E5E7EB] rounded-lg">
              <FileText className="w-8 h-8 text-[#9CA3AF] mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-[#1E2024]">Nenhum relatório enviado ainda</p>
              <p className="text-xs text-[#6E6E73] mt-1 max-w-md mx-auto">
                Compile o mapa mensal na aba &ldquo;Compilar e Enviar&rdquo; para reencaminhar o relatório
                oficial de faltas à Direcção Municipal da Educação.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('compose')}
                className="mt-4 h-9 px-4 rounded-lg bg-[#232529] text-white text-xs font-semibold cursor-pointer"
              >
                Compilar Primeiro Relatório
              </button>
            </div>
          ) : (
            <div className="border border-[#E5E7EB] rounded-lg divide-y divide-[#EFEFEF]">
              {sentReports.map((rep) => {
                const st = getStatusMeta(rep.status);
                const StatusIcon = st.Icon;
                return (
                  <div
                    key={rep.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAFAFB]"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#1E2024] tabular-nums">
                          {rep.protocolo}
                        </span>
                        <span className="text-[#9CA3AF]" aria-hidden="true">·</span>
                        <span className="font-semibold text-[#1E2024]">{rep.periodLabel}</span>
                        <span className="text-[#9CA3AF]" aria-hidden="true">·</span>
                        <span className={`inline-flex items-center gap-1 font-semibold ${st.colorClass}`}>
                          <StatusIcon className="w-3.5 h-3.5" />
                          {st.label}
                        </span>
                      </div>

                      <div className="text-xs text-[#6E6E73] tabular-nums">
                        Faltas Docentes: <strong className="text-[#1E2024]">{rep.summary.faltasDocentes}</strong>
                        <span className="mx-1.5">·</span>
                        Faltas Discentes: <strong className="text-[#1E2024]">{rep.summary.faltasDiscentes}</strong>
                        <span className="mx-1.5">·</span>
                        Enviado por {rep.submittedBy} em {formatDatePtShort(rep.submittedAt)}
                      </div>

                      {rep.dmeDespacho && (
                        <p className="text-xs text-[#374151] pt-1">
                          <span className="font-semibold text-[#1E2024]">Despacho DME:</span> {rep.dmeDespacho}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleExportPdf(rep)}
                      disabled={Boolean(isExportingId)}
                      className="h-9 px-3.5 rounded-lg border border-[#D4D7DD] bg-white hover:bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isExportingId === rep.id ? 'A gerar...' : 'PDF Oficial'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
