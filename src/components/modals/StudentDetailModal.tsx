import React, { Suspense, useEffect, useState } from 'react';
import type { StudentRegistrationData } from '../../types';
import { supabaseGetDoc } from '../../utils/supabaseSync';
import {
  ModalShell,
  SoftCard,
  StatusPill,
  ActionProgressButton,
  ConfirmDestructiveAction,
} from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { formatAngolaPhoneDisplay, formatDateTimeNoSeconds } from '../ui/ValidatedField';
import { ModalLoadingSkeleton } from '../common/ViewSkeletons';
import { lazyWithChunkRetry } from '../../utils/runtimeRecovery';
import { getPrefetchHandlers, loadBoletimMatriculaModal } from '../../utils/routePrefetch';

const LazyBoletimMatriculaModal = lazyWithChunkRetry(loadBoletimMatriculaModal);

interface StudentDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: StudentRegistrationData | null;
  onEdit?: (student: StudentRegistrationData) => void;
  onDelete?: (student: StudentRegistrationData) => void;
}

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

function stripModalidadePrefix(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/^[A-O]\.\s+/i, '')
    .trim();
}

function formatBirthDatePTAO(raw?: string | null): string {
  if (!raw) return '';
  const match = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return String(raw).trim();
}

function formatGenderLabel(g?: string): string {
  if (g === 'F') return 'Feminino';
  if (g === 'M') return 'Masculino';
  return g ? 'Outro' : '';
}

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AL';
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

