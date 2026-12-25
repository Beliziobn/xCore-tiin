import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Lock, X } from 'lucide-react';
import type {
  TeacherNivelAcademico,
  TeacherRegimeTrabalho,
  TeacherRegistrationData,
  UserAccount,
} from '../../types';
import {
  computeTeacherProfileCompleteness,
  findMatchingTeacherRecord,
  mergeTeacherRecords,
  type TeacherCompletenessResult,
} from '../../utils/teacherIdentity';
import { saveTeacher } from '../../utils/teacherStorage';
import { saveTeacherToFirestore } from '../../utils/firestoreSync';

interface TeacherCompleteProfileCardProps {
  currentUser?: UserAccount | null;
  compact?: boolean;
  onUpdated?: (summary: { percent: number; status: 'parcial' | 'completa' }) => void;
}

const NIVEL_OPTIONS: TeacherNivelAcademico[] = [
  'Até à 6.ª classe',
  '7.ª a 8.ª classe',
  '9.ª a 10.ª classe',
  '11.ª a 12.ª classe',
  'Bacharelato',
  'Licenciado',
  'Pós-licenciado (mestrado / doutoramento)',
  'Outro',
];

const REGIME_OPTIONS: TeacherRegimeTrabalho[] = [
  'Efectivo',
  'Contratado',
  'Voluntário',
  'Colaborador',
  'Outro',
];

