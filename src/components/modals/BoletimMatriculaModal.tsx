import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { StudentRegistrationData } from '../../types';
import { formatDataExtenso } from '../../utils/boletimGenerator';
import { exportBoletimToPDF } from '../../utils/boletimPdfExporter';
import { AngolaCoatOfArms } from '../boletim/BoletimOfficialAssets';
import { resolveSchoolDirectorName } from '../../utils/authApprovalStorage';
import { SigreIcon } from '../ui/SigreIcon';
import { ActionProgressButton, acquireModalBodyScrollLock } from '../ui/SigrePrimitives';
import { useModalStackEntry } from '../../utils/modalStack';
import { NativeBottomSheet, useIsMobileViewport } from '../mobile-native';
import { A4ScaledPreviewShell } from '../documents/A4ScaledPreviewShell';
import { InstitutionalSealCard } from '../common/InstitutionalSealCard';
import { triggerHaptic } from '../../utils/haptics';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';

interface BoletimMatriculaModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: StudentRegistrationData | null;
  isJustRegistered?: boolean;
  autoExportPdf?: boolean;
}

const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1060;

export const BoletimMatriculaModal: React.FC<BoletimMatriculaModalProps> = ({
  isOpen,
  onClose,
  student,
  isJustRegistered = false,
  autoExportPdf = false,
}) => {
  const isMobile = useIsMobileViewport();
  const [copiedCode, setCopiedCode] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<number>(0);
  const [pdfStatusMessage, setPdfStatusMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [issuedSeal, setIssuedSeal] = useState<{ timestampIso: string } | null>(null);

  const hasAutoExportedRef = useRef(false);
  const printableRef = useRef<HTMLDivElement>(null);

  const handleExportPDF = useCallback(async () => {
    if (!printableRef.current || !student || isExportingPdf) return;

    setIsExportingPdf(true);
    setExportError(null);
    setPdfProgress(15);
    setPdfStatusMessage('A preparar documento A4...');

    try {
      await exportBoletimToPDF(printableRef.current, {
        studentName: student.nomeCompleto || student.name || 'Aluno',
        matriculaCode: student.codigoMatricula || 'MAT-2026',
        onProgress: (status) => {
          setPdfStatusMessage(status);
          const lower = status.toLowerCase();
          if (lower.includes('render') || lower.includes('imagem') || lower.includes('captur')) {
            setPdfProgress(55);
          } else if (lower.includes('gerar') || lower.includes('pdf') || lower.includes('montar')) {
            setPdfProgress(82);
          }
        },
      });
      setPdfProgress(100);
      setPdfStatusMessage('PDF transferido');
      triggerHaptic('seal');
      setIssuedSeal({ timestampIso: new Date().toISOString() });
      setTimeout(() => {
        setPdfStatusMessage(null);
        setPdfProgress(0);
      }, 2500);
    } catch (err) {
      triggerHaptic('warning');
      setExportError(
        getUserFriendlyExportError(
          err,
          'Não foi possível gerar o PDF directo. Use "Imprimir" e escolha "Guardar como PDF".'
        )
      );
      setPdfProgress(0);
      setTimeout(() => setExportError(null), 6000);
    } finally {
      setIsExportingPdf(false);
    }
  }, [student, isExportingPdf]);

  // Only auto-export when explicitly requested (never slow down student registration view opening)
  useEffect(() => {
    if (!isOpen || !student) {
      hasAutoExportedRef.current = false;
      return;
    }
    if (autoExportPdf && !hasAutoExportedRef.current) {
      hasAutoExportedRef.current = true;
      const timer = setTimeout(() => {
        if (printableRef.current) {
          handleExportPDF();
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isOpen, student, autoExportPdf, handleExportPDF]);

  // Reset seal state when modal closes or switches student
  useEffect(() => {
    if (!isOpen) setIssuedSeal(null);
  }, [isOpen, student?.codigoMatricula]);

  const { zIndex: desktopStackZ } = useModalStackEntry({
    isOpen: isOpen && !isMobile,
    onClose,
    baseZIndex: 130,
  });

  // Lock body scroll (desktop only; NativeBottomSheet manages mobile)
  useEffect(() => {
    if (!isOpen || isMobile) return;
    return acquireModalBodyScrollLock();
  }, [isOpen, isMobile]);

  if (!isOpen || !student) return null;

  const dataExtensoEmissao = formatDataExtenso(new Date().toISOString().substring(0, 10));
  const dataExtensoNasc = formatDataExtenso(student.dataNascimento);
  const schoolDirectorName = resolveSchoolDirectorName(null, student.escola);
  const rawGuardian = (student.encarregado || '').trim();
  const guardianDisplayName =
    rawGuardian &&
    rawGuardian.toLowerCase() !== 'encarregado de educação' &&
    rawGuardian.toLowerCase() !== 'encarregado de educacao' &&
    rawGuardian.toLowerCase() !== 'o(a) encarregado(a) de educação' &&
    rawGuardian.toLowerCase() !== 'não informado'
      ? rawGuardian
      : (student.nomePai || student.nomeMae || rawGuardian || 'Responsável Legal').trim();

  const handlePrint = () => {
    window.print();
  };

  const handleCopyCode = async () => {
    if (!student.codigoMatricula) return;
    try {
      await navigator.clipboard.writeText(student.codigoMatricula);
      triggerHaptic('seal');
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      triggerHaptic('warning');
      setExportError('Não foi possível copiar o código automaticamente. Seleccione-o manualmente.');
      setTimeout(() => setExportError(null), 4000);
    }
  };

  const sharedDocumentCanvas = (
    <>
      {/* Barra fina de progresso de PDF (quando activa) */}
      {(isExportingPdf || pdfStatusMessage) && (
        <div className="bg-[#FFFFFF] border-b border-[#E8E8ED] px-4 sm:px-6 py-2 shrink-0 print:hidden">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <div className="flex-1 h-1.5 bg-[#E8E8ED] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#E05A4F] rounded-full transition-[width] duration-200"
                style={{ width: `${pdfProgress || (pdfStatusMessage ? 100 : 0)}%` }}
              />
            </div>
            <span className="text-[11.5px] font-medium text-[#383B42] tabular-nums shrink-0">
              {pdfStatusMessage} {pdfProgress > 0 ? `${pdfProgress}%` : ''}
            </span>
          </div>
        </div>
      )}

      {/* Erro de exportação se houver */}
      {exportError && (
        <div className="bg-[#E05A4F]/10 border-b border-[#E05A4F]/20 px-4 sm:px-6 py-2 flex items-center justify-center gap-2 text-[#E05A4F] text-[12.5px] font-medium shrink-0 print:hidden">
          <SigreIcon name="error" size={16} hoverEffect="none" />
          <span>{exportError}</span>
        </div>
      )}

      {/* Área principal bem enquadrada com folha A4 centrada e responsiva */}
      <main
        className="flex-1 overflow-auto bg-[#F3F5F8] px-2.5 py-4 sm:px-6 sm:py-6 overscroll-contain print:p-0 print:m-0 print:bg-white print:overflow-visible"
      >
        {issuedSeal && (
          <div className="max-w-3xl mx-auto mb-4 print:hidden">
            <InstitutionalSealCard
              variant="success"
              badgeLabel="BOLETIM EMITIDO EM PDF"
              title="Boletim Oficial de Matrícula Exportado"
              subtitle={`${student.nomeCompleto || student.name} · ${student.classeEtapaModulo || student.classe || 'Classe'}`}
              metrics={[
                { label: 'Código', value: student.codigoMatricula || 'MAT-2026', tone: 'neutral' },
                { label: 'Turma', value: student.turma || 'Turma A', tone: 'neutral' },
              ]}
              signerName={schoolDirectorName}
              signerRole="Director(a) da Escola"
              schoolName={student.escola || 'Escola Oficial'}
              timestampIso={issuedSeal.timestampIso}
              authenticityCode={student.codigoMatricula || 'MAT-2026'}
              primaryAction={{
                label: 'Imprimir A4',
                icon: 'print',
                onClick: handlePrint,
              }}
              secondaryAction={{
                label: 'Concluir',
                icon: 'check',
                onClick: onClose,
              }}
            />
          </div>
        )}

        <A4ScaledPreviewShell
          orientation="portrait"
          baseWidthPx={A4_WIDTH_PX}
          title="Boletim de Matrícula"
          onPrint={handlePrint}
        >
          <div
            ref={printableRef}
            id="boletim-a4-document"
            style={{ fontFamily: "'Times New Roman', Times, serif" }}
            className="bg-white border-0 rounded-none px-10 py-10 sm:px-14 sm:py-12 shadow-[0_12px_40px_-14px_rgba(35,37,41,0.18)] ring-1 ring-[#1E2024]/[0.06] print:shadow-none print:ring-0 print:border-0 w-[794px] min-w-[794px] max-w-[794px] min-h-[1060px] flex flex-col justify-between text-black box-border print:w-full print:min-w-0 print:max-w-none"
          >
              {/* BLOCO SUPERIOR E CORPO DO DOCUMENTO (FLUXO CONTÍNUO E PROPORCIONAL) */}
              <div className="flex flex-col">
                {/* 1. CABEÇALHO OFICIAL PADRÃO DOCUMENTO ESCOLAR A4 */}
                <div className="grid grid-cols-12 items-start gap-3">
                  {/* Canto Superior Esquerdo: Visto da Direcção */}
                  <div className="col-span-3 flex flex-col items-center justify-start text-center pt-3">
                    <p className="text-[13px] font-bold uppercase tracking-wide text-black leading-tight">
                      Visto
                    </p>
                    <p className="text-[12px] font-bold uppercase text-black leading-tight mt-0.5">
                      O Director da Escola
                    </p>
                    <div className="w-36 border-b border-black mt-8 mb-1.5" />
                    <span className="text-[11px] font-bold text-black leading-tight">
                      {schoolDirectorName}
                    </span>
                  </div>

                  {/* Centro: Insígnia e Cabeçalho Institucional da Escola */}
                  <div className="col-span-6 flex flex-col items-center text-center px-1">
                    <AngolaCoatOfArms size={62} />
                    <p className="text-[14px] font-bold uppercase tracking-wider text-black mt-2 leading-[1.35]">
                      República de Angola
                    </p>
                    <p className="text-[14px] font-bold uppercase tracking-wide text-black leading-[1.35]">
                      Ministério da Educação
                    </p>
                    <p className="text-[14px] font-bold uppercase text-black leading-[1.35]">
                      Governo Provincial de {student.provincia || 'Malanje'}
                    </p>
                    <p className="text-[14px] font-bold uppercase text-black leading-[1.35]">
                      Direcção Municipal da Educação de {student.municipio || 'Quêssua'}
                    </p>
                    <h1 className="text-[16px] font-bold uppercase tracking-wide text-black mt-2 pt-0.5 leading-snug">
                      {student.escola || 'Escola Oficial'}
                    </h1>
                  </div>

                  {/* Canto Superior Direito: Fotografia 3x4 Tipo Passe */}
                  <div className="col-span-3 flex justify-end pt-1">
                    <div className="w-[100px] h-[130px] border border-black bg-white flex flex-col items-center justify-center p-1 text-center overflow-hidden">
                      {student.foto ? (
                        <img
                          src={student.foto}
                          alt={student.nomeCompleto || student.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[11px] font-normal uppercase text-black leading-snug">
                          Fotografia
                          <br />
                          Tipo Passe
                          <br />
                          (3x4)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Título Oficial do Documento A4 */}
                <div className="mt-8 mb-6 text-center">
                  <h2 className="text-[18px] font-bold uppercase tracking-[0.12em] text-black leading-tight">
                    Boletim Oficial de Matrícula
                  </h2>
                </div>

                {/* 2. CORPO DECLARATIVO EM PARÁGRAFOS UNIFORMES (12pt / 16px Times New Roman) */}
                <div className="space-y-5 text-[16px] text-black leading-[1.85] text-justify">
                  <p className="indent-10">
                    A Direcção da instituição de ensino{' '}
                    <strong className="uppercase font-bold">
                      {student.escola || 'Escola Oficial'}
                    </strong>
                    , afecta à Direcção Municipal da Educação de{' '}
                    <strong className="font-bold">{student.municipio || 'Quêssua'}</strong>, Província de{' '}
                    <strong className="font-bold">{student.provincia || 'Malanje'}</strong>, declara, para os devidos efeitos
                    legais e académicos, que o(a) aluno(a){' '}
                    <strong
                      style={{ color: '#C94237' }}
                      className="uppercase text-red-600 print:text-red-600 font-bold"
                    >
                      {student.nomeCompleto || student.name}
                    </strong>
                    , do sexo{' '}
                    <strong className="font-bold">
                      {student.genero === 'F'
                        ? 'Feminino'
                        : student.genero === 'M'
                        ? 'Masculino'
                        : 'Não especificado'}
                    </strong>
                    , nascido(a) aos <strong className="font-bold">{dataExtensoNasc}</strong>
                    {student.idade ? (
                      <>
                        {' '}
                        (com <strong className="font-bold">{student.idade} anos de idade</strong>)
                      </>
                    ) : null}
                    , portador(a) do documento de identificação{' '}
                    <strong className="font-bold">
                      {student.tipoDocumento === 'sem Documento' || !student.numeroDocumento
                        ? 'Sem documento registado no acto'
                        : `${student.tipoDocumento || 'B.I.'} n.º ${student.numeroDocumento}`}
                    </strong>
                    , residente em{' '}
                    <strong className="font-bold">
                      {student.endereco || 'Quêssua'}, Município de {student.municipio || 'Quêssua'}
                    </strong>
                    , foi regularmente <strong className="font-bold">matriculado(a)</strong> na{' '}
                    <strong className="font-bold">
                      {student.classeEtapaModulo || student.classe || '1.ª Classe'}
                    </strong>
                    , inserido(a) na <strong className="font-bold">{student.turma || 'Turma A'}</strong>,{' '}
                    <strong className="font-bold">
                      {student.sala || 'Sala n.º 01'}
                    </strong>
                    , no período da <strong className="font-bold">{student.periodo || student.turno || 'Manhã'}</strong>
                    {student.modalidadeLabel ? (
                      <>
                        , na modalidade de <strong className="font-bold">{student.modalidadeLabel}</strong>
                      </>
                    ) : null}{' '}
                    desta instituição de ensino (<strong className="font-bold">{student.escola || 'Escola Oficial'}</strong>),
                    para o <strong className="font-bold">Ano Lectivo 2026 / 2027</strong>, sob o Processo de Matrícula n.º{' '}
                    <strong className="font-bold">{student.codigoMatricula || 'MAT-2026-0001'}</strong>.
                  </p>

                  <p className="indent-10">
                    Mais se informa que o(a) referido(a) educando(a) se encontra sob a responsabilidade
                    directa do(a) seu(sua) Encarregado(a) de Educação, o(a) Sr.(a){' '}
                    <strong className="uppercase font-bold">{guardianDisplayName}</strong>, na
                    qualidade de <strong className="font-bold">{student.parentescoEncarregado || 'Responsável Legal'}</strong>,
                    com o contacto telefónico registado n.º{' '}
                    <strong className="font-bold">{student.telefone || '—'}</strong>
                    {student.necessidadesEspeciais && student.necessidadesEspeciais !== 'Nenhuma' ? (
                      <>
                        , tendo sido igualmente registada a condição de acompanhamento pedagógico especial:{' '}
                        <strong className="font-bold">{student.necessidadesEspeciais}</strong>
                      </>
                    ) : null}
                    {student.albinismo ? (
                      <>
                        , registando-se condição de <strong className="font-bold">albinismo</strong> para
                        acompanhamento escolar adequado
                      </>
                    ) : null}
                    .
                  </p>

                  <p className="indent-10">
                    Por ser verdade e para constar junto das autoridades escolares, administrativas e do
                    Encarregado de Educação, garantindo a vaga lectiva, a frequência regular às aulas e os
                    direitos académicos do(a) estudante no presente ano lectivo, mandou-se passar o presente
                    Boletim Oficial de Matrícula, que vai devidamente assinado e autenticado por esta Direcção.
                  </p>
                </div>

                {/* 3. LOCAL E DATA */}
                <div className="mt-8 text-center">
                  <p className="text-[16px] font-normal text-black">
                    {student.municipio || 'Quêssua'}, aos {dataExtensoEmissao}.
                  </p>
                </div>
              </div>

              {/* 4. BLOCO DE ASSINATURAS NO RODAPÉ DO DOCUMENTO A4 */}
              <div className="pt-12 pb-4 grid grid-cols-2 gap-12 text-center text-black">
                <div>
                  <p className="text-[12px] font-bold uppercase text-black" style={{ marginBottom: '36px' }}>
                    O(A) Encarregado(a) de Educação
                  </p>
                  <div
                    style={{
                      width: '250px',
                      maxWidth: '100%',
                      borderBottom: '1.5px solid #000000',
                      margin: '0 auto 6px auto',
                      height: '2px',
                    }}
                  />
                  <span className="block text-[14px] font-bold text-black leading-snug">
                    {guardianDisplayName}
                  </span>
                </div>

                <div>
                  <p className="text-[12px] font-bold uppercase text-black" style={{ marginBottom: '36px' }}>
                    O Director da Escola
                  </p>
                  <div
                    style={{
                      width: '250px',
                      maxWidth: '100%',
                      borderBottom: '1.5px solid #000000',
                      margin: '0 auto 6px auto',
                      height: '2px',
                    }}
                  />
                  <span className="block text-[14px] font-bold text-black leading-snug">
                    {schoolDirectorName}
                  </span>
                </div>
              </div>
          </div>
        </A4ScaledPreviewShell>
      </main>
    </>
  );

  if (isMobile) {
    return (
      <NativeBottomSheet
        id="boletim-workspace"
        isOpen={isOpen}
        onClose={onClose}
        printClean
        zIndexClass="z-[100]"
        title="Boletim de Matrícula"
        subtitle={`${student.nomeCompleto || student.name}, ${student.codigoMatricula || 'MAT-2026'}`}
        bodyClassName="flex-1 flex flex-col min-h-0 overflow-hidden p-0 bg-[#F2F2F7]"
        footer={
          <div className="flex items-center gap-2 w-full">
            <button
              type="button"
              onClick={handlePrint}
              className="h-11 px-4 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <SigreIcon name="print" size={18} hoverEffect="none" />
              <span>Imprimir</span>
            </button>
            <ActionProgressButton
              type="button"
              variant="primary"
              size="md"
              actionKey={`boletim-pdf-${student.codigoMatricula || 'mat'}`}
              onClick={handleExportPDF}
              busy={isExportingPdf}
              progress={pdfProgress}
              label="Transferir PDF"
              busyLabel={pdfProgress > 0 ? `${pdfProgress}%` : 'A gerar...'}
              icon={<SigreIcon name="download" size={18} hoverEffect="none" />}
              className="flex-1 h-11"
            />
          </div>
        }
      >
        {sharedDocumentCanvas}
      </NativeBottomSheet>
    );
  }

  const modalNode = (
    <div
      id="boletim-workspace"
      data-modal-shell="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-label="Boletim de Matrícula"
      style={{ zIndex: desktopStackZ }}
      className="fixed inset-0 z-[100] bg-[#F2F2F7] flex flex-col overflow-hidden animate-in fade-in duration-150 print:static print:inset-auto print:bg-white print:overflow-visible"
    >
      {/* Barra superior limpa de espaço de trabalho (oculta na impressão) */}
      <header className="bg-[#FFFFFF] border-b border-[#E8E8ED] px-4 sm:px-6 h-16 flex items-center justify-between gap-3 shrink-0 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Voltar"
            title="Voltar"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] flex items-center justify-center shrink-0 transition cursor-pointer"
          >
            <SigreIcon name="arrow_back" size={18} />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-[15px] font-bold tracking-tight text-[#232529] truncate">
                Boletim de Matrícula
              </h2>
              {isJustRegistered && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] text-[11px] font-semibold shrink-0">
                  <SigreIcon name="check_circle" size={13} hoverEffect="none" />
                  Registado
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 min-w-0 text-[12px] text-[#6E6E73]">
              <span className="truncate">{student.nomeCompleto || student.name}</span>
              <button
                type="button"
                onClick={handleCopyCode}
                title="Copiar código de matrícula"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#383B42] hover:text-[#E05A4F] transition cursor-pointer shrink-0"
              >
                <span>{student.codigoMatricula || 'MAT-2026'}</span>
                <SigreIcon
                  name={copiedCode ? 'check' : 'content_copy'}
                  size={13}
                  hoverEffect="none"
                />
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrint}
            title="Imprimir boletim"
            className="h-9 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[12.5px] font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
          >
            <SigreIcon name="print" size={17} hoverEffect="none" />
            <span className="hidden sm:inline">Imprimir</span>
          </button>

          <ActionProgressButton
            type="button"
            variant="primary"
            size="sm"
            actionKey={`boletim-pdf-desktop-${student.codigoMatricula || 'mat'}`}
            onClick={handleExportPDF}
            busy={isExportingPdf}
            progress={pdfProgress}
            label="Transferir PDF"
            busyLabel={pdfProgress > 0 ? `${pdfProgress}%` : 'A gerar...'}
            icon={<SigreIcon name="download" size={17} hoverEffect="none" />}
          />

          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex h-9 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[12.5px] font-semibold transition cursor-pointer items-center"
          >
            Concluir
          </button>
        </div>
      </header>

      {sharedDocumentCanvas}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
