import React, { useEffect, useState } from 'react';
import type { AdminSchool, SchoolRegistrationData } from '../../types';
import { getSchoolTeacherQuotaStatus } from '../../utils/teacherStorage';
import {
  getSchoolRegistrationData,
  getOfferedLevelsBadges,
  calculateTotalClassesOffered,
} from '../../utils/schoolStorage';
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
import { formatAngolaPhoneDisplay, formatDateTimeNoSeconds } from '../ui/ValidatedField';
import { Phone } from 'lucide-react';
import { ContactActionSheet } from '../mobile-native';
import {
  EDUCATION_LEVELS,
  schoolOfertaToMultiSelection,
} from '../../data/educationStructure';

interface SchoolDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  school: AdminSchool | null;
  onEdit?: (school: AdminSchool) => void;
}

type SchoolDetailTab = 'geral' | 'oferta' | 'infra' | 'pessoal' | 'auditoria';

const SCHOOL_TABS: ReadonlyArray<SoftTabItem<SchoolDetailTab>> = [
  { id: 'geral', label: 'Visão Geral', icon: 'school' },
  { id: 'oferta', label: 'Oferta Educativa', icon: 'menu_book' },
  { id: 'infra', label: 'Infraestrutura', icon: 'apartment' },
  { id: 'pessoal', label: 'Pessoal', icon: 'group' },
  { id: 'auditoria', label: 'Auditoria', icon: 'history' },
];