function readArraySafe(key: string): any[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function locateTeacherDossier(user?: UserAccount | null): any | null {
  if (!user) return null;
  const candidate = {
    id: user.id,
    userId: user.id,
    biNif: user.biNumber,
    email: user.email,
  };
  for (const key of [
    'ucore_registered_teachers_v2',
    'ucore_admin_teachers',
    'ucore_director_teachers_v1',
  ]) {
    const list = readArraySafe(key);
    const match = findMatchingTeacherRecord(list, candidate);
    if (match?.match) {
      const rec = match.match;
      return rec.registrationData && typeof rec.registrationData === 'object'
        ? { ...rec, ...rec.registrationData, id: rec.id, userId: rec.userId || user.id, assignedTurmas: rec.assignedTurmas || rec.registrationData.assignedTurmas }
        : rec;
    }
  }
  return {
    id: user.id,
    userId: user.id,
    hasAccount: true,
    nomeCompleto: `${user.firstName || ''} ${user.lastName || ''}`.trim(),
    biNif: user.biNumber || '',
    telefone: user.phone || '',
    email: user.email || '',
    escolaId: user.schoolId || '',
    nomeEscola: user.schoolName || '',
    disciplinas: user.subject || '',
  };
}

export const TeacherCompleteProfileCard: React.FC<TeacherCompleteProfileCardProps> = ({
  currentUser,
  compact = false,
  onUpdated,
}) => {
  const [refreshTick, setRefreshTick] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const bump = () => setRefreshTick((t) => t + 1);
    window.addEventListener('ucore-teachers-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      window.removeEventListener('ucore-teachers-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
    };
  }, []);

  const dossier = useMemo(() => locateTeacherDossier(currentUser), [currentUser, refreshTick]);

  const completeness: TeacherCompletenessResult = useMemo(
    () => computeTeacherProfileCompleteness(dossier || {}),
    [dossier]
  );

  const [form, setForm] = useState({
    sexo: '' as '' | 'Masculino' | 'Feminino',
    dataNascimento: '',
    telefone: '',
    numeroAgente: '',
    nivelAcademico: '' as '' | TeacherNivelAcademico,
    regimeTrabalho: '' as '' | TeacherRegimeTrabalho,
    disciplinas: '',
    anosServico: '',
    morada: '',
    temFormacaoPedagogica: false,
    temMagisterioCompleto: false,
    temImneCompleto: false,
  });

  const lockRegime = Boolean(dossier?.regimeTrabalho && String(dossier.regimeTrabalho).trim());
  const lockAgentNo = Boolean(dossier?.numeroAgente && String(dossier.numeroAgente).trim());

  const openModal = () => {
    const d = dossier || {};
    setForm({
      sexo: d.sexo === 'Feminino' || d.sexo === 'Masculino' ? d.sexo : '',
      dataNascimento: d.dataNascimento || '',
      telefone: d.telefone || d.phone || currentUser?.phone || '',
      numeroAgente: d.numeroAgente || d.agentNumber || '',
      nivelAcademico: d.nivelAcademico || '',
      regimeTrabalho: d.regimeTrabalho || '',
      disciplinas: d.disciplinas || d.subject || currentUser?.subject || '',
      anosServico:
        typeof d.anosServico === 'number' && Number.isFinite(d.anosServico)
          ? String(d.anosServico)
          : '',
      morada: d.morada || '',
      temFormacaoPedagogica: Boolean(d.temFormacaoPedagogica),
      temMagisterioCompleto: Boolean(d.temMagisterioCompleto),
      temImneCompleto: Boolean(d.temImneCompleto),
    });
    setFeedback(null);
    setIsModalOpen(true);
  };

  if (!currentUser || currentUser.role !== 'professor') return null;
  if (compact && completeness.status === 'completa') return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    setIsSaving(true);
    setFeedback(null);

    try {
      const parsedYears =
        form.anosServico.trim() === ''
          ? undefined
          : Math.max(0, Math.min(60, Math.floor(Number(form.anosServico))));

      const incomingPatch: Partial<TeacherRegistrationData> = {
        id: dossier.id || currentUser.id,
        userId: currentUser.id,
        hasAccount: true,
        email: currentUser.email || dossier.email,
        telefone: form.telefone.trim() || undefined,
        sexo: form.sexo || undefined,
        dataNascimento: form.dataNascimento.trim() || undefined,
        numeroAgente: !lockAgentNo ? (form.numeroAgente.trim().toUpperCase() || undefined) : undefined,
        nivelAcademico: (form.nivelAcademico || undefined) as TeacherNivelAcademico | undefined,
        regimeTrabalho: !lockRegime
          ? ((form.regimeTrabalho || undefined) as TeacherRegimeTrabalho | undefined)
          : undefined,
        disciplinas: form.disciplinas.trim() || undefined,
        anosServico: typeof parsedYears === 'number' && Number.isFinite(parsedYears) ? parsedYears : undefined,
        morada: form.morada.trim() || undefined,
        temFormacaoPedagogica: form.temFormacaoPedagogica,
        temMagisterioCompleto: form.temMagisterioCompleto,
        temImneCompleto: form.temImneCompleto,
      };

      const merged = mergeTeacherRecords<TeacherRegistrationData>(dossier, incomingPatch, {
        mode: 'teacher_self_update',
        preserveAssignedTurmas: true,
      });

      const actorName = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email;
      saveTeacher(merged, actorName);
      void saveTeacherToFirestore(merged).catch(() => {});

      const nextComp = computeTeacherProfileCompleteness(merged);
      setRefreshTick((t) => t + 1);
      onUpdated?.({ percent: nextComp.percent, status: nextComp.status });
      setFeedback({
        type: 'ok',
        text:
          nextComp.status === 'completa'
            ? 'Ficha docente guardada e marcada como completa.'
            : `Dados guardados com sucesso (${nextComp.percent}% preenchida).`,
      });
      setTimeout(() => {
        setIsModalOpen(false);
      }, 900);
    } catch {
      setFeedback({
        type: 'err',
        text: 'Não foi possível guardar os dados da ficha docente. Tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <section
        id={compact ? 'teacher-complete-profile-banner' : 'teacher-complete-profile-card'}
        className={`rounded-[20px] border border-[#E8E8ED] bg-white ${
          compact ? 'px-4 py-3.5 sm:px-5 sm:py-4' : 'p-4 sm:p-5'
        } flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {completeness.status === 'completa' ? (
              <CheckCircle2 className="w-4 h-4 text-[#f75142] shrink-0" />
            ) : (
              <ClipboardList className="w-4 h-4 text-[#f75142] shrink-0" />
            )}
            <h3 className="text-sm font-semibold text-[#232529]">
              {completeness.status === 'completa'
                ? 'Ficha docente completa'
                : 'Complete a sua ficha docente'}
            </h3>
            <span className="text-xs font-semibold text-[#f75142] tabular-nums">
              {completeness.percent}%
            </span>
          </div>

          <div className="w-full h-2 rounded-full bg-[#F2F2F7] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#f75142] transition-all duration-300"
              style={{ width: `${Math.max(4, Math.min(100, completeness.percent))}%` }}
            />
          </div>

          {completeness.status === 'parcial' ? (
            <p className="text-xs text-[#6E6E73]">
              Em falta:{' '}
              {completeness.missingFields
                .slice(0, 4)
                .map((f) => f.label)
                .join(', ')}
              {completeness.missingFields.length > 4
                ? ` (+${completeness.missingFields.length - 4})`
                : ''}
              . Os dados actualizam a sua ficha oficial sem criar duplicados.
            </p>
          ) : (
            <p className="text-xs text-[#6E6E73]">
              Todos os dados essenciais estão registados na sua ficha oficial.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={openModal}
          className={`shrink-0 px-4 py-2.5 rounded-[12px] text-xs font-semibold transition-all cursor-pointer ${
            completeness.status === 'completa'
              ? 'bg-[#F2F2F7] text-[#232529] border border-[#E8E8ED] hover:bg-[#E8E8ED]'
              : 'bg-[#f75142] text-white hover:brightness-95 active:scale-[0.97]'
          }`}
        >
          {completeness.status === 'completa' ? 'Actualizar dados' : 'Completar ficha'}
        </button>
      </section>

      {isModalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#232529]/45 p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="teacher-complete-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[24px] bg-white border border-[#E8E8ED]">
            <header className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-white border-b border-[#E8E8ED]">
              <div className="min-w-0">
                <h2
                  id="teacher-complete-modal-title"
                  className="text-base font-bold text-[#232529]"
                >
                  Completar ficha docente
                </h2>
                <p className="text-xs text-[#6E6E73]">
                  Actualize os seus dados na ficha oficial ({completeness.percent}% preenchida).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-full text-[#6E6E73] hover:bg-[#F2F2F7] cursor-pointer"
                aria-label="Fechar janela"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              {(lockRegime || lockAgentNo) && (
                <div className="flex items-start gap-2 rounded-[14px] bg-[#FBFBFD] border border-[#E8E8ED] px-3.5 py-2.5 text-xs text-[#6E6E73]">
                  <Lock className="w-3.5 h-3.5 text-[#6E6E73] shrink-0 mt-0.5" />
                  <span>
                    Campos institucionais já homologados pela Direcção (escola, regime ou nº de agente) estão protegidos contra alteração directa.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">Sexo</label>
                  <select
                    value={form.sexo}
                    onChange={(e) => setForm((p) => ({ ...p, sexo: e.target.value as any }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  >
                    <option value="">Seleccionar...</option>
                    <option value="Masculino">Masculino</option>
                    <option value="Feminino">Feminino</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Data de nascimento
                  </label>
                  <input
                    type="date"
                    value={form.dataNascimento}
                    onChange={(e) => setForm((p) => ({ ...p, dataNascimento: e.target.value }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Telefone
                  </label>
                  <input
                    type="tel"
                    placeholder="9XX XXX XXX"
                    value={form.telefone}
                    onChange={(e) => setForm((p) => ({ ...p, telefone: e.target.value }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Número de agente
                  </label>
                  <input
                    type="text"
                    placeholder="Ex.: AG12345"
                    disabled={lockAgentNo}
                    value={form.numeroAgente}
                    onChange={(e) => setForm((p) => ({ ...p, numeroAgente: e.target.value }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529] disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Nível académico
                  </label>
                  <select
                    value={form.nivelAcademico}
                    onChange={(e) => setForm((p) => ({ ...p, nivelAcademico: e.target.value as any }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  >
                    <option value="">Seleccionar...</option>
                    {NIVEL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Regime de trabalho
                  </label>
                  <select
                    disabled={lockRegime}
                    value={form.regimeTrabalho}
                    onChange={(e) => setForm((p) => ({ ...p, regimeTrabalho: e.target.value as any }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529] disabled:opacity-60"
                  >
                    <option value="">Seleccionar...</option>
                    {REGIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Disciplinas / área de leccionação
                  </label>
                  <input
                    type="text"
                    placeholder="Ex.: Matemática, Língua Portuguesa"
                    value={form.disciplinas}
                    onChange={(e) => setForm((p) => ({ ...p, disciplinas: e.target.value }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Anos de serviço
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    placeholder="Ex.: 5"
                    value={form.anosServico}
                    onChange={(e) => setForm((p) => ({ ...p, anosServico: e.target.value }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Morada de residência
                  </label>
                  <input
                    type="text"
                    placeholder="Bairro / zona de residência"
                    value={form.morada}
                    onChange={(e) => setForm((p) => ({ ...p, morada: e.target.value }))}
                    className="w-full h-10 rounded-[12px] border border-[#E8E8ED] bg-[#FBFBFD] px-3 text-sm text-[#232529]"
                  />
                </div>
              </div>

              <div className="rounded-[14px] border border-[#E8E8ED] bg-[#FBFBFD] p-3.5 space-y-2">
                <p className="text-xs font-semibold text-[#383B42]">Formação pedagógica</p>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#383B42]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.temFormacaoPedagogica}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, temFormacaoPedagogica: e.target.checked }))
                      }
                      className="accent-[#f75142]"
                    />
                    Tem formação pedagógica
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.temMagisterioCompleto}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, temMagisterioCompleto: e.target.checked }))
                      }
                      className="accent-[#f75142]"
                    />
                    Magistério completo
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.temImneCompleto}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, temImneCompleto: e.target.checked }))
                      }
                      className="accent-[#f75142]"
                    />
                    IMNE completo
                  </label>
                </div>
              </div>

              {feedback && (
                <p
                  className={`text-xs font-medium px-3.5 py-2.5 rounded-[12px] ${
                    feedback.type === 'ok'
                      ? 'bg-[#F2F2F7] text-[#232529]'
                      : 'bg-[#f75142]/10 text-[#f75142]'
                  }`}
                >
                  {feedback.text}
                </p>
              )}

              <footer className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E8E8ED]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-[12px] bg-[#F2F2F7] text-[#232529] text-xs font-semibold hover:bg-[#E8E8ED] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-[12px] bg-[#f75142] text-white text-xs font-semibold hover:brightness-95 active:scale-[0.97] transition-all cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? 'A guardar...' : 'Guardar ficha'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