export const StudentDetailModal: React.FC<StudentDetailModalProps> = ({
  isOpen,
  onClose,
  student,
  onEdit,
  onDelete,
}) => {
  const [isBoletimOpen, setIsBoletimOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [hydratedStudent, setHydratedStudent] = useState<StudentRegistrationData | null>(null);
  const [isHydrating, setIsHydrating] = useState(false);

  useEffect(() => {
    setHydratedStudent(null);
    if (!isOpen || !student?.id) return;

    const needsPhoto = !student.foto;
    const needsAttachment = Boolean(student.anexoDocumentoNome && !student.anexoDocumento);
    if (!needsPhoto && !needsAttachment) return;

    let cancelled = false;
    setIsHydrating(true);
    supabaseGetDoc<StudentRegistrationData>('students', student.id)
      .then((remote) => {
        if (!cancelled && remote) {
          setHydratedStudent({ ...student, ...remote });
        }
      })
      .finally(() => {
        if (!cancelled) setIsHydrating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, student]);

  if (!isOpen || !student) return null;

  const current = hydratedStudent || student;
  const fullName = current.nomeCompleto || current.name || 'Aluno';
  const matriculaCode = (current.codigoMatricula || '').trim();
  const schoolName = normalizeSchoolNamePTAO(current.escola || current.nomeEscola);
  const natureza = normalizeNaturezaPTAO(current.naturezaEscola);
  const modalidadeLabel = stripModalidadePrefix(current.tipoEscolaNome || current.tipoEscolaModalidade);
  const classeLabel = (current.classeEtapaModulo || current.classe || '').trim();
  const isCiclo2 = Boolean(current.tipoEscolaModalidade?.startsWith('ciclo2_'));
  const hasNecessidades = Boolean(current.temNecessidadesEspeciais);
  const hasSpecialEdu = Boolean(current.isEnsinoEspecial || hasNecessidades);
  const birthDateFormatted = formatBirthDatePTAO(current.dataNascimento);
  const phoneMain = formatAngolaPhoneDisplay(current.telefone);
  const phoneAlt = formatAngolaPhoneDisplay(current.telefoneAlternativo);
  const hasDocNumber = Boolean(current.numeroDocumento && current.numeroDocumento.trim());
  const registeredAt = current.dataCadastro ? formatDateTimeNoSeconds(current.dataCadastro) : '';
  const statusText = current.statusAcademico?.trim() || 'Activo';
  const statusTone = statusText.toLowerCase().includes('pend') ? 'warning' : 'neutral';

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        title={fullName}
        subtitle={matriculaCode ? <span className="font-mono">{matriculaCode}</span> : undefined}
        icon="school"
        size="md"
        headerRight={<StatusPill tone={statusTone}>{statusText}</StatusPill>}
        footer={
          <>
            <div className="flex items-center gap-3">
              {onDelete && (
                <button
                  type="button"
                  onClick={() => setIsDeleteOpen(true)}
                  className="h-10 px-4 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] hover:bg-[#E05A4F]/15 text-[13px] font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <SigreIcon name="delete" size={16} />
                  <span>Apagar</span>
                </button>
              )}
              {registeredAt && (
                <span className="hidden sm:inline text-[12px] text-[#6E6E73]">
                  Registado em <span className="font-mono text-[#383B42]">{registeredAt}</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                {...getPrefetchHandlers('modal-boletim')}
                onClick={() => {
                  void loadBoletimMatriculaModal();
                  setIsBoletimOpen(true);
                }}
                className="h-10 px-4 rounded-full bg-white text-[#232529] border border-[#E8E8ED] text-[13.5px] font-medium hover:bg-[#F3F5F8] active:scale-[0.98] transition-all inline-flex items-center gap-2 cursor-pointer"
              >
                <SigreIcon name="description" size={16} />
                <span>Emitir Boletim</span>
              </button>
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
              {onEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(current);
                  }}
                  className="h-10 px-5 rounded-full bg-[#E05A4F] text-white text-[13.5px] font-semibold hover:brightness-95 active:scale-[0.98] transition-all inline-flex items-center gap-2 cursor-pointer"
                >
                  <SigreIcon name="edit" size={16} />
                  <span>Editar</span>
                </button>
              )}
            </div>
          </>
        }
      >
        <div className="space-y-5">
          {/* Top Identity & KPI Strip */}
          <SoftCard variant="inset" padding="md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-16 h-16 rounded-full bg-[#F3F5F8] text-[#232529] overflow-hidden flex items-center justify-center shrink-0 ring-1 ring-[#E8E8ED]">
                  {current.foto ? (
                    <img src={current.foto} alt={fullName} className="w-full h-full object-cover" />
                  ) : isHydrating ? (
                    <div className="w-full h-full bg-[#F3F5F8] animate-pulse" />
                  ) : (
                    <span className="text-[17px] font-bold">{getInitials(fullName)}</span>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {natureza && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-white text-[#383B42] ring-1 ring-[#E8E8ED]">
                        {natureza}
                      </span>
                    )}
                    {hasSpecialEdu && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[#E05A4F]/10 text-[#E05A4F]">
                        Educação Especial
                      </span>
                    )}
                    {current.albinismo && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[#F3F5F8] text-[#383B42]">
                        Albinismo
                      </span>
                    )}
                  </div>
                  {schoolName && (
                    <p className="text-[13.5px] text-[#383B42] font-medium mt-1.5 truncate">
                      {schoolName}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 sm:gap-6 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#E8E8ED] shrink-0">
                <div className="text-left sm:text-right">
                  <span className="block text-[11.5px] font-medium text-[#6E6E73]">Idade</span>
                  <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                    {typeof current.idade === 'number' && current.idade > 0 ? `${current.idade} anos` : '—'}
                  </span>
                </div>
                <div className="text-left sm:text-right">
                  <span className="block text-[11.5px] font-medium text-[#6E6E73]">Classe</span>
                  <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                    {classeLabel || '—'}
                  </span>
                </div>
                <div className="text-left sm:text-right">
                  <span className="block text-[11.5px] font-medium text-[#6E6E73]">Turma</span>
                  <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                    {current.turma?.trim() || '—'}
                  </span>
                </div>
              </div>
            </div>
          </SoftCard>

          {/* Identificação Pessoal */}
          <SoftCard padding="md">
            <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Identificação Pessoal</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
              {formatGenderLabel(current.genero) && (
                <DetailField label="Género" value={formatGenderLabel(current.genero)} />
              )}
              {birthDateFormatted && (
                <DetailField
                  label="Data de Nascimento"
                  value={
                    typeof current.idade === 'number' && current.idade > 0
                      ? `${birthDateFormatted} (${current.idade} anos)`
                      : birthDateFormatted
                  }
                  mono
                />
              )}
              {current.tipoDocumento && (
                <DetailField label="Tipo de Documento" value={current.tipoDocumento} />
              )}
              {hasDocNumber && (
                <DetailField label="N.º do Documento" value={current.numeroDocumento} mono />
              )}
              {matriculaCode && (
                <DetailField label="N.º de Matrícula" value={matriculaCode} mono />
              )}
              {current.faixaEtariaCalculada && (
                <DetailField label="Faixa Etária" value={current.faixaEtariaCalculada} />
              )}
            </div>
          </SoftCard>

          {/* Matrícula e Enquadramento Escolar */}
          <SoftCard padding="md">
            <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Matrícula e Ensino</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
              {modalidadeLabel && (
                <DetailField label="Modalidade de Ensino" value={modalidadeLabel} className="sm:col-span-2" />
              )}
              {classeLabel && <DetailField label="Classe / Etapa / Módulo" value={classeLabel} />}
              {current.turma && <DetailField label="Turma" value={current.turma} />}
              {current.sala && <DetailField label="Sala" value={current.sala} />}
              {(current.turno || current.periodo) && (
                <DetailField label="Turno" value={current.turno || current.periodo} />
              )}
              <DetailField
                label="Condição de Matrícula"
                value={
                  current.alunoRepetente || current.condicaoMatricula === 'repetente'
                    ? 'Repetente'
                    : '1.ª Vez'
                }
              />
              {schoolName && (
                <DetailField label="Escola" value={schoolName} className="sm:col-span-2" />
              )}
              {current.transferido && current.escolaOrigem && (
                <DetailField
                  label="Escola de Origem"
                  value={normalizeSchoolNamePTAO(current.escolaOrigem)}
                />
              )}
            </div>

            {isCiclo2 && current.cursosCiclo2 && current.cursosCiclo2.length > 0 && (
              <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                  Cursos do II Ciclo
                </span>
                <div className="flex flex-wrap gap-2">
                  {current.cursosCiclo2.map((curso) => (
                    <span
                      key={curso}
                      className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F3F5F8] text-[#383B42]"
                    >
                      {curso}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {hasNecessidades && current.tiposDeficiencia && current.tiposDeficiencia.length > 0 && (
              <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                  Necessidades Educativas Especiais
                </span>
                <div className="flex flex-wrap gap-2">
                  {current.tiposDeficiencia.map((def) => (
                    <span
                      key={def}
                      className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#E05A4F]/10 text-[#E05A4F]"
                    >
                      {def}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </SoftCard>

          {/* Encarregado e Contactos */}
          <SoftCard padding="md">
            <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Encarregado e Residência</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
              {current.encarregado && (
                <DetailField label="Encarregado de Educação" value={current.encarregado} />
              )}
              {current.parentescoEncarregado && (
                <DetailField label="Parentesco" value={current.parentescoEncarregado} />
              )}
              {phoneMain && <DetailField label="Telefone" value={phoneMain} mono />}
              {phoneAlt && <DetailField label="Telefone Alternativo" value={phoneAlt} mono />}
              {current.nomePai && <DetailField label="Nome do Pai" value={current.nomePai} />}
              {current.nomeMae && <DetailField label="Nome da Mãe" value={current.nomeMae} />}
              {current.endereco && (
                <DetailField label="Morada" value={current.endereco} className="sm:col-span-2" />
              )}
              {current.municipio && <DetailField label="Município" value={current.municipio} />}
              {current.provincia && <DetailField label="Província" value={current.provincia} />}
            </div>

            {current.anexoDocumentoNome && (
              <div className="mt-4 pt-4 border-t border-[#E8E8ED] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SigreIcon name="description" size={18} className="text-[#E05A4F] shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-[12px] font-medium text-[#6E6E73]">
                      Documento Anexo
                    </span>
                    <span className="block text-[13px] font-mono text-[#232529] truncate">
                      {current.anexoDocumentoNome}
                    </span>
                  </div>
                </div>
                {current.anexoDocumento && (
                  <a
                    href={current.anexoDocumento}
                    download={current.anexoDocumentoNome}
                    className="h-8 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <SigreIcon name="download" size={14} />
                    <span>Transferir</span>
                  </a>
                )}
              </div>
            )}

            {current.observacoes && (
              <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                <DetailField label="Observações" value={current.observacoes} />
              </div>
            )}
          </SoftCard>
        </div>
      </ModalShell>

      {isBoletimOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar boletim de matrícula..." />}>
          <LazyBoletimMatriculaModal
            isOpen={isBoletimOpen}
            onClose={() => setIsBoletimOpen(false)}
            student={current}
          />
        </Suspense>
      )}

      {onDelete && (
        <ConfirmDestructiveAction
          isOpen={isDeleteOpen}
          onClose={() => setIsDeleteOpen(false)}
          title="Apagar registo do aluno"
          description={`Tem a certeza que pretende apagar permanentemente a ficha de ${fullName}? Esta acção não pode ser revertida.`}
          confirmLabel="Apagar registo"
          onConfirm={() => {
            onClose();
            onDelete(current);
          }}
        />
      )}
    </>
  );
};