function normalizeSchoolNamePTAO(name?: string | null): string {
  if (!name) return '';
  return String(name)
    .replace(/\bN[º°]\s*/g, 'N.º ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeNaturezaPTAO(natureza?: string | null): string {
  if (!natureza) return 'Pública';
  const lower = String(natureza).trim().toLowerCase();
  if (lower.includes('comparticipada') || lower.includes('público-privada') || lower.includes('publico-privada')) {
    return 'Público-Privada';
  }
  if (lower.includes('privada')) return 'Privada';
  return 'Pública';
}

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ES';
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

export const SchoolDetailModal: React.FC<SchoolDetailModalProps> = ({
  isOpen,
  onClose,
  school,
  onEdit,
}) => {
  const [activeTab, setActiveTab] = useState<SchoolDetailTab>('geral');
  const [copiedSIGE, setCopiedSIGE] = useState(false);
  const [contactSheetOpen, setContactSheetOpen] = useState(false);
  const [hydratedSchool, setHydratedSchool] = useState<AdminSchool | null>(null);
  const [isHydrating, setIsHydrating] = useState(false);

  useEffect(() => {
    setHydratedSchool(null);
    setActiveTab('geral');
    setContactSheetOpen(false);
    if (!isOpen || !school?.id) return;
    if (school.registrationData?.historicoAlteracoes?.length) return;

    let cancelled = false;
    setIsHydrating(true);
    supabaseGetDoc<AdminSchool>('schools', school.id)
      .then((remote) => {
        if (!cancelled && remote) {
          setHydratedSchool({ ...school, ...remote });
        }
      })
      .finally(() => {
        if (!cancelled) setIsHydrating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, school]);

  if (!isOpen || !school) return null;

  const activeSchool = hydratedSchool || school;
  const data: SchoolRegistrationData = getSchoolRegistrationData(activeSchool);
  const schoolName = normalizeSchoolNamePTAO(data.nomeOficial || activeSchool.name);
  const natureza = normalizeNaturezaPTAO(data.natureza || activeSchool.natureza);
  const sigeCode = (data.codigoSIGE || activeSchool.codigoSIGE || '').trim();
  const offeredBadges = getOfferedLevelsBadges(data.oferta).map((b) =>
    b.replace(/\bN[º°]\s*/g, 'N.º ')
  );
  const totalSalas = Number(data.infraestrutura?.totalSalas ?? activeSchool.roomsCount ?? 0);
  const totalTurmas = Number(data.infraestrutura?.turmasFuncionamento ?? activeSchool.turmasCount ?? 0);
  const totalDocentes = Number(data.pessoal?.totalDocentesProfessores ?? activeSchool.teachersCount ?? 0);
  const totalAlunos = Number(
    activeSchool.studentsCount ??
      activeSchool.declaredStudentsCount ??
      data.pessoal?.totalAlunosDeclarados ??
      (Number(activeSchool.studentsWithDocs || 0) + Number(activeSchool.studentsWithoutDocs || 0))
  );
  const anoCriacao =
    data.anoCriacao !== undefined &&
    data.anoCriacao !== null &&
    String(data.anoCriacao).trim() !== '' &&
    Number(data.anoCriacao) > 0
      ? String(data.anoCriacao).trim()
      : '';
  const isActiva = data.situacao?.emPlenoFuncionamento !== false;

  const handleCopySIGE = () => {
    if (!sigeCode) return;
    navigator.clipboard?.writeText(sigeCode);
    setCopiedSIGE(true);
    window.setTimeout(() => setCopiedSIGE(false), 1800);
  };

  const directorName = data.director?.nome?.trim() || activeSchool.directorName?.trim() || '';
  const directorPhone = formatAngolaPhoneDisplay(data.director?.contacto);
  const schoolPhone = formatAngolaPhoneDisplay(data.contactoTelefonico || activeSchool.phone);
  const schoolEmail = (data.emailDireccao || activeSchool.email || '').trim();

  const preEscolarItems = [
    data.oferta?.preEscolar?.creche && 'Creche',
    data.oferta?.preEscolar?.jardim1 && 'Jardim de Infância 1',
    data.oferta?.preEscolar?.jardim2 && 'Jardim de Infância 2',
    data.oferta?.preEscolar?.centroInfantil && 'Centro Infantil',
    data.oferta?.preEscolar?.cicCec && 'Centro Comunitário (CIC/CEC)',
    data.oferta?.preEscolar?.iniciacao && 'Classe de Iniciação',
  ].filter(Boolean) as string[];

  const primarioItems = [
    data.oferta?.primario?.regular1a6 && '1.ª a 6.ª Classe (Regular)',
    data.oferta?.primario?.adultosModulos && 'Ensino Primário de Adultos (Módulos 1, 2 e 3)',
    data.oferta?.primario?.praeerEtapas && 'PRAEER (Etapas 1, 2 e 3)',
  ].filter(Boolean) as string[];

  const ciclo1Items = [
    data.oferta?.secundario?.ciclo1Geral && 'I Ciclo Geral (7.ª, 8.ª e 9.ª classe)',
    data.oferta?.secundario?.ciclo1TecnicoProfissional && 'I Ciclo Técnico-Profissional',
    data.oferta?.secundario?.ciclo1AdultosEJA && 'I Ciclo de Adultos (EJA)',
  ].filter(Boolean) as string[];

  const ciclo2Items = [
    data.oferta?.secundario?.ciclo2Geral && 'II Ciclo Geral (10.ª, 11.ª e 12.ª classe)',
    data.oferta?.secundario?.ciclo2TecnicoProfissional && 'II Ciclo Técnico-Profissional (10.ª a 13.ª classe)',
    data.oferta?.secundario?.ciclo2FormacaoProfessores && 'Formação de Professores / Magistério (10.ª a 13.ª classe)',
  ].filter(Boolean) as string[];

  const quotaStatus = getSchoolTeacherQuotaStatus(activeSchool);
  const auditEvents = data.historicoAlteracoes || [];

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      mobileFullScreen
      title={schoolName}
      subtitle={sigeCode ? <span className="font-mono">{sigeCode}</span> : undefined}
      icon="school"
      maxWidthClass="max-w-[920px]"
      headerRight={
        <div className="flex items-center gap-2">
          {sigeCode && (
            <button
              type="button"
              onClick={handleCopySIGE}
              title="Copiar código SIGE"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[12px] font-mono font-medium transition-colors cursor-pointer"
            >
              <span>{copiedSIGE ? 'Copiado' : sigeCode}</span>
              <SigreIcon name={copiedSIGE ? 'check' : 'content_copy'} size={14} />
            </button>
          )}
          <StatusPill tone={isActiva ? 'neutral' : 'warning'} className="hidden sm:inline-flex">
            {isActiva ? 'Activa' : 'Inactiva'}
          </StatusPill>
          {onEdit && (
            <button
              type="button"
              id="school-detail-edit-cta"
              onClick={() => {
                onClose();
                onEdit(activeSchool);
              }}
              className="h-10 min-w-[44px] px-3.5 sm:px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] md:bg-[#E05A4F] md:hover:brightness-95 text-[#1F1F1F] md:text-white text-[13.5px] font-semibold active:scale-[0.98] transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <SigreIcon name="edit" size={16} />
              <span>Editar</span>
            </button>
          )}
        </div>
      }
      footer={
        <>
          <div className="text-[12px] text-[#6E6E73]">
            <span>{natureza}</span>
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
          </div>
        </>
      }
    >
      <div className="space-y-5">
        {/* App-Store Drill-Down Identity Header + Primary CTA + 4-Column Metric Strip */}
        <div className="rounded-[20px] border border-[#E1E3E8] bg-white p-4 sm:p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-14 h-14 rounded-[18px] bg-[#FDECEB] text-[#C94237] flex items-center justify-center text-[17px] font-bold shrink-0">
                {getInitials(schoolName)}
              </div>
              <div className="min-w-0">
                <h2 className="text-[17px] font-semibold text-[#1F1F1F] leading-snug truncate">
                  {schoolName}
                </h2>
                <p className="text-[13px] text-[#5F6368] mt-0.5 truncate">
                  {natureza}
                  {directorName ? ` · Dir. ${directorName}` : ''}
                </p>
                {(data.situacao?.regimeComplexoEscolar || data.oferta?.ensinoEspecial?.activo) && (
                  <p className="text-[12px] font-medium text-[#C94237] mt-1 truncate">
                    {[
                      data.situacao?.regimeComplexoEscolar ? 'Complexo Escolar' : null,
                      data.oferta?.ensinoEspecial?.activo ? 'Educação Especial' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              id="school-detail-contact-cta"
              onClick={() => setContactSheetOpen(true)}
              className="w-full sm:w-auto h-11 sm:h-10 px-6 rounded-full bg-[#E05A4F] hover:brightness-95 active:scale-[0.98] text-white text-[14px] sm:text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Phone className="w-4 h-4" strokeWidth={2.2} />
              <span>Contactar</span>
            </button>
          </div>

          {/* Horizontal KPI Bar with crisp 1px vertical dividers */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:gap-y-0 pt-4 border-t border-[#E1E3E8] sm:divide-x divide-[#E1E3E8]">
            <div className="text-center px-2">
              <span className="block text-[18px] sm:text-[20px] font-semibold text-[#1F1F1F] tabular-nums leading-tight">
                {totalSalas}
              </span>
              <span className="block text-[11.5px] font-medium text-[#5F6368] mt-1">Salas</span>
            </div>
            <div className="text-center px-2">
              <span className="block text-[18px] sm:text-[20px] font-semibold text-[#1F1F1F] tabular-nums leading-tight">
                {totalTurmas}
              </span>
              <span className="block text-[11.5px] font-medium text-[#5F6368] mt-1">Turmas</span>
            </div>
            <div className="text-center px-2">
              <span className="block text-[18px] sm:text-[20px] font-semibold text-[#1F1F1F] tabular-nums leading-tight">
                {totalDocentes}
              </span>
              <span className="block text-[11.5px] font-medium text-[#5F6368] mt-1">Docentes</span>
            </div>
            <div className="text-center px-2">
              <span className="block text-[18px] sm:text-[20px] font-semibold text-[#1F1F1F] tabular-nums leading-tight">
                {totalAlunos}
              </span>
              <span className="block text-[11.5px] font-medium text-[#5F6368] mt-1">Alunos</span>
            </div>
          </div>
        </div>

        <SoftTabs items={SCHOOL_TABS} activeId={activeTab} onChange={setActiveTab} />

        {isHydrating && (
          <div className="h-2 w-32 rounded-full bg-[#F3F5F8] animate-pulse" aria-hidden="true" />
        )}

        {/* TAB 1: VISÃO GERAL */}
        {activeTab === 'geral' && (
          <div className="space-y-4">
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Identificação Institucional</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField label="Nome Oficial" value={schoolName} className="sm:col-span-2" />
                {sigeCode && <DetailField label="Código SIGE" value={sigeCode} mono />}
                <DetailField label="Natureza" value={natureza} />
                {anoCriacao && <DetailField label="Ano de Fundação" value={anoCriacao} mono />}
                {schoolPhone && <DetailField label="Telefone Geral" value={schoolPhone} mono />}
                {schoolEmail && <DetailField label="E-mail da Direcção" value={schoolEmail} />}
                {directorName && <DetailField label="Director" value={directorName} />}
                {directorPhone && <DetailField label="Contacto do Director" value={directorPhone} mono />}
              </div>
            </SoftCard>

            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Localização</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                {data.endereco?.provincia && (
                  <DetailField label="Província" value={data.endereco.provincia} />
                )}
                {data.endereco?.municipio && (
                  <DetailField label="Município" value={data.endereco.municipio} />
                )}
                {data.endereco?.comuna && (
                  <DetailField label="Comuna" value={data.endereco.comuna} />
                )}
                {data.endereco?.bairro && (
                  <DetailField label="Bairro / Sector" value={data.endereco.bairro} />
                )}
                {data.endereco?.rua && (
                  <DetailField label="Endereço" value={data.endereco.rua} className="sm:col-span-2" />
                )}
                {data.coordenadas?.latitude && data.coordenadas?.longitude && (
                  <DetailField
                    label="Coordenadas"
                    value={`${data.coordenadas.latitude}, ${data.coordenadas.longitude}`}
                    mono
                  />
                )}
              </div>
            </SoftCard>
          </div>
        )}

        {/* TAB 2: OFERTA EDUCATIVA */}
        {activeTab === 'oferta' && (
          <div className="space-y-4">
            <SoftCard variant="inset" padding="sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {offeredBadges.length > 0 ? (
                    offeredBadges.map((badge, idx) => (
                      <span
                        key={idx}
                        className="px-3 py-1 rounded-full text-[12px] font-medium bg-white text-[#232529] ring-1 ring-[#E8E8ED]"
                      >
                        {badge}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-[#6E6E73]">Sem níveis configurados</span>
                  )}
                </div>
                <span className="text-[12.5px] font-semibold text-[#383B42] tabular-nums">
                  {calculateTotalClassesOffered(data.oferta)} classes oferecidas
                </span>
              </div>
            </SoftCard>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(() => {
                const structuredSel = schoolOfertaToMultiSelection(data.oferta);
                const activeLevels = EDUCATION_LEVELS.filter(
                  (lvl) => (structuredSel[lvl.id] || []).length > 0
                );
                if (activeLevels.length > 0) {
                  return activeLevels.map((lvl) => {
                    const opts = structuredSel[lvl.id] || [];
                    return (
                      <SoftCard key={lvl.id} padding="md">
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <h4 className="text-[13.5px] font-semibold text-[#232529]">
                            {lvl.label}
                          </h4>
                          <StatusPill tone="neutral">Activo</StatusPill>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {opts.map((opt) => (
                            <span
                              key={opt}
                              className="px-2.5 py-1 rounded-full bg-[#F3F5F8] text-[#383B42] text-[12px] font-medium"
                            >
                              {opt}
                            </span>
                          ))}
                        </div>
                      </SoftCard>
                    );
                  });
                }

                return (
                  <>
                    {data.oferta?.preEscolar?.activo && (
                      <SoftCard padding="md">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[13.5px] font-semibold text-[#232529]">Pré-escolar</h4>
                          <StatusPill tone="neutral">Activo</StatusPill>
                        </div>
                        {preEscolarItems.length > 0 && (
                          <ul className="space-y-1.5 text-[13.5px] text-[#383B42]">
                            {preEscolarItems.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </SoftCard>
                    )}

                    {data.oferta?.primario?.activo && (
                      <SoftCard padding="md">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[13.5px] font-semibold text-[#232529]">Ensino Primário</h4>
                          <StatusPill tone="neutral">Activo</StatusPill>
                        </div>
                        {primarioItems.length > 0 && (
                          <ul className="space-y-1.5 text-[13.5px] text-[#383B42]">
                            {primarioItems.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </SoftCard>
                    )}

                    {data.oferta?.secundario?.activo && ciclo1Items.length > 0 && (
                      <SoftCard padding="md">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[13.5px] font-semibold text-[#232529]">Ensino Secundário (I.º Ciclo)</h4>
                          <StatusPill tone="neutral">Activo</StatusPill>
                        </div>
                        <ul className="space-y-1.5 text-[13.5px] text-[#383B42]">
                          {ciclo1Items.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </SoftCard>
                    )}

                    {data.oferta?.secundario?.activo && ciclo2Items.length > 0 && (
                      <SoftCard padding="md">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[13.5px] font-semibold text-[#232529]">Ensino Secundário (II.º Ciclo)</h4>
                          <StatusPill tone="neutral">Activo</StatusPill>
                        </div>
                        <ul className="space-y-1.5 text-[13.5px] text-[#383B42]">
                          {ciclo2Items.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </SoftCard>
                    )}
                  </>
                );
              })()}

              {data.oferta?.ensinoEspecial?.activo && (
                <SoftCard padding="md" className="md:col-span-2">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-[13.5px] font-semibold text-[#232529]">Educação Especial</h4>
                    <StatusPill tone="warning">Activa</StatusPill>
                  </div>
                  {data.oferta.ensinoEspecial.tiposDeficiencia?.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {data.oferta.ensinoEspecial.tiposDeficiencia.map((def) => (
                        <span
                          key={def}
                          className="px-3 py-1 rounded-full text-[12px] font-medium bg-[#E05A4F]/10 text-[#E05A4F]"
                        >
                          {def}
                        </span>
                      ))}
                    </div>
                  )}
                </SoftCard>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: INFRAESTRUTURA */}
        {activeTab === 'infra' && (
          <div className="space-y-4">
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Quadro Físico de Salas</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <DetailField label="Definitivas" value={data.infraestrutura?.salasDefinitivas ?? 0} mono />
                <DetailField label="Provisórias" value={data.infraestrutura?.salasProvisorias ?? 0} mono />
                <DetailField label="Improvisadas" value={data.infraestrutura?.salasImprovisadas ?? 0} mono />
                <DetailField label="Ao Ar Livre" value={data.infraestrutura?.salasAoArLivre ?? 0} mono />
              </div>
            </SoftCard>

            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Serviços e Acessibilidade</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField
                  label="Biblioteca Escolar"
                  value={data.infraestrutura?.temBiblioteca ? 'Disponível' : 'Inexistente'}
                />
                <DetailField
                  label="Cantina / Refeitório"
                  value={data.infraestrutura?.temCantinaRefeitorio ? 'Em funcionamento' : 'Inexistente'}
                />
                <DetailField
                  label="Água Potável"
                  value={
                    data.infraestrutura?.temAguaPotavel
                      ? data.infraestrutura?.tipoAgua || 'Rede / Furo'
                      : 'Inexistente'
                  }
                />
                <DetailField
                  label="Electricidade"
                  value={
                    data.infraestrutura?.temElectricidade
                      ? data.infraestrutura?.tipoElectricidade || 'Rede / Gerador'
                      : 'Inexistente'
                  }
                />
                <DetailField
                  label="Acessibilidade"
                  className="sm:col-span-2"
                  value={
                    data.infraestrutura?.acessibilidadeDeficiencia
                      ? data.infraestrutura?.detalhesAcessibilidade || 'Vias adaptadas disponíveis'
                      : 'Sem adaptação integral'
                  }
                />
              </div>
            </SoftCard>
          </div>
        )}

        {/* TAB 4: PESSOAL */}
        {activeTab === 'pessoal' && (
          <div className="space-y-4">
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Quadro de Pessoal</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                <DetailField label="Educadores" value={data.pessoal?.totalEducadoresInfancia ?? 0} mono />
                <DetailField
                  label="Auxiliares"
                  value={data.pessoal?.totalAuxiliaresAccaoEducativa ?? 0}
                  mono
                />
                <DetailField label="Docentes" value={data.pessoal?.totalDocentesProfessores ?? 0} mono />
                <DetailField label="Alfabetizadores" value={data.pessoal?.totalAlfabetizadores ?? 0} mono />
                <DetailField label="Não-Docente" value={data.pessoal?.totalPessoalNaoDocente ?? 0} mono />
              </div>
            </SoftCard>

            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Qualificação e Situação Docente</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField
                  label="Com Formação Pedagógica"
                  value={data.pessoal?.docentesComFormacaoPedagogica ?? 0}
                  mono
                />
                <DetailField
                  label="Sem Formação Pedagógica"
                  value={data.pessoal?.docentesSemFormacaoPedagogica ?? 0}
                  mono
                />
                <DetailField label="Docentes Declarados" value={quotaStatus.declaredTotal} mono />
                <DetailField label="Docentes Registados" value={quotaStatus.registeredCount} mono />
                <DetailField label="Pendentes de Registo" value={quotaStatus.pendingCount} mono />
              </div>
            </SoftCard>
          </div>
        )}

        {/* TAB 5: AUDITORIA */}
        {activeTab === 'auditoria' && (
          <div className="space-y-4">
            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Situação de Funcionamento</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                <DetailField
                  label="Funcionamento"
                  value={isActiva ? 'Em pleno funcionamento' : 'Inactiva'}
                />
                <DetailField
                  label="Tipologia"
                  value={data.situacao?.escolaNovaCriada ? 'Escola Nova' : 'Consolidada'}
                />
                <DetailField
                  label="Regime"
                  value={data.situacao?.regimeComplexoEscolar ? 'Complexo Escolar' : 'Unidade Autónoma'}
                />
                {data.situacao?.observacoesDificuldades && (
                  <DetailField
                    label="Observações"
                    value={data.situacao.observacoesDificuldades}
                    className="sm:col-span-2 lg:col-span-3"
                  />
                )}
              </div>
            </SoftCard>

            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Validação Jurídica</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                {data.validacao?.documentoCriacaoNumero && (
                  <DetailField label="Documento de Criação" value={data.validacao.documentoCriacaoNumero} />
                )}
                {data.validacao?.dataDocumentoCriacao && (
                  <DetailField
                    label="Data do Documento"
                    value={formatDateTimeNoSeconds(data.validacao.dataDocumentoCriacao)}
                    mono
                  />
                )}
                {data.validacao?.orgaoEmissor && (
                  <DetailField label="Órgão Emissor" value={data.validacao.orgaoEmissor} />
                )}
                {data.validacao?.responsavelPreenchimentoNome && (
                  <DetailField
                    label="Responsável pelo Preenchimento"
                    value={data.validacao.responsavelPreenchimentoNome}
                    className="sm:col-span-2"
                  />
                )}
              </div>
            </SoftCard>

            <SoftCard padding="md">
              <h3 className="text-[13px] font-semibold text-[#232529] mb-4">Histórico de Auditoria</h3>
              {auditEvents.length > 0 ? (
                <div className="space-y-3">
                  {auditEvents.map((h) => (
                    <div
                      key={h.id}
                      className="p-3.5 rounded-[16px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13.5px] font-semibold text-[#232529]">{h.acao}</span>
                        <span className="text-[12px] font-mono text-[#6E6E73]">
                          {formatDateTimeNoSeconds(h.data)}
                        </span>
                      </div>
                      {h.detalhes && (
                        <p className="text-[13px] text-[#383B42] mt-1 leading-snug">{h.detalhes}</p>
                      )}
                      {h.usuario && (
                        <p className="text-[12px] text-[#6E6E73] mt-1.5">
                          Responsável: <span className="text-[#232529] font-medium">{h.usuario}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13.5px] text-[#6E6E73]">Sem registos de auditoria adicionais.</p>
              )}
            </SoftCard>
          </div>
        )}
      </div>

      <ContactActionSheet
        isOpen={contactSheetOpen}
        onClose={() => setContactSheetOpen(false)}
        name={schoolName}
        subtitle={directorName ? `Dir. ${directorName}` : natureza}
        phone={data.contactoTelefonico || activeSchool.phone}
        secondaryPhone={data.director?.contacto}
        email={schoolEmail}
      />
    </ModalShell>
  );
};
