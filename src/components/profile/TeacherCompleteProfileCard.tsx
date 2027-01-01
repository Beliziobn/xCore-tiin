import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { VerifiedBadge } from '../ui/VerifiedBadge';
import { ModalShell } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { triggerHaptic } from '../../utils/haptics';
import {
  NativeActionButton,
  NativeActionButtons,
  NativeOutlinedInput,
  NativeOutlinedSelect,
} from '../mobile-native';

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

const PROFILE_WIZARD_STEPS: { step: 1 | 2 | 3; label: string; title: string }[] = [
  { step: 1, label: 'Dados Pessoais', title: 'Os seus dados pessoais' },
  { step: 2, label: 'Vínculo Docente', title: 'O seu vínculo docente' },
  { step: 3, label: 'Lecionação', title: 'Disciplinas e formação' },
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
        ? {
            ...rec,
            ...rec.registrationData,
            id: rec.id,
            userId: rec.userId || user.id,
            assignedTurmas: rec.assignedTurmas || rec.registrationData.assignedTurmas,
          }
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
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [stepDirection, setStepDirection] = useState<'forward' | 'back'>('forward');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const hasPendingEditsRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const bump = () => setRefreshTick((t) => t + 1);
    window.addEventListener('ucore-teachers-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      window.removeEventListener('ucore-teachers-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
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

  const updateFormField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    hasPendingEditsRef.current = true;
    setForm((p) => ({ ...p, [key]: value }));
  };

  const openModal = () => {
    triggerHaptic('selection');
    setFeedback(null);
    if (!hasPendingEditsRef.current) {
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
      setWizardStep(1);
      setStepDirection('forward');
    }
    setIsModalOpen(true);
  };

  if (!currentUser || currentUser.role !== 'professor') return null;
  if (compact && completeness.status === 'completa') return null;

  const handleNextStep = () => {
    setFeedback(null);
    if (wizardStep < 3) {
      triggerHaptic('selection');
      setStepDirection('forward');
      setWizardStep((prev) => (prev + 1) as 1 | 2 | 3);
    }
  };

  const handlePrevStep = () => {
    setFeedback(null);
    if (wizardStep > 1) {
      triggerHaptic('selection');
      setStepDirection('back');
      setWizardStep((prev) => (prev - 1) as 1 | 2 | 3);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wizardStep < 3) {
      handleNextStep();
      return;
    }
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
        numeroAgente: !lockAgentNo ? form.numeroAgente.trim().toUpperCase() || undefined : undefined,
        nivelAcademico: (form.nivelAcademico || undefined) as TeacherNivelAcademico | undefined,
        regimeTrabalho: !lockRegime
          ? ((form.regimeTrabalho || undefined) as TeacherRegimeTrabalho | undefined)
          : undefined,
        disciplinas: form.disciplinas.trim() || undefined,
        anosServico:
          typeof parsedYears === 'number' && Number.isFinite(parsedYears) ? parsedYears : undefined,
        morada: form.morada.trim() || undefined,
        temFormacaoPedagogica: form.temFormacaoPedagogica,
        temMagisterioCompleto: form.temMagisterioCompleto,
        temImneCompleto: form.temImneCompleto,
      };

      const merged = mergeTeacherRecords<TeacherRegistrationData>(dossier, incomingPatch, {
        mode: 'teacher_self_update',
        preserveAssignedTurmas: true,
      });

      const actorName =
        `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email;
      const nowTs = Date.now();
      const nowIso = new Date(nowTs).toISOString();
      const stampedMerged = { ...merged, _updatedAt: nowTs, updatedAt: nowIso };
      saveTeacher(stampedMerged, actorName, { skipRemoteSync: true });
      const cloudRes = await saveTeacherToFirestore(stampedMerged);
      if (!cloudRes.ok) {
        triggerHaptic('warning');
        setFeedback({
          type: 'err',
          text: cloudRes.error || 'Não foi possível confirmar a gravação da ficha na base de dados.',
        });
        return;
      }

      hasPendingEditsRef.current = false;
      const nextComp = computeTeacherProfileCompleteness(stampedMerged);
      setRefreshTick((t) => t + 1);
      onUpdated?.({ percent: nextComp.percent, status: nextComp.status });
      triggerHaptic('success');
      setFeedback({
        type: 'ok',
        text:
          nextComp.status === 'completa'
            ? 'Ficha docente guardada e marcada como completa.'
            : `Dados guardados com sucesso (${nextComp.percent}% preenchida).`,
      });
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setIsModalOpen(false);
        setWizardStep(1);
      }, 900);
    } catch {
      triggerHaptic('warning');
      setFeedback({
        type: 'err',
        text: 'Não foi possível guardar os dados da ficha docente. Tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const activeStepMeta = PROFILE_WIZARD_STEPS[wizardStep - 1];

  return (
    <>
      <section
        id={compact ? 'teacher-complete-profile-banner' : 'teacher-complete-profile-card'}
        className={`rounded-[24px] border border-[#E8E8ED] bg-[#FFFFFF] shadow-[var(--shadow-soft-card)] ${
          compact ? 'px-4 py-3.5 sm:px-5 sm:py-4' : 'p-4 sm:p-5'
        } flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <SigreIcon
              name={completeness.status === 'completa' ? 'check_circle' : 'assignment'}
              size={18}
              className="text-[#E05A4F] shrink-0"
            />
            <h3 className="text-[14px] font-semibold text-[#1E2024]">
              {completeness.status === 'completa'
                ? 'Ficha docente completa'
                : 'Complete a sua ficha docente'}
            </h3>
            <span className="text-[12px] font-semibold text-[#C94237] bg-[#FDECEB] px-2.5 py-0.5 rounded-full tabular-nums">
              {completeness.percent}%
            </span>
            {completeness.status === 'completa' && (
              <VerifiedBadge
                verified
                showLabel
                size={14}
                tooltip="Professor(a) verificado(a) — ficha completa"
              />
            )}
          </div>

          <div className="w-full h-1.5 rounded-full bg-[#F3F5F8] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#E05A4F] transition-all duration-300"
              style={{ width: `${Math.max(4, Math.min(100, completeness.percent))}%` }}
            />
          </div>

          {completeness.status === 'parcial' ? (
            <p className="text-[12px] text-[#6E6E73]">
              Em falta:{' '}
              {completeness.missingFields
                .slice(0, 4)
                .map((f) => f.label)
                .join(', ')}
              {completeness.missingFields.length > 4
                ? ` (+${completeness.missingFields.length - 4})`
                : ''}
              . 3 passos rápidos para concluir.
            </p>
          ) : (
            <p className="text-[12px] text-[#6E6E73]">
              Todos os dados essenciais estão registados — conta verificada no sistema.
            </p>
          )}
        </div>

        <NativeActionButton
          type="button"
          onClick={openModal}
          variant={completeness.status === 'completa' ? 'tonal' : 'primary'}
          className="shrink-0"
        >
          {completeness.status === 'completa' ? 'Actualizar dados' : 'Completar ficha'}
        </NativeActionButton>
      </section>

      <ModalShell
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Completar ficha docente"
        subtitle={`Passo ${wizardStep} de 3 · ${activeStepMeta.label}`}
        icon="badge"
        maxWidthClass="max-w-xl"
        zIndexClass="z-[70]"
        bodyClassName="p-0 overflow-y-auto flex-1"
        footer={
          <NativeActionButtons direction="row" className="justify-between w-full">
            <NativeActionButton
              type="button"
              variant="outlined"
              onClick={wizardStep === 1 ? () => setIsModalOpen(false) : handlePrevStep}
            >
              {wizardStep === 1 ? 'Cancelar' : 'Voltar'}
            </NativeActionButton>

            {wizardStep < 3 ? (
              <NativeActionButton
                type="button"
                variant="primary"
                onClick={handleNextStep}
              >
                Continuar
              </NativeActionButton>
            ) : (
              <NativeActionButton
                type="submit"
                form="teacher-complete-profile-form"
                variant="primary"
                busy={isSaving}
                busyLabel="A guardar..."
                icon="save"
              >
                Concluir perfil
              </NativeActionButton>
            )}
          </NativeActionButtons>
        }
      >
        {/* Top thin continuous progress bar */}
        <div
          className="w-full h-1 bg-[#E8E8ED] overflow-hidden"
          role="progressbar"
          aria-valuenow={wizardStep}
          aria-valuemin={1}
          aria-valuemax={3}
        >
          <div
            className="h-full bg-[#E05A4F] origin-left transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${wizardStep / 3})` }}
          />
        </div>

        <form
          id="teacher-complete-profile-form"
          onSubmit={handleSave}
          className="p-5 sm:p-6 space-y-5"
        >
          {(lockRegime || lockAgentNo) && wizardStep === 2 && (
            <div className="flex items-start gap-2.5 rounded-[14px] bg-[#F3F5F8] px-3.5 py-3 text-[12px] text-[#6E6E73]">
              <SigreIcon name="lock" size={16} className="text-[#6E6E73] shrink-0 mt-0.5" />
              <span>
                Campos institucionais já homologados pela Direcção (escola, regime ou n.º de agente) estão protegidos contra alteração directa.
              </span>
            </div>
          )}

          {/* PASSO 1 — DADOS PESSOAIS */}
          {wizardStep === 1 && (
            <div
              key="teacher-profile-step-1"
              data-teacher-profile-step="1"
              className={`space-y-4 ${
                stepDirection === 'back' ? 'sigre-step-enter-back' : 'sigre-step-enter'
              }`}
            >
              <div>
                <h3 className="text-[17px] font-semibold text-[#1E2024] tracking-[-0.015em]">
                  {activeStepMeta.title}
                </h3>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  Identificação pessoal, data de nascimento, contacto e residência.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                <NativeOutlinedSelect
                  label="Sexo"
                  value={form.sexo}
                  onChange={(e) => updateFormField('sexo', e.target.value as any)}
                  placeholderOption="Seleccionar..."
                  options={[
                    { value: 'Masculino', label: 'Masculino' },
                    { value: 'Feminino', label: 'Feminino' },
                  ]}
                />

                <div>
                  <label className="block text-[12px] font-medium text-[#6E6E73] mb-1.5">
                    Data de nascimento
                  </label>
                  <SigreDatePicker
                    value={form.dataNascimento}
                    onChange={(val) => updateFormField('dataNascimento', val)}
                    aria-label="Data de nascimento"
                  />
                </div>

                <div className="sm:col-span-2">
                  <NativeOutlinedInput
                    label="Telefone"
                    type="tel"
                    placeholder="9XX XXX XXX"
                    value={form.telefone}
                    onChange={(e) => updateFormField('telefone', e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-medium text-[#6E6E73] mb-1.5">
                    Morada de residência (Bairro)
                  </label>
                  <SigreLocationSelect
                    kind="bairro"
                    province="Malanje"
                    municipality="Quêssua"
                    value={form.morada}
                    onChange={(val) => updateFormField('morada', val)}
                    aria-label="Morada ou Bairro de residência"
                  />
                </div>
              </div>
            </div>
          )}

          {/* PASSO 2 — VÍNCULO DOCENTE */}
          {wizardStep === 2 && (
            <div
              key="teacher-profile-step-2"
              data-teacher-profile-step="2"
              className={`space-y-4 ${
                stepDirection === 'back' ? 'sigre-step-enter-back' : 'sigre-step-enter'
              }`}
            >
              <div>
                <h3 className="text-[17px] font-semibold text-[#1E2024] tracking-[-0.015em]">
                  {activeStepMeta.title}
                </h3>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  Registo de agente, tempo de serviço e grau académico.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <NativeOutlinedInput
                  label="Número de agente"
                  type="text"
                  placeholder="Ex.: AG12345"
                  disabled={lockAgentNo}
                  value={form.numeroAgente}
                  onChange={(e) => updateFormField('numeroAgente', e.target.value)}
                />

                <NativeOutlinedInput
                  label="Anos de serviço"
                  type="number"
                  min={0}
                  max={60}
                  placeholder="Ex.: 5"
                  value={form.anosServico}
                  onChange={(e) => updateFormField('anosServico', e.target.value)}
                />

                <NativeOutlinedSelect
                  label="Regime de trabalho"
                  disabled={lockRegime}
                  value={form.regimeTrabalho}
                  onChange={(e) => updateFormField('regimeTrabalho', e.target.value as any)}
                  placeholderOption="Seleccionar..."
                  options={REGIME_OPTIONS.map((opt) => ({ value: opt, label: opt }))}
                />

                <NativeOutlinedSelect
                  label="Nível académico"
                  value={form.nivelAcademico}
                  onChange={(e) => updateFormField('nivelAcademico', e.target.value as any)}
                  placeholderOption="Seleccionar..."
                  options={NIVEL_OPTIONS.map((opt) => ({ value: opt, label: opt }))}
                />
              </div>
            </div>
          )}

          {/* PASSO 3 — LECIONAÇÃO */}
          {wizardStep === 3 && (
            <div
              key="teacher-profile-step-3"
              data-teacher-profile-step="3"
              className={`space-y-4 ${
                stepDirection === 'back' ? 'sigre-step-enter-back' : 'sigre-step-enter'
              }`}
            >
              <div>
                <h3 className="text-[17px] font-semibold text-[#1E2024] tracking-[-0.015em]">
                  {activeStepMeta.title}
                </h3>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  Área de leccionação e habilitações pedagógicas.
                </p>
              </div>

              <NativeOutlinedInput
                label="Disciplinas / área de leccionação"
                type="text"
                placeholder="Ex.: Matemática, Língua Portuguesa"
                value={form.disciplinas}
                onChange={(e) => updateFormField('disciplinas', e.target.value)}
              />

              <div className="rounded-[14px] bg-[#F3F5F8] p-3.5 space-y-2.5 border border-[#E8E8ED]">
                <p className="text-[12px] font-semibold text-[#1E2024]">Formação pedagógica</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <SigreCheckbox
                    checked={form.temFormacaoPedagogica}
                    onChange={(checked) => {
                      triggerHaptic('selection');
                      updateFormField('temFormacaoPedagogica', checked);
                    }}
                    label="Tem formação pedagógica"
                    containerClassName="bg-[#FFFFFF] py-2 px-3 rounded-[12px]"
                  />
                  <SigreCheckbox
                    checked={form.temMagisterioCompleto}
                    onChange={(checked) => {
                      triggerHaptic('selection');
                      updateFormField('temMagisterioCompleto', checked);
                    }}
                    label="Magistério completo"
                    containerClassName="bg-[#FFFFFF] py-2 px-3 rounded-[12px]"
                  />
                  <SigreCheckbox
                    checked={form.temImneCompleto}
                    onChange={(checked) => {
                      triggerHaptic('selection');
                      updateFormField('temImneCompleto', checked);
                    }}
                    label="IMNE completo"
                    containerClassName="bg-[#FFFFFF] py-2 px-3 rounded-[12px]"
                  />
                </div>
              </div>
            </div>
          )}

          {feedback && (
            <p
              className={`text-[13px] font-medium px-3.5 py-2.5 rounded-[14px] ${
                feedback.type === 'ok'
                  ? 'bg-[#F3F5F8] text-[#1E2024]'
                  : 'bg-[#FDECEB] text-[#C94237]'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </form>
      </ModalShell>
    </>
  );
};
