import React, { useEffect, useState } from 'react';
import type { DirectorRegistrationData } from '../../types';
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

interface DirectorDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  director: DirectorRegistrationData | null;
  onEdit: (director: DirectorRegistrationData) => void;
}

type DirectorDetailTab = 'ficha' | 'anteriores' | 'auditoria';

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
  if (/^atual/i.test(trimmed)) return trimmed.replace(/^Atual/i, 'Actual');
  return trimmed;
}

function computeLivePedagogicalSummary(director: DirectorRegistrationData): string {
  if (!director.temFormacaoPedagogica) {
    return 'Sem formação pedagógica';
  }
  if (director.temMagisterioCompleto && director.temImneCompleto) {
    return 'Com Magistério e IMNE completo';
  }
  if (director.temMagisterioCompleto) {
    return 'Com Magistério completo';
  }
  if (director.temImneCompleto) {
    return 'Com IMNE completo';
  }
  if (director.temOutraFormacaoPedagogica) {
    return 'Com outra formação pedagógica';
  }
  return 'Com formação pedagógica';
}

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'DR';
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

export const DirectorDetailModal: React.FC<DirectorDetailModalProps> = ({
  isOpen,
  onClose,
  director,
  onEdit,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<DirectorDetailTab>('ficha');
  const [hydratedDirector, setHydratedDirector] = useState<DirectorRegistrationData | null>(null);
  const [isHydrating, setIsHydrating] = useState(false);

  useEffect(() => {
    setHydratedDirector(null);
    setActiveSubTab('ficha');
    if (!isOpen || !director?.id) return;
    if (director.documentosAnexos?.length && director.historicoAlteracoes?.length) return;

    let cancelled = false;
    setIsHydrating(true);
    supabaseGetDoc<DirectorRegistrationData>('directors', director.id)
      .then((remote) => {
        if (!cancelled && remote) {
          setHydratedDirector({ ...director, ...remote });
        }
      })
      .finally(() => {
        if (!cancelled) setIsHydrating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, director]);

  if (!isOpen || !director) return null;

  const current = hydratedDirector || director;
  const fullName = current.nomeCompleto || 'Director';
  const schoolName = normalizeSchoolNamePTAO(current.nomeEscola);
  const natureza = normalizeNaturezaPTAO(current.naturezaEscola);
  const phoneFormatted = formatAngolaPhoneDisplay(current.telefone);
  const birthDateFormatted = formatDatePTAO(current.dataNascimento);
  const nomeacaoFormatted = formatDatePTAO(current.dataNomeacao);
  const statusLabel = normalizeStatusPTAO(current.situacaoMandato);
  const isHistorical = statusLabel.toLowerCase().includes('anterior') || statusLabel.toLowerCase().includes('pend');
  const pedagogicalSummary = computeLivePedagogicalSummary(current);
  const cargoLabel =
    current.cargo === 'Outro' ? current.cargoOutro?.trim() || 'Outro' : current.cargo;
  const regimeLabel =
    current.regime === 'Outro' ? current.regimeOutro?.trim() || 'Outro' : current.regime;
  const nivelAcademicoLabel =
    current.nivelAcademico === 'Outro'
      ? current.nivelAcademicoOutro?.trim() || 'Outro'
      : current.nivelAcademico;

  const activeFormations = [
    current.temFormacaoPedagogica && 'Formação Pedagógica',
    current.temMagisterioCompleto && 'Magistério Completo',
    current.temImneCompleto && 'IMNE Completo',
    current.temOutraFormacaoPedagogica &&
      (current.outraFormacaoPedagogicaDesc?.trim() || 'Outra Formação Pedagógica'),
    current.temFormacaoAdministracaoGestao && 'Administração e Gestão Escolar',
    current.temFormacaoLiderancaSupervisao && 'Liderança e Supervisão Escolar',
  ].filter(Boolean) as string[];

  const previousDirectors = current.directoresAnteriores || [];
  const auditLogs = current.historicoAlteracoes || [];
  const registeredAt = current.criadoEm ? formatDateTimeNoSeconds(current.criadoEm) : '';
  const updatedAt = current.atualizadoEm ? formatDateTimeNoSeconds(current.atualizadoEm) : '';

  const tabs: ReadonlyArray<SoftTabItem<DirectorDetailTab>> = [
    { id: 'ficha', label: 'Ficha', icon: 'person' },
    {
      id: 'anteriores',
      label: 'Directores Anteriores',
      icon: 'group',
      badge: previousDirectors.length,
    },
    { id: 'auditoria', label: 'Auditoria', icon: 'history', badge: auditLogs.length },
  ];

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className="truncate">{fullName}</span>
          <VerifiedBadge category="director" size={18} />
        </span>
      }
      subtitle={current.biNif ? <span className="font-mono">{current.biNif}</span> : undefined}
      icon="person"
      size="md"
      headerRight={
        <StatusPill tone={isHistorical ? 'warning' : 'neutral'}>{statusLabel}</StatusPill>
      }
      footer={
        <>
          <div className="text-[12px] text-[#6E6E73]">
            {registeredAt && (
              <span>
                Registado em <span className="font-mono text-[#383B42]">{registeredAt}</span>
              </span>
            )}
            {!registeredAt && updatedAt && (
              <span>
                Actualizado em <span className="font-mono text-[#383B42]">{updatedAt}</span>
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
                  {cargoLabel && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-white text-[#383B42] ring-1 ring-[#E8E8ED]">
                      {cargoLabel}
                    </span>
                  )}
                  {natureza && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[#F2F2F7] text-[#383B42]">
                      {natureza}
                    </span>
                  )}
                </div>
                {schoolName && (
                  <p className="text-[13px] text-[#6E6E73] mt-1.5 truncate">{schoolName}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 sm:gap-5 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#E8E8ED] shrink-0">
              <div className="text-left sm:text-right">
                <span className="block text-[11.5px] font-medium text-[#6E6E73]">Experiência</span>
                <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                  {typeof current.anosExperienciaDirector === 'number'
                    ? `${current.anosExperienciaDirector} anos`
                    : '—'}
                </span>
              </div>
              <div className="text-left sm:text-right">
                <span className="block text-[11.5px] font-medium text-[#6E6E73]">Docentes</span>
                <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                  {current.professoresSobDirecao ?? 0}
                </span>
              </div>
              <div className="text-left sm:text-right">
                <span className="block text-[11.5px] font-medium text-[#6E6E73]">Alunos</span>
                <span className="text-[16px] font-semibold text-[#232529] tabular-nums">
                  {current.alunosSobDirecao ?? 0}
                </span>
              </div>
            </div>
          </div>
        </SoftCard>

        <SoftTabs items={tabs} activeId={activeSubTab} onChange={setActiveSubTab} />

        {isHydrating && (
          <div className="h-2 w-28 rounded-full bg-[#F2F2F7] animate-pulse" aria-hidden="true" />
        )}

        {activeSubTab === 'ficha' && (
          <div className="space-y-4">
            {/* Identificação */}
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Identificação</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField label="Nome Completo" value={fullName} className="sm:col-span-2" />
                {current.biNif && <DetailField label="N.º de B.I. / NIF" value={current.biNif} mono />}
                {current.sexo && <DetailField label="Sexo" value={current.sexo} />}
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
                {current.faixaEtaria && <DetailField label="Faixa Etária" value={current.faixaEtaria} />}
                {phoneFormatted && <DetailField label="Telefone" value={phoneFormatted} mono />}
                {current.emailPessoal && <DetailField label="E-mail Pessoal" value={current.emailPessoal} />}
                {current.emailInstitucional && (
                  <DetailField label="E-mail Institucional" value={current.emailInstitucional} />
                )}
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

            {/* Ligação à Escola & Mandato */}
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Escola e Mandato</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                {schoolName && (
                  <DetailField label="Escola" value={schoolName} className="sm:col-span-2" />
                )}
                {current.codigoEscola && (
                  <DetailField label="Código da Escola" value={current.codigoEscola} mono />
                )}
                {natureza && <DetailField label="Natureza" value={natureza} />}
                {(current.municipioEscola || current.provinciaEscola) && (
                  <DetailField
                    label="Localização da Escola"
                    value={[current.municipioEscola, current.provinciaEscola].filter(Boolean).join(', ')}
                  />
                )}
                {cargoLabel && <DetailField label="Cargo" value={cargoLabel} />}
                {nomeacaoFormatted && (
                  <DetailField label="Data de Nomeação" value={nomeacaoFormatted} mono />
                )}
                {regimeLabel && <DetailField label="Regime" value={regimeLabel} />}
                {current.dedicacao && <DetailField label="Dedicação" value={current.dedicacao} />}
                {typeof current.anosServicoEducacao === 'number' && (
                  <DetailField
                    label="Tempo na Educação"
                    value={`${current.anosServicoEducacao} anos`}
                    mono
                  />
                )}
                <DetailField label="Situação do Mandato" value={statusLabel} />
              </div>

              {((current.niveisEscolaOferece && current.niveisEscolaOferece.length > 0) ||
                current.niveisEscolaOutro) && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Níveis Oferecidos pela Escola
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(current.niveisEscolaOferece || []).map((n) => (
                      <span
                        key={n}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]"
                      >
                        {n}
                      </span>
                    ))}
                    {current.niveisEscolaOutro && (
                      <span className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]">
                        {current.niveisEscolaOutro}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </SoftCard>

            {/* Formação & Gestão */}
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">
                Formação e Gestão Escolar
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField label="Classificação Pedagógica" value={pedagogicalSummary} />
                {nivelAcademicoLabel && (
                  <DetailField label="Nível Académico" value={nivelAcademicoLabel} />
                )}
                <DetailField
                  label="Validação de Habilitações"
                  value={current.possuiValidacaoHabilitacoesCargo ? 'Validada' : 'Pendente'}
                />
                {current.anoUltimaFormacaoGestao && (
                  <DetailField
                    label="Ano da Última Formação em Gestão"
                    value={String(current.anoUltimaFormacaoGestao)}
                    mono
                  />
                )}
                {current.disponibilidadeFormacaoContinua && (
                  <DetailField
                    label="Disponibilidade para Formação"
                    value={current.disponibilidadeFormacaoContinua}
                  />
                )}
                {current.outrasFormacoesGestao && (
                  <DetailField
                    label="Outras Formações em Gestão"
                    value={current.outrasFormacoesGestao}
                    className="sm:col-span-2 lg:col-span-3"
                  />
                )}
                {current.foiDirectorOutrasEscolas && (
                  <DetailField
                    label="Experiência Directiva Anterior"
                    value={
                      current.experienciaOutrasEscolasDetalhe ||
                      'Exerceu direcção noutra instituição'
                    }
                    className="sm:col-span-2 lg:col-span-3"
                  />
                )}
              </div>

              {activeFormations.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Formações Concluídas
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {activeFormations.map((item) => (
                      <span
                        key={item}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {((current.desafiosGestao && current.desafiosGestao.length > 0) ||
                current.desafiosGestaoOutro) && (
                <div className="mt-4 pt-4 border-t border-[#E8E8ED]">
                  <span className="block text-[12px] font-medium text-[#6E6E73] mb-2">
                    Desafios de Gestão
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(current.desafiosGestao || []).map((d) => (
                      <span
                        key={d}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#f75142]/10 text-[#f75142]"
                      >
                        {d}
                      </span>
                    ))}
                    {current.desafiosGestaoOutro && (
                      <span className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#F2F2F7] text-[#383B42]">
                        {current.desafiosGestaoOutro}
                      </span>
                    )}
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
        )}

        {activeSubTab === 'anteriores' && (
          <SoftCard padding="md">
            <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Directores Anteriores</h3>
            {previousDirectors.length > 0 ? (
              <div className="space-y-3">
                {previousDirectors.map((prev, idx) => (
                  <div
                    key={prev.id || idx}
                    className="p-4 rounded-[16px] bg-[#FBFBFD] ring-1 ring-[#E8E8ED] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[14px] font-semibold text-[#232529]">
                        {prev.nomeCompleto}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#383B42] font-mono text-[12px] font-medium">
                        {formatDatePTAO(prev.periodoInicio)} a {formatDatePTAO(prev.periodoFim)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {prev.cargo && <DetailField label="Cargo" value={prev.cargo} />}
                      {prev.motivoSaida && (
                        <DetailField label="Motivo da Saída" value={prev.motivoSaida} />
                      )}
                    </div>
                    {prev.observacoes && (
                      <p className="text-[13px] text-[#383B42] pt-1">{prev.observacoes}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-[#6E6E73]">
                Nenhum mandato directivo anterior registado nesta escola.
              </p>
            )}
          </SoftCard>
        )}

        {activeSubTab === 'auditoria' && (
          <SoftCard padding="md">
            <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Histórico de Auditoria</h3>
            {auditLogs.length > 0 ? (
              <div className="space-y-3">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-[16px] bg-[#FBFBFD] ring-1 ring-[#E8E8ED]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[#232529]">{log.acao}</span>
                      <span className="text-[12px] font-mono text-[#6E6E73]">
                        {formatDateTimeNoSeconds(log.data)}
                      </span>
                    </div>
                    {log.detalhes && (
                      <p className="text-[13px] text-[#383B42] mt-1 leading-snug">{log.detalhes}</p>
                    )}
                    {log.autor && (
                      <p className="text-[12px] text-[#6E6E73] mt-1.5">
                        Autor: <span className="text-[#232529] font-medium">{log.autor}</span>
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
