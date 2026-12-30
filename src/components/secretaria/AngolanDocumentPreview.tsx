import React from 'react';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { REPUBLIC_INSIGNIA_SRC } from '../../utils/republicInsignia';
import type { OfficialDocumentContent } from './angolanSchoolDocuments';

interface TwoSignaturesBlockProps {
  leftTitle: string;
  leftName: string;
  leftSignatureUrl?: string;
  rightTitle: string;
  rightName: string;
  rightSignatureUrl?: string;
}

/**
 * Bloco de duas assinaturas digitais oficiais (APENAS assinatura — sem carimbos).
 */
export const TwoSignaturesBlock: React.FC<TwoSignaturesBlockProps> = ({
  leftTitle,
  leftName,
  leftSignatureUrl,
  rightTitle,
  rightName,
  rightSignatureUrl,
}) => (
  <div className="grid grid-cols-2 gap-8 sm:gap-12 pt-6 text-center font-serif">
    <div className="flex flex-col items-center">
      <p className="text-[11px] sm:text-[12px] font-bold text-[#1F1F1F] mb-2">{leftTitle}</p>
      <div className="h-[52px] w-full max-w-[180px] flex items-end justify-center pb-1">
        {leftSignatureUrl ? (
          <img
            src={leftSignatureUrl}
            alt={`Assinatura de ${leftName}`}
            className="max-h-[48px] max-w-[165px] object-contain mix-blend-multiply brightness-0 select-none pointer-events-none"
            draggable={false}
          />
        ) : (
          <span className="text-[10px] text-[#5F6368]/60 italic pb-1">&nbsp;</span>
        )}
      </div>
      <div className="w-full max-w-[190px] border-t border-[#1F1F1F] pt-1.5">
        <p className="text-[11px] text-[#1F1F1F] font-medium">{leftName}</p>
      </div>
    </div>

    <div className="flex flex-col items-center">
      <p className="text-[11px] sm:text-[12px] font-bold text-[#1F1F1F] mb-2">{rightTitle}</p>
      <div className="h-[52px] w-full max-w-[180px] flex items-end justify-center pb-1">
        {rightSignatureUrl ? (
          <img
            src={rightSignatureUrl}
            alt={`Assinatura de ${rightName}`}
            className="max-h-[48px] max-w-[165px] object-contain mix-blend-multiply brightness-0 select-none pointer-events-none"
            draggable={false}
          />
        ) : (
          <span className="text-[10px] text-[#5F6368]/60 italic pb-1">&nbsp;</span>
        )}
      </div>
      <div className="w-full max-w-[190px] border-t border-[#1F1F1F] pt-1.5">
        <p className="text-[11px] text-[#1F1F1F] font-medium">{rightName}</p>
      </div>
    </div>
  </div>
);

interface AngolanDocumentPreviewProps {
  content: OfficialDocumentContent;
  expanded?: boolean;
  onToggleExpand?: () => void;
  compact?: boolean;
}

