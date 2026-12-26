import React, { useEffect, useState } from 'react';
import type { TeacherRegistrationData } from '../../types';
import { getSubdirectorRoleProfile } from '../../utils/teacherStorage';
import { supabaseGetDoc } from '../../utils/supabaseSync';
import {
  ModalShell,
  SoftCard,
  SoftTabs,
  StatusPill,
  ActionProgressButton,
  type SoftTabItem,
} from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { VerifiedBadge } from '../ui/VerifiedBadge';
import { formatAngolaPhoneDisplay, formatDateTimeNoSeconds } from '../ui/ValidatedField';

interface TeacherDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacher: TeacherRegistrationData | null;
  onEdit: (teacher: TeacherRegistrationData) => void;
}

type TeacherDetailTab = 'ficha' | 'auditoria';

function normalizeSchoolNamePTAO(name?: string | null): string {
  if (!name) return '';
  return String(name)
    .replace(/\bN[º°]\s*/g, 'N.º ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeNaturezaPTAO(natureza?: string | null): string {
  if (!natureza) return '';
  const lower = String(natureza).trim().toLowerCase();
  if (lower.includes('comparticipada') || lower.includes('público-privada') || lower.includes('publico-privada')) {
    return 'Público-Privada';
  }
  if (lower.includes('privada')) return 'Privada';
  return 'Pública';
}

function formatDatePTAO(raw?: string | null): string {
  if (!raw) return '';
  const match = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return String(raw).trim();
}

function normalizeStatusPTAO(raw?: string | null): string {
  if (!raw) return 'Activo';
  const trimmed = String(raw).trim();
  if (/^ativo$/i.test(trimmed)) return 'Activo';
  if (/^inativo$/i.test(trimmed)) return 'Inactivo';
  return trimmed;
}

function computeLivePedagogicalSummary(teacher: TeacherRegistrationData): string {
  if (!teacher.temFormacaoPedagogica) {
    return 'Sem formação pedagógica';
  }
  if (teacher.temMagisterioCompleto && teacher.temImneCompleto) {
    return 'Com Magistério e IMNE completo';
  }
  if (teacher.temMagisterioCompleto) {
    return 'Com Magistério completo';
  }
  if (teacher.temImneCompleto) {
    return 'Com IMNE completo';
  }
  if (teacher.temOutraFormacaoPedagogica) {
    return 'Com outra formação pedagógica';
  }
  return 'Com formação pedagógica';
}

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface DetailFieldProps {
  label: string;
  value?: React.ReactNode;
  mono?: boolean;
  className?: string;
}

const DetailField: React.FC<DetailFieldProps> = ({ label, value, mono = false, className = '' }) => (
  <div className={`min-w-0 text-left ${className}`.trim()}>
    <span className="block text-[12px] font-medium text-[#6E6E73] leading-snug">{label}</span>
    <div
      className={`mt-1 text-[14px] text-[#232529] leading-snug break-words ${
        mono ? 'font-mono font-medium' : 'font-normal'
      }`}
    >
      {value}
    </div>
  </div>
);

export const TeacherDetailModal: React.FC<TeacherDetailModalProps> = ({
  isOpen,
  onClose,
  teacher,
  onEdit,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<TeacherDetailTab>('ficha');
  const [hydratedTeacher, setHydratedTeacher] = useState<TeacherRegistrationData | null>(null);
  const [isHydrating, setIsHydrating] = useState(false);

  useEffect(() => {
    setHydratedTeacher(null);
    setActiveSubTab('ficha');
    if (!isOpen || !teacher?.id) return;
    if (teacher.documentosAnexos?.length && teacher.historicoAlteracoes?.length) return;

    let cancelled = false;
    setIsHydrating(true);
    supabaseGetDoc<TeacherRegistrationData>('teachers', teacher.id)
      .then((remote) => {
        if (!cancelled && remote) {
          setHydratedTeacher({ ...teacher, ...remote });
        }
      })
      .finally(() => {
        if (!cancelled) setIsHydrating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, teacher]);

  if (!isOpen || !teacher) return null;

  const current = hydratedTeacher || teacher;
  const fullName = current.nomeCompleto || 'Docente';
  const schoolName = normalizeSchoolNamePTAO(current.nomeEscola);
  const natureza = normalizeNaturezaPTAO(current.naturezaEscola);
  const phoneFormatted = formatAngolaPhoneDisplay(current.telefone);
  const birthDateFormatted = formatDatePTAO(current.dataNascimento);
  const statusLabel = normalizeStatusPTAO(current.status);
  const statusTone = statusLabel.toLowerCase().includes('pend') ? 'warning' : 'neutral';
  const pedagogicalSummary = computeLivePedagogicalSummary(current);
  const roleProfile = getSubdirectorRoleProfile(current);
  const registeredAt = current.criadoEm ? formatDateTimeNoSeconds(current.criadoEm) : '';

  const activeFormations = [
    current.temMagisterioCompleto && 'Magistério Completo',
    current.temImneCompleto && 'IMNE Completo',
    current.temOutraFormacaoPedagogica &&
      (current.outraFormacaoPedagogicaDesc?.trim() || 'Outra Formação Pedagógica'),
  ].filter(Boolean) as string[];

  const disciplineTags = roleProfile.isNonTeaching
    ? []
    : String(current.disciplinas || '')
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

  const shiftTags = (current.turnos || []).filter(Boolean);
  const auditLogs = current.historicoAlteracoes || [];

  const tabs: ReadonlyArray<SoftTabItem<TeacherDetailTab>> = [
    { id: 'ficha', label: 'Ficha', icon: 'person' },
    { id: 'auditoria', label: 'Auditoria', icon: 'history', badge: auditLogs.length },
  ];

  const funcaoLabel =
    current.funcaoCategoria === 'Outro'
      ? current.funcaoCategoriaOutro?.trim() || 'Outro'
      : current.funcaoCategoria;

  const nivelAcademicoLabel =
    current.nivelAcademico === 'Outro'
      ? current.nivelAcademicoOutro?.trim() || 'Outro'
      : current.nivelAcademico;

  const tipoInstituicaoLabel =
    current.tipoInstituicao === 'Outro'
      ? current.tipoInstituicaoOutro?.trim() || 'Outro'
      : current.tipoInstituicao;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className="truncate">{fullName}</span>
          <VerifiedBadge
            entity={current}
            category={roleProfile.isNonTeaching ? 'subdirector' : 'teacher_complete'}
            size={18}
          />
        </span>
      }
      subtitle={current.biNif ? <span className="font-mono">{current.biNif}</span> : undefined}
      icon="person"
      size="md"
      headerRight={<StatusPill tone={statusTone}>{statusLabel}</StatusPill>}
      footer={
        <>
          <div className="text-[12px] text-[#6E6E73]">
            {registeredAt && (
              <span>
                Registado em <span className="font-mono text-[#383B42]">{registeredAt}</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5 ml-auto">
            <ActionProgressButton
              variant="secondary"
              icon="print"
              busyLabel="A preparar..."
              onClick={async () => {
                window.print();
              }}
            >
              Imprimir Ficha
            </ActionProgressButton>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(current);
              }}
              className="h-10 px-5 rounded-full bg-[#f75142] text-white text-[13.5px] font-semibold hover:brightness-95 active:scale-[0.98] transition-all inline-flex items-center gap-2 cursor-pointer"
            >
              <SigreIcon name="edit" size={16} />
              <span>Editar</span>
            </button>
          </div>
        </>
      }
    >
      <div className="space-y-5">
        {/* Top Identity & KPI Strip */}
        <SoftCard variant="inset" padding="md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center text-[15px] font-bold shrink-0">
                {getInitials(fullName)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-white text-[#383B42] ring-1 ring-[#E8E8ED]">
                    {pedagogicalSummary}
                  </span>
                  {funcaoLabel && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[#F2F2F7] text-[#383B42]">
                      {funcaoLabel}
                    </span>
                  )}
                </div>
                {schoolName && (
                  <p className="text-[13px] text-[#6E6E73] mt-1.5 truncate">
                    {schoolName}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 sm:gap-5 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#E8E8ED] shrink-0">
              <div className="text-left sm:text-right">
                <span className="block text-[11.5px] font-medium text-[#6E6E73]">Serviço</span>
                <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                  {typeof current.anosServico === 'number' ? `${current.anosServico} anos` : '—'}
                </span>
              </div>
              <div className="text-left sm:text-right">
                <span className="block text-[11.5px] font-medium text-[#6E6E73]">Turmas</span>
                <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                  {roleProfile.isNonTeaching ? '0' : current.numeroTurmas ?? 0}
                </span>
              </div>
              <div className="text-left sm:text-right">
                <span className="block text-[11.5px] font-medium text-[#6E6E73]">Alunos</span>
                <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                  {roleProfile.isNonTeaching ? '0' : current.numeroAlunosAproximado ?? 0}
                </span>
              </div>
            </div>
          </div>
        </SoftCard>

        <SoftTabs items={tabs} activeId={activeSubTab} onChange={setActiveSubTab} />

        {isHydrating && (
          <div className="h-2 w-28 rounded-full bg-[#F2F2F7] animate-pulse" aria-hidden="true" />
        )}

        {activeSubTab === 'ficha' ? (
          <div className="space-y-4">
            {/* Identificação */}
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Identificação</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField label="Nome Completo" value={fullName} className="sm:col-span-2" />
                {current.biNif && <DetailField label="N.º de B.I. / NIF" value={current.biNif} mono />}
                {current.numeroAgente && (
                  <DetailField label="N.º de Agente" value={current.numeroAgente} mono />
                )}
                {current.sexo && <DetailField label="Sexo" value={current.sexo} />}
                {birthDateFormatted && (
                  <DetailField label="Data de Nascimento" value={birthDateFormatted} mono />
                )}
                {current.faixaEtaria && <DetailField label="Faixa Etária" value={current.faixaEtaria} />}
                {phoneFormatted && <DetailField label="Telefone" value={phoneFormatted} mono />}
                {current.email && <DetailField label="E-mail" value={current.email} />}
                {(current.morada || current.municipioResidencia || current.provinciaResidencia) && (
                  <DetailField
                    label="Residência"
                    value={[current.morada, current.municipioResidencia, current.provinciaResidencia]
                      .filter(Boolean)
                      .join(', ')}
                    className="sm:col-span-2 lg:col-span-3"
                  />
                )}
              </div>
            </SoftCard>

            {/* Escola e Situação Profissional */}
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Escola e Exercício</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                {schoolName && (
                  <DetailField label="Escola" value={schoolName} className="sm:col-span-2" />
                )}
                {current.codigoEscola && (
                  <DetailField label="Código da Escola" value={current.codigoEscola} mono />
                )}
                {natureza && <DetailField label="Natureza" value={natureza} />}
                {tipoInstituicaoLabel && (
                  <DetailField label="Tipo de Instituição" value={tipoInstituicaoLabel} />
                )}
                {(current.municipioEscola || current.provinciaEscola) && (
                  <DetailField
                    label="Localização da Escola"
                    value={[current.municipioEscola, current.provinciaEscola].filter(Boolean).join(', ')}
                  />
                )}
                {funcaoLabel && <DetailField label="Função / Categoria" value={funcaoLabel} />}
                {current.regimeTrabalho && (
                  <DetailField label="Regime de Trabalho" value={current.regimeTrabalho} />
                )}
                {typeof current.anosServico === 'number' && (
                  <DetailField label="Anos de Serviço" value={`${current.anosServico} anos`} mono />
                )}
                {roleProfile.isNonTeaching && (
                  <DetailField
                    label="Área de Actuação"
                    value={`${roleProfile.areaAtuacao} (${roleProfile.gabinete})`}
                    className="sm:col-span-2"
                  />
                )}
              </div>

              {current.niveisLecciona && current.niveisLecciona.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Níveis de Ensino
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {current.niveisLecciona.map((n, idx) => (
                      <span
                        key={`${n?.id || idx}`}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]"
                      >
                        {n?.nome || 'Ensino Primário'}
                        {n?.detalhe ? ` (${n.detalhe})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {disciplineTags.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Disciplinas
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {disciplineTags.map((disc) => (
                      <span
                        key={disc}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#f75142]/10 text-[#f75142]"
                      >
                        {disc}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {shiftTags.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">Turnos</span>
                  <div className="flex flex-wrap gap-2">
                    {shiftTags.map((turno) => (
                      <span
                        key={turno}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]"
                      >
                        {turno}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </SoftCard>

            {/* Formação e Documentação */}
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">
                Formação Académica e Pedagógica
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField label="Classificação Pedagógica" value={pedagogicalSummary} />
                {nivelAcademicoLabel && (
                  <DetailField label="Nível Académico" value={nivelAcademicoLabel} />
                )}
                <DetailField
                  label="Validação de Habilitações"
                  value={current.possuiValidacaoHabilitacoes ? 'Validada' : 'Pendente'}
                />
              </div>

              {activeFormations.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Capacitações Concluídas
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {activeFormations.map((label) => (
                      <span
                        key={label}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {current.documentosAnexos && current.documentosAnexos.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Documentos Anexos
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {current.documentosAnexos.map((doc) => (
                      <span
                        key={doc.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#232529]"
                      >
                        <SigreIcon name="description" size={14} className="text-[#f75142]" />
                        <span>{doc.nome}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {current.observacoes && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <DetailField label="Observações" value={current.observacoes} />
                </div>
              )}
            </SoftCard>
          </div>
        ) : (
          <SoftCard padding="md">
            <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Histórico de Auditoria</h3>
            {auditLogs.length > 0 ? (
              <div className="space-y-3">
                {auditLogs.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-[16px] bg-[#FBFBFD] ring-1 ring-[#E8E8ED]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[#232529]">{item.acao}</span>
                      <span className="text-[12px] font-mono text-[#6E6E73]">
                        {formatDateTimeNoSeconds(item.data)}
                      </span>
                    </div>
                    {item.detalhes && (
                      <p className="text-[13px] text-[#383B42] mt-1 leading-snug">{item.detalhes}</p>
                    )}
                    {item.autor && (
                      <p className="text-[12px] text-[#6E6E73] mt-1.5">
                        Autor: <span className="text-[#232529] font-medium">{item.autor}</span>
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-[#6E6E73]">Sem registos de auditoria adicionais.</p>
            )}
          </SoftCard>
        )}
      </div>
    </ModalShell>
  );
};
