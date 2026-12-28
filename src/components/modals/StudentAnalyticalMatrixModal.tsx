import React, { useState, useMemo } from 'react';
import type { AdminStudent, StudentRegistrationData } from '../../types';
import { generateStudentAnalyticalMatrix, generateStudentsCSV } from '../../utils/studentStorage';
import { SigreIcon } from '../ui/SigreIcon';
import {
  ModalShell,
  SoftCard,
  SoftTabs,
  SoftTableShell,
  StatusPill,
  ActionProgressButton,
} from '../ui/SigrePrimitives';

interface StudentAnalyticalMatrixModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: StudentRegistrationData[];
}

export const StudentAnalyticalMatrixModal: React.FC<StudentAnalyticalMatrixModalProps> = ({
  isOpen,
  onClose,
  students,
}) => {
  const [activeTab, setActiveTab] = useState<'matrix' | 'disabilities' | 'documents'>('matrix');

  const matrix = useMemo(() => generateStudentAnalyticalMatrix(students), [students]);

  const totalPublica = useMemo(
    () => matrix.byNaturezaAndModalidade.reduce((acc, r) => acc + r.publica, 0),
    [matrix]
  );
  const totalPublicoPrivada = useMemo(
    () => matrix.byNaturezaAndModalidade.reduce((acc, r) => acc + r.publicoPrivada, 0),
    [matrix]
  );
  const totalPrivada = useMemo(
    () => matrix.byNaturezaAndModalidade.reduce((acc, r) => acc + r.privada, 0),
    [matrix]
  );

  if (!isOpen) return null;

  const handleDownloadCSV = () => {
    const csvContent = generateStudentsCSV(students);
    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `Matriz_Alunos_Quessua_${new Date().toISOString().substring(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    const { exportStudentsExcel } = await import('../../utils/excelExport');
    const mappedStudents: AdminStudent[] = students.map((s) => ({
      id: s.id || '',
      name: s.nomeCompleto || s.name,
      gender: s.genero === 'F' ? 'F' : 'M',
      gradeClass: s.classeEtapaModulo || s.classe || '',
      room: s.sala || '',
      turma: s.turma || '',
      guardianName: s.encarregado || '',
      location: s.endereco || s.municipio || 'Quêssua',
      presenceRate: 98,
      hasDocuments: s.tipoDocumento !== 'sem Documento',
      documentType: s.tipoDocumento,
      numeroDocumento: s.numeroDocumento,
      dataNascimento: s.dataNascimento,
      idade: s.idade,
      condicaoMatricula: s.condicaoMatricula,
      albinismo: s.albinismo,
      performanceScore: 0,
      schoolName: s.escola || '',
      schoolType: (s.naturezaEscola || 'Pública') as AdminStudent['schoolType'],
      registrationData: s,
    }));
    await exportStudentsExcel(
      mappedStudents.length > 0 ? mappedStudents : undefined,
      `Matriz_Alunos_Quessua_${new Date().toISOString().substring(0, 10)}.xlsx`
    );
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      icon="table_chart"
      title="Matriz Analítica e Estatística de Alunos"
      subtitle="Cruzamento por Natureza, Modalidades Oficiais (A a O), Idades e Ensino Especial"
      headerRight={
        <StatusPill tone="neutral" icon="groups">
          {matrix.totalStudents} Alunos
        </StatusPill>
      }
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <span className="text-[12.5px] text-[#6E6E73]">
            Exportação compatível com Microsoft Excel, Google Planilhas e LibreOffice Calc.
          </span>
          <div className="flex items-center gap-2">
            <ActionProgressButton
              variant="secondary"
              size="sm"
              icon="download"
              busyLabel="A gerar CSV..."
              onClick={handleDownloadCSV}
            >
              Exportar CSV
            </ActionProgressButton>
            <ActionProgressButton
              variant="primary"
              size="sm"
              icon="table_view"
              busyLabel="A exportar..."
              onClick={handleExportExcel}
            >
              Exportar Excel (.xlsx)
            </ActionProgressButton>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <SoftTabs
          size="sm"
          activeId={activeTab}
          onChange={setActiveTab}
          items={[
            { id: 'matrix', label: '1. Natureza × Modalidade (A a O)', icon: 'grid_on' },
            { id: 'disabilities', label: '2. Ensino Especial & Deficiências', icon: 'accessibility_new' },
            { id: 'documents', label: '3. Documentação & Género', icon: 'description' },
          ]}
        />

        {/* TAB 1: NATUREZA × MODALIDADE */}
        {activeTab === 'matrix' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">
                Tabela de Cruzamento: Natureza da Escola × Modalidade de Ensino
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                Distribuição de matrículas por cada uma das 15 modalidades oficiais (A a O).
              </p>
            </div>

            <SoftTableShell>
              <table className="w-full text-left text-[12.5px] border-collapse">
                <thead>
                  <tr className="bg-[#F8F9FA] text-[#383B42] font-semibold border-b border-[#E8E8ED]">
                    <th className="py-3 px-4">Modalidade Oficial</th>
                    <th className="py-3 px-3 text-center">Código</th>
                    <th className="py-3 px-3.5 text-center">Pública</th>
                    <th className="py-3 px-3.5 text-center">Público-Privada</th>
                    <th className="py-3 px-3.5 text-center">Privada</th>
                    <th className="py-3 px-4 text-center bg-[#F3F5F8] text-[#232529]">Total Geral</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {matrix.byNaturezaAndModalidade.map((row) => (
                    <tr key={row.modalidadeKey} className="hover:bg-[#F8F9FA] transition-colors">
                      <td className="py-2.5 px-4 font-semibold text-[#232529]">
                        {row.modalidadeLabel}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-[#6E6E73]">
                        {row.modalidadeCode}
                      </td>
                      <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-semibold text-[#232529]">
                        {row.publica}
                      </td>
                      <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-semibold text-[#232529]">
                        {row.publicoPrivada}
                      </td>
                      <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-semibold text-[#232529]">
                        {row.privada}
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono tabular-nums font-bold text-[#232529] bg-[#F8F9FA]">
                        {row.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F3F5F8] text-[#232529] font-bold text-[12.5px] border-t border-[#E8E8ED]">
                    <td className="py-3 px-4">TOTAIS CONSOLIDADOS</td>
                    <td className="py-3 px-3 text-center text-[#6E6E73]">—</td>
                    <td className="py-3 px-3.5 text-center font-mono tabular-nums">{totalPublica}</td>
                    <td className="py-3 px-3.5 text-center font-mono tabular-nums">{totalPublicoPrivada}</td>
                    <td className="py-3 px-3.5 text-center font-mono tabular-nums">{totalPrivada}</td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums bg-[#E05A4F] text-white">
                      {matrix.totalStudents}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </SoftTableShell>
          </div>
        )}

        {/* TAB 2: ENSINO ESPECIAL & DEFICIÊNCIAS */}
        {activeTab === 'disabilities' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[#232529]">
                  Distribuição de Ensino Especial e Tipos de Deficiência
                </h3>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  Total de alunos com necessidades educativas especiais: {matrix.totalSpecialNeedsStudents}
                </p>
              </div>
              <StatusPill tone="neutral">
                {matrix.totalSpecialNeedsStudents} NEE
              </StatusPill>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <SoftCard variant="inset" padding="sm" className="flex items-center justify-between gap-3">
                <div>
                  <span className="text-[13px] font-bold text-[#232529] block">
                    Alunos com Albinismo
                  </span>
                  <span className="text-[11.5px] text-[#6E6E73]">
                    {matrix.totalAlbinoStudents === 1
                      ? '1 aluno matriculado'
                      : `${matrix.totalAlbinoStudents} alunos matriculados`}
                  </span>
                </div>
                <span className="text-[16px] font-bold font-mono tabular-nums text-[#232529] bg-white px-3 py-1 rounded-full ring-1 ring-[#E8E8ED]">
                  {matrix.totalAlbinoStudents}
                </span>
              </SoftCard>

              {Object.entries(matrix.specialNeedsCounts).map(([disability, count]) => (
                <SoftCard
                  key={disability}
                  variant="inset"
                  padding="sm"
                  className="flex items-center justify-between gap-3"
                >
                  <div>
                    <span className="text-[13px] font-bold text-[#232529] block">{disability}</span>
                    <span className="text-[11.5px] text-[#6E6E73]">
                      {count === 1 ? '1 aluno matriculado' : `${count} alunos matriculados`}
                    </span>
                  </div>
                  <span className="text-[16px] font-bold font-mono tabular-nums text-[#232529] bg-white px-3 py-1 rounded-full ring-1 ring-[#E8E8ED]">
                    {count}
                  </span>
                </SoftCard>
              ))}
            </div>

            <SoftCard variant="inset" padding="sm">
              <h4 className="text-[12.5px] font-bold text-[#232529] mb-1">
                Regra Ministerial de Ensino Especial
              </h4>
              <p className="text-[12.5px] text-[#6E6E73] leading-relaxed">
                Conforme o regulamento municipal de Quêssua, o Ensino Especial atende às categorias de
                deficiência auditiva, intelectual, visual, surdo-cegueira, múltiplas, físico-autista e
                altas habilidades.
              </p>
            </SoftCard>
          </div>
        )}

        {/* TAB 3: DOCUMENTAÇÃO & GÉNERO */}
        {activeTab === 'documents' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">
                Diagnóstico de Documentação de Identificação & Paridade de Género
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                Proporção de alunos com B.I., Cédula, Passaporte ou pendentes de registo de nascimento.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SoftCard variant="inset" padding="sm" className="space-y-3">
                <h4 className="text-[13px] font-bold text-[#232529] flex items-center gap-2">
                  <SigreIcon name="verified_user" size={17} className="text-[#E05A4F]" />
                  <span>Tipos de Documento Apresentados</span>
                </h4>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-white rounded-[16px] ring-1 ring-[#232529]/[0.04]">
                    <span className="font-semibold text-[#232529]">Bilhete de Identidade (B.I.)</span>
                    <span className="font-mono tabular-nums font-bold text-[#232529]">
                      {matrix.byDocumentType.bi}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-white rounded-[16px] ring-1 ring-[#232529]/[0.04]">
                    <span className="font-semibold text-[#232529]">Cédula Pessoal</span>
                    <span className="font-mono tabular-nums font-bold text-[#232529]">
                      {matrix.byDocumentType.cedula}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-white rounded-[16px] ring-1 ring-[#232529]/[0.04]">
                    <span className="font-semibold text-[#232529]">Passaporte</span>
                    <span className="font-mono tabular-nums font-bold text-[#232529]">
                      {matrix.byDocumentType.passaporte}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-[#F3F5F8] rounded-[16px]">
                    <span className="font-semibold text-[#232529]">Sem Documento (Em Processo)</span>
                    <span className="font-mono tabular-nums font-bold text-[#E05A4F]">
                      {matrix.byDocumentType.semDocumento}
                    </span>
                  </div>
                </div>
              </SoftCard>

              <SoftCard variant="inset" padding="sm" className="space-y-3">
                <h4 className="text-[13px] font-bold text-[#232529] flex items-center gap-2">
                  <SigreIcon name="groups" size={17} className="text-[#E05A4F]" />
                  <span>Distribuição por Sexo</span>
                </h4>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-white rounded-[16px] ring-1 ring-[#232529]/[0.04]">
                    <span className="font-semibold text-[#232529]">Feminino (F)</span>
                    <span className="font-mono tabular-nums font-bold text-[#232529]">
                      {matrix.byGender.feminino}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-white rounded-[16px] ring-1 ring-[#232529]/[0.04]">
                    <span className="font-semibold text-[#232529]">Masculino (M)</span>
                    <span className="font-mono tabular-nums font-bold text-[#232529]">
                      {matrix.byGender.masculino}
                    </span>
                  </div>
                  {matrix.byGender.outro > 0 && (
                    <div className="flex items-center justify-between text-[13px] px-3 py-2.5 bg-white rounded-[16px] ring-1 ring-[#232529]/[0.04]">
                      <span className="font-semibold text-[#232529]">Outro</span>
                      <span className="font-mono tabular-nums font-bold text-[#383B42]">
                        {matrix.byGender.outro}
                      </span>
                    </div>
                  )}
                </div>
              </SoftCard>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