const DocumentSheetBody: React.FC<{ content: OfficialDocumentContent }> = ({ content }) => (
  <article className="bg-white text-[#1F1F1F] w-full max-w-[794px] mx-auto border border-[#E1E3E8] rounded-lg shadow-[0_6px_28px_rgba(31,31,31,0.06)] px-6 sm:px-12 py-8 sm:py-11 font-serif">
    {/* Cabeçalho Oficial República de Angola */}
    <div className="flex flex-col items-center text-center">
      <img
        src={REPUBLIC_INSIGNIA_SRC}
        alt="Insígnia da República de Angola"
        className="w-12 h-12 sm:w-14 sm:h-14 object-contain mb-2.5 select-none pointer-events-none"
        draggable={false}
      />
      {content.headerLines.map((line, idx) => (
        <p
          key={`${line}-${idx}`}
          className={
            idx === 0
              ? 'text-[11.5px] sm:text-[12.5px] font-bold tracking-[0.08em] text-[#1F1F1F]'
              : idx === content.headerLines.length - 1
                ? 'text-[11px] sm:text-[12px] font-bold text-[#1F1F1F] mt-0.5'
                : 'text-[10px] sm:text-[10.5px] tracking-[0.03em] text-[#3C4043]'
          }
        >
          {line}
        </p>
      ))}
    </div>

    <div className="my-4 border-t-[2px] border-b border-[#1F1F1F] h-[4px]" />

    {/* Título */}
    <div className="text-center my-5">
      <h2 className="text-[14px] sm:text-[16px] font-bold tracking-[0.04em] text-[#1F1F1F]">
        {content.title}
      </h2>
      {content.subtitle && (
        <p className="text-[11px] italic text-[#5F6368] mt-1 font-sans">{content.subtitle}</p>
      )}
    </div>

    {/* Caixa de Identificação do Aluno */}
    <div className="rounded-md border border-[#D0D5DD] bg-[#F8F9FB] px-4 py-3 mb-5 font-sans grid grid-cols-1 sm:grid-cols-12 gap-y-2.5 gap-x-4 text-left">
      <div className="sm:col-span-7">
        <p className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[#5F6368]">
          Nome do(a) Aluno(a)
        </p>
        <p className="text-[12.5px] font-semibold text-[#1F1F1F] mt-0.5">{content.studentName}</p>
      </div>
      <div className="sm:col-span-5">
        <p className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[#5F6368]">
          Documento / B.I.
        </p>
        <p className="text-[12px] text-[#1F1F1F] mt-0.5 font-mono">{content.studentBi}</p>
      </div>
      <div className="sm:col-span-4">
        <p className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[#5F6368]">
          Classe / Turma
        </p>
        <p className="text-[12px] text-[#1F1F1F] mt-0.5">
          {content.gradeClass} · Turma {content.turma}
        </p>
      </div>
      <div className="sm:col-span-3">
        <p className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[#5F6368]">Turno</p>
        <p className="text-[12px] text-[#1F1F1F] mt-0.5">{content.shift}</p>
      </div>
      <div className="sm:col-span-5">
        <p className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[#5F6368]">
          Processo N.º
        </p>
        <p className="text-[12px] text-[#1F1F1F] mt-0.5 font-mono">{content.processNumber}</p>
      </div>
    </div>

    {/* Corpo textual */}
    <div className="space-y-3 text-[12.5px] sm:text-[13.5px] leading-[1.7] text-[#1F1F1F] text-justify">
      {content.bodyParagraphs.map((para, i) => (
        <p key={i}>{para}</p>
      ))}
    </div>

    {/* Tabela de notas / disciplinas */}
    {content.showGradesTable && content.subjects.length > 0 && (
      <div className="mt-5 font-sans overflow-x-auto">
        <table className="w-full border-collapse text-[11px] sm:text-[11.5px]">
          <thead>
            <tr className="bg-[#F3F5F8] text-[#1F1F1F]">
              <th className="border border-[#C8CCD2] px-2.5 py-2 text-left font-bold">
                Disciplina
              </th>
              <th className="border border-[#C8CCD2] px-2 py-2 text-center font-bold w-14">
                1.º T
              </th>
              <th className="border border-[#C8CCD2] px-2 py-2 text-center font-bold w-14">
                2.º T
              </th>
              <th className="border border-[#C8CCD2] px-2 py-2 text-center font-bold w-14">
                3.º T
              </th>
              <th className="border border-[#C8CCD2] px-2 py-2 text-center font-bold w-16">
                Final
              </th>
              <th className="border border-[#C8CCD2] px-2 py-2 text-center font-bold w-28">
                Situação
              </th>
            </tr>
          </thead>
          <tbody>
            {content.subjects.map((row) => (
              <tr key={row.subject} className="bg-white">
                <td className="border border-[#D7DBE0] px-2.5 py-1.5 font-medium text-[#1F1F1F]">
                  {row.subject}
                </td>
                <td className="border border-[#D7DBE0] px-2 py-1.5 text-center tabular-nums">
                  {row.t1.toFixed(1)}
                </td>
                <td className="border border-[#D7DBE0] px-2 py-1.5 text-center tabular-nums">
                  {row.t2.toFixed(1)}
                </td>
                <td className="border border-[#D7DBE0] px-2 py-1.5 text-center tabular-nums">
                  {row.t3.toFixed(1)}
                </td>
                <td className="border border-[#D7DBE0] px-2 py-1.5 text-center font-bold tabular-nums">
                  {row.final.toFixed(1)}
                </td>
                <td className="border border-[#D7DBE0] px-2 py-1.5 text-center text-[10.5px]">
                  {row.status}
                </td>
              </tr>
            ))}
            <tr className="bg-[#F8F9FB]">
              <td
                colSpan={4}
                className="border border-[#C8CCD2] px-2.5 py-2 font-bold text-[#1F1F1F]"
              >
                Média Geral: {content.overallAverage.toFixed(1)} ({content.overallAverageWord})
              </td>
              <td
                colSpan={2}
                className="border border-[#C8CCD2] px-2.5 py-2 text-center font-bold text-[#1F1F1F]"
              >
                {content.finalResultLabel}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    )}

    {/* Bloco especial Convocatória */}
    {content.type === 'convocatoria_encarregado' && (
      <div className="mt-5 rounded-lg border border-[#E05A4F]/50 bg-[#FEF6F5] px-4 py-3 font-sans grid grid-cols-1 sm:grid-cols-3 gap-2 text-[12px]">
        <div>
          <span className="font-bold text-[#5F6368] uppercase text-[10px] block">Data</span>
          <span className="font-semibold text-[#1F1F1F]">
            {content.meetingDate || content.issueDateNumeric}
          </span>
        </div>
        <div>
          <span className="font-bold text-[#5F6368] uppercase text-[10px] block">Hora</span>
          <span className="font-semibold text-[#1F1F1F]">{content.meetingTime || '09:00'}</span>
        </div>
        <div>
          <span className="font-bold text-[#5F6368] uppercase text-[10px] block">Local</span>
          <span className="font-semibold text-[#1F1F1F]">
            {content.meetingLocation || content.schoolName}
          </span>
        </div>
      </div>
    )}

    {/* Local e Data */}
    <p className="text-center italic text-[12px] text-[#3C4043] mt-9">
      {content.municipality}, {content.issueDateLong}.
    </p>

    {/* Duas Assinaturas (SEM carimbos) */}
    <TwoSignaturesBlock
      leftTitle={content.leftSignerTitle}
      leftName={content.leftSignerName}
      leftSignatureUrl={content.leftSignatureUrl}
      rightTitle={content.rightSignerTitle}
      rightName={content.rightSignerName}
      rightSignatureUrl={content.rightSignatureUrl}
    />

    {/* Rodapé com barra coral */}
    <div className="mt-9 pt-3 border-t border-[#E1E3E8] flex items-center justify-between gap-3 font-sans text-[10.5px] text-[#5F6368]">
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-[3px] h-3.5 bg-[#E05A4F] shrink-0 rounded-full" />
        <span className="truncate">{content.footerNote}</span>
      </div>
      <span className="shrink-0">página 1 de 1</span>
    </div>
  </article>
);

export const AngolanDocumentPreview: React.FC<AngolanDocumentPreviewProps> = ({
  content,
  expanded = false,
  onToggleExpand,
  compact = false,
}) => {
  return (
    <>
      <div className="relative">
        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            className="mb-3 inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-[#E1E3E8] bg-white text-[12px] font-medium text-[#1F1F1F] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
          >
            {expanded ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                Reduzir pré-visualização
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                Expandir A4
              </>
            )}
          </button>
        )}

        <div className={compact ? 'max-h-[560px] overflow-auto rounded-xl bg-[#F3F5F8] p-3 sm:p-5 border border-[#E1E3E8]' : 'rounded-xl bg-[#F3F5F8] p-3 sm:p-6 border border-[#E1E3E8]'}>
          <DocumentSheetBody content={content} />
        </div>
      </div>

      {expanded && onToggleExpand && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pré-visualização expandida do documento oficial"
          className="fixed inset-0 z-[140] bg-[#232529]/55 flex items-center justify-center p-3 sm:p-6"
          onClick={onToggleExpand}
        >
          <div
            className="relative w-full max-w-[880px] max-h-[92vh] overflow-y-auto rounded-2xl bg-[#F3F5F8] p-4 sm:p-6 border border-[#E1E3E8] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <p className="text-[13.5px] font-semibold text-[#1F1F1F]">
                Pré-visualização A4 — {content.meta.label}
              </p>
              <button
                type="button"
                onClick={onToggleExpand}
                aria-label="Fechar pré-visualização"
                className="w-9 h-9 rounded-xl bg-white border border-[#E1E3E8] flex items-center justify-center text-[#1F1F1F] hover:bg-[#F3F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <DocumentSheetBody content={content} />
          </div>
        </div>
      )}
    </>
  );
};
