import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Printer,
  Download,
  CheckCircle2,
  Copy,
  Check,
  Building,
  GraduationCap,
  Calendar,
  Phone,
  MapPin,
  FileCheck,
  ShieldCheck,
  BookOpen,
  User,
  Share2,
  FileDown,
  Sparkles,
  AlertCircle
} from 'lucide-react';
import type { StudentRegistrationData } from '../../types';
import {
  getCurricularSubjects,
  formatDataExtenso,
  downloadBoletimHTML,
} from '../../utils/boletimGenerator';
import { exportBoletimToPDF } from '../../utils/boletimPdfExporter';
import {
  AngolaCoatOfArms,
  InstitutionLogo,
  DirectorDigitalSignature,
  BoletimValidationQRCode,
} from '../boletim/BoletimOfficialAssets';
import { resolveSchoolDirectorName } from '../../utils/authApprovalStorage';

interface BoletimMatriculaModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: StudentRegistrationData | null;
  isJustRegistered?: boolean;
  autoExportPdf?: boolean;
}

export const BoletimMatriculaModal: React.FC<BoletimMatriculaModalProps> = ({
  isOpen,
  onClose,
  student,
  isJustRegistered = false,
  autoExportPdf = false,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfStatusMessage, setPdfStatusMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const hasAutoExportedRef = useRef(false);
  const printableRef = useRef<HTMLDivElement>(null);

  const handleExportPDF = useCallback(async () => {
    if (!printableRef.current || !student || isExportingPdf) return;

    setIsExportingPdf(true);
    setExportError(null);
    setPdfStatusMessage('A preparar documento oficial A4...');

    try {
      await exportBoletimToPDF(printableRef.current, {
        studentName: student.nomeCompleto || student.name || 'Aluno',
        matriculaCode: student.codigoMatricula || 'MAT-2025',
        onProgress: (status) => setPdfStatusMessage(status),
      });
      setPdfStatusMessage('PDF descarregado com sucesso!');
      setTimeout(() => setPdfStatusMessage(null), 4000);
    } catch (err) {
      console.error('Falha ao exportar PDF:', err);
      setExportError('Não foi possível gerar o PDF directo. Utilize o botão Imprimir e escolha "Guardar como PDF".');
      setTimeout(() => setExportError(null), 6000);
    } finally {
      setIsExportingPdf(false);
    }
  }, [student, isExportingPdf]);

  // Efeito para acionar a exportação automática do PDF assim que o aluno for cadastrado
  useEffect(() => {
    if (!isOpen || !student) {
      hasAutoExportedRef.current = false;
      return;
    }
    if ((isJustRegistered || autoExportPdf) && !hasAutoExportedRef.current) {
      hasAutoExportedRef.current = true;
      // Pequeno timeout de 600ms para garantir renderização estável dos elementos visuais e fontes
      const timer = setTimeout(() => {
        if (printableRef.current) {
          handleExportPDF();
        }
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [isOpen, student, isJustRegistered, autoExportPdf, handleExportPDF]);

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

  const handleCopyCode = () => {
    if (student.codigoMatricula) {
      navigator.clipboard.writeText(student.codigoMatricula);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-950/80 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200 print:p-0 print:bg-white print:static">
      <div
        className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-auto animate-in zoom-in-95 duration-200 print:shadow-none print:border-none print:w-full print:max-w-none print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ================= BARRA SUPERIOR DE AÇÕES (ESCONDIDA NA IMPRESSÃO) ================= */}
        <div className="bg-[#002133] px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-white shrink-0 print:hidden border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 text-white flex items-center justify-center">
              <FileCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold tracking-tight text-white">
                  Boletim de Matrícula
                </h2>
                <span className="text-[10px] bg-white/15 text-white px-2 py-0.5 rounded-md font-bold uppercase tracking-wider font-mono border border-white/15">
                  {student.codigoMatricula || 'MAT-2026'}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Comprovativo oficial para o Encarregado de Educação
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            {/* BOTÃO EXPORTAR PDF */}
            <button
              type="button"
              onClick={handleExportPDF}
              disabled={isExportingPdf}
              title="Baixar Boletim de Matrícula em PDF"
              className="px-3.5 py-1.5 bg-[#f75142] hover:bg-[#e04436] disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              {isExportingPdf ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{pdfStatusMessage || 'A gerar PDF...'}</span>
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Baixar PDF</span>
                </>
              )}
            </button>

            {/* BOTÃO IMPRIMIR */}
            <button
              type="button"
              onClick={handlePrint}
              title="Imprimir boletim"
              className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-white/15 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>

            {/* BOTÃO COPIAR CÓDIGO */}
            <button
              type="button"
              onClick={handleCopyCode}
              title="Copiar número de matrícula"
              className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 border border-white/10"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5 text-slate-200" />}
              <span className="hidden md:inline">{copiedCode ? 'Copiado' : 'Copiar Nº'}</span>
            </button>

            {/* FECHAR */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
              title="Fechar boletim"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* FEEDBACK DE EXPORTAÇÃO / ERRO SE HOUVER */}
        {exportError && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-2 flex items-center gap-2 text-rose-900 text-xs font-medium print:hidden">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{exportError}</span>
          </div>
        )}

        {/* ALERTA DE SUCESSO DO CADASTRO */}
        {isJustRegistered && (
          <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-2.5 flex items-center justify-between text-slate-900 text-xs font-medium print:hidden flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0" />
              <span>
                <strong>Matrícula Confirmada.</strong> Guarde ou imprima este comprovativo para apresentar na escola.
              </span>
            </div>
            {isExportingPdf && (
              <span className="flex items-center gap-1.5 text-xs text-slate-700 bg-slate-200/70 px-2.5 py-1 rounded-md font-semibold">
                <div className="w-2.5 h-2.5 border-2 border-slate-700 border-t-transparent rounded-full animate-spin" />
                {pdfStatusMessage || 'A transferir PDF...'}
              </span>
            )}
          </div>
        )}

        {/* ================= FOLHA A4 OFICIAL DO BOLETIM (ESTILO DOCUMENTO ESCOLAR) ================= */}
        <div className="p-2.5 sm:p-8 overflow-y-auto overflow-x-auto max-h-[calc(90dvh-80px)] print:max-h-none print:overflow-visible print:p-0 print:m-0 print:bg-white bg-slate-200/70 flex justify-start sm:justify-center">
          <div
            ref={printableRef}
            id="boletim-a4-document"
            style={{ fontFamily: "'Times New Roman', Times, serif" }}
            className="bg-white border-0 rounded-none px-10 py-10 sm:px-14 sm:py-12 shadow-none print:shadow-none print:border-0 w-[794px] min-w-[794px] max-w-[794px] min-h-[1060px] flex flex-col justify-between text-black box-border"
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
                    Direcção Municipal da Educação de {student.municipio || 'Quéssua'}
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
                  <strong className="font-bold">{student.municipio || 'Quéssua'}</strong>, Província de{' '}
                  <strong className="font-bold">{student.provincia || 'Malanje'}</strong>, declara, para os devidos efeitos
                  legais e académicos, que o(a) aluno(a){' '}
                  <strong
                    style={{ color: '#dc2626' }}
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
                    {student.endereco || 'Quéssua'}, Município de {student.municipio || 'Quéssua'}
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
                  <strong className="font-bold">{student.telefone || 'Não informado'}</strong>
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
                  {student.municipio || 'Quéssua'}, aos {dataExtensoEmissao}.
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
        </div>

        {/* ================= RODAPÉ DA JANELA (ESCONDIDO NA IMPRESSÃO) ================= */}
        <div className="bg-slate-50 px-6 py-3 flex items-center justify-between border-t border-slate-200 print:hidden">
          <div className="text-xs text-slate-600 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-slate-700" />
            <span>Pronto para impressão ou envio em PDF.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-[#002133] hover:bg-[#00314d] text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Concluir e Voltar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
