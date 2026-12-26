import React, { useState, useMemo } from 'react';
import type { AdminTeacher, TeacherRegistrationData } from '../../types';
import { generateAnalyticalMatrix, generateTeachersCSV } from '../../utils/teacherStorage';
import { SigreIcon } from '../ui/SigreIcon';
import {
  ModalShell,
  SoftCard,
  SoftTabs,
  SoftTableShell,
  StatusPill,
  ActionProgressButton,
} from '../ui/SigrePrimitives';

interface TeacherAnalyticalMatrixModalProps {
  isOpen: boolean;
  onClose: () => void;
  teachers: TeacherRegistrationData[];
}

export const TeacherAnalyticalMatrixModal: React.FC<TeacherAnalyticalMatrixModalProps> = ({
  isOpen,
  onClose,
  teachers,
}) => {
  const [activeTab, setActiveTab] = useState<
    'natureza_formacao' | 'idade_academico' | 'modalidades' | 'regime'
  >('natureza_formacao');

  const matrix = useMemo(() => generateAnalyticalMatrix(teachers), [teachers]);

  const totalComMagisterio = useMemo(
    () => matrix.byNaturezaAndClassificacao.reduce((acc, r) => acc + r.comMagisterioImne, 0),
    [matrix]
  );
  const totalSemMagComForm = useMemo(
    () => matrix.byNaturezaAndClassificacao.reduce((acc, r) => acc + r.semMagisterioComFormacao, 0),
    [matrix]
  );
  const totalSemMagSemForm = useMemo(
    () => matrix.byNaturezaAndClassificacao.reduce((acc, r) => acc + r.semMagisterioSemFormacao, 0),
    [matrix]
  );

  if (!isOpen) return null;

  const handleDownloadCSV = () => {
    const csvContent = generateTeachersCSV(teachers);
    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `Censo_Docentes_Quessua_${new Date().toISOString().substring(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    const { exportTeachersExcel } = await import('../../utils/excelExport');
    const mappedTeachers: AdminTeacher[] = teachers.map((t) => ({
      id: t.id,
      name: t.nomeCompleto,
      phone: t.telefone || '',
      gradeClass: t.niveisLecciona?.map((n) => n.nome).join(', ') || 'Ensino Primário',
      room: 'Sala 01',
      turma: 'Turma A',
      category: t.funcaoCategoria || 'Docente',
      location: t.municipioEscola || 'Quêssua',
      schoolName: t.nomeEscola || '',
      schoolId: t.escolaId,
      presenceRate: 98,
      subject: t.disciplinas || '',
      gender: t.sexo === 'Feminino' ? 'F' : 'M',
      qualification: t.nivelAcademico,
      registrationData: t,
    }));
    await exportTeachersExcel(
      mappedTeachers.length > 0 ? mappedTeachers : undefined,
      `Censo_Docentes_Quessua_${new Date().toISOString().substring(0, 10)}.xlsx`
    );
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      icon="analytics"
      title="Matriz Analítica e Cruzamento Estatístico"
      subtitle="Natureza × Formação Pedagógica × Nível Académico × Faixa Etária × Nível de Ensino"
      headerRight={
        <StatusPill tone="neutral" icon="school">
          {teachers.length} Professores
        </StatusPill>
      }
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <span className="text-[12.5px] text-[#6E6E73]">
            Exportação padronizada compatível com Excel, Google Planilhas e SIGE.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <ActionProgressButton
              variant="secondary"
              size="sm"
              icon="print"
              onClick={handlePrint}
            >
              Imprimir
            </ActionProgressButton>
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
            { id: 'natureza_formacao', label: '1. Natureza × Formação', icon: 'workspace_premium' },
            { id: 'idade_academico', label: '2. Faixa Etária × Académico', icon: 'calendar_month' },
            { id: 'modalidades', label: '3. Níveis / Modalidades', icon: 'layers' },
            { id: 'regime', label: '4. Regime & Validação', icon: 'account_balance' },
          ]}
        />

        {/* TAB 1: Natureza x Formação */}
        {activeTab === 'natureza_formacao' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">
                Tabela de Cruzamento: Natureza da Escola × Formação Pedagógica
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                Distribuição da conformidade pedagógica segundo a gestão da instituição escolar.
              </p>
            </div>

            <SoftTableShell>
              <table className="w-full text-left text-[12.5px] border-collapse">
                <thead>
                  <tr className="bg-[#FBFBFD] text-[#383B42] font-semibold border-b border-[#E8E8ED]">
                    <th className="p-3">Natureza da Escola</th>
                    <th className="p-3 text-center">Com Magistério e IMNE Completo</th>
                    <th className="p-3 text-center">Sem Magistério e com Formação Pedagógica</th>
                    <th className="p-3 text-center">Sem Magistério e sem Formação Pedagógica</th>
                    <th className="p-3 text-center font-bold bg-[#F2F2F7] text-[#232529]">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {matrix.byNaturezaAndClassificacao.map((row) => (
                    <tr key={row.natureza} className="hover:bg-[#FBFBFD] transition-colors">
                      <td className="p-3 font-bold text-[#232529]">
                        <span className="inline-flex items-center gap-2">
                          <SigreIcon name="account_balance" size={15} className="text-[#6E6E73]" />
                          <span>{row.natureza}</span>
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono tabular-nums font-semibold text-[#232529]">
                        {row.comMagisterioImne}
                      </td>
                      <td className="p-3 text-center font-mono tabular-nums font-semibold text-[#232529]">
                        {row.semMagisterioComFormacao}
                      </td>
                      <td className="p-3 text-center font-mono tabular-nums font-semibold text-[#232529]">
                        {row.semMagisterioSemFormacao}
                      </td>
                      <td className="p-3 text-center font-mono tabular-nums font-bold text-[#232529] bg-[#FBFBFD]">
                        {row.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F2F2F7] font-bold text-[#232529] border-t border-[#E8E8ED]">
                    <td className="p-3">Total do Município</td>
                    <td className="p-3 text-center font-mono tabular-nums">{totalComMagisterio}</td>
                    <td className="p-3 text-center font-mono tabular-nums">{totalSemMagComForm}</td>
                    <td className="p-3 text-center font-mono tabular-nums">{totalSemMagSemForm}</td>
                    <td className="p-3 text-center font-mono tabular-nums bg-[#f75142] text-white">
                      {matrix.totalTeachers}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </SoftTableShell>
          </div>
        )}

        {/* TAB 2: Faixa Etária x Nível Académico */}
        {activeTab === 'idade_academico' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">
                Tabela de Cruzamento: Faixa Etária × Nível Académico
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                Faixas oficiais: 18-19, 20-24, 25-29, 30-34, 35-39 e mais de 39 anos.
              </p>
            </div>

            <SoftTableShell>
              <table className="w-full text-left text-[12px] border-collapse">
                <thead>
                  <tr className="bg-[#FBFBFD] text-[#383B42] font-semibold border-b border-[#E8E8ED]">
                    <th className="p-2.5">Faixa Etária</th>
                    <th className="p-2.5 text-center">Até 6.ª</th>
                    <th className="p-2.5 text-center">7.ª–8.ª</th>
                    <th className="p-2.5 text-center">9.ª–10.ª</th>
                    <th className="p-2.5 text-center">11.ª–12.ª</th>
                    <th className="p-2.5 text-center">Bacharelato</th>
                    <th className="p-2.5 text-center bg-[#F2F2F7] text-[#232529]">Licenciado</th>
                    <th className="p-2.5 text-center bg-[#F2F2F7] text-[#232529]">Pós-Licenciado</th>
                    <th className="p-2.5 text-center">Outro</th>
                    <th className="p-2.5 text-center font-bold bg-[#F2F2F7] text-[#232529]">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {matrix.byFaixaEtariaAndNivelAcademico.map((row) => (
                    <tr key={row.faixa} className="hover:bg-[#FBFBFD] transition-colors">
                      <td className="p-2.5 font-bold text-[#232529] font-mono tabular-nums whitespace-nowrap">
                        {row.faixa}
                      </td>
                      <td className="p-2.5 text-center font-mono tabular-nums text-[#383B42]">{row.ate6}</td>
                      <td className="p-2.5 text-center font-mono tabular-nums text-[#383B42]">{row.setimaOitava}</td>
                      <td className="p-2.5 text-center font-mono tabular-nums text-[#383B42]">{row.nonaDecima}</td>
                      <td className="p-2.5 text-center font-mono tabular-nums text-[#383B42]">{row.decimaPrimeiraSegunda}</td>
                      <td className="p-2.5 text-center font-mono tabular-nums text-[#383B42]">{row.bacharelato}</td>
                      <td className="p-2.5 text-center font-mono tabular-nums font-bold text-[#232529] bg-[#FBFBFD]">
                        {row.licenciado}
                      </td>
                      <td className="p-2.5 text-center font-mono tabular-nums font-bold text-[#232529] bg-[#FBFBFD]">
                        {row.posLicenciado}
                      </td>
                      <td className="p-2.5 text-center font-mono tabular-nums text-[#383B42]">{row.outro}</td>
                      <td className="p-2.5 text-center font-mono tabular-nums font-bold text-[#232529] bg-[#FBFBFD]">
                        {row.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SoftTableShell>
          </div>
        )}

        {/* TAB 3: Modalidades de Ensino */}
        {activeTab === 'modalidades' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">
                Distribuição por Nível e Modalidade de Ensino
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                Considera docentes que leccionam em múltiplos níveis simultaneamente.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {matrix.byNivelEnsino.map((item, idx) => (
                <SoftCard
                  key={item.nivelNome}
                  variant="inset"
                  padding="sm"
                  className="flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center font-bold font-mono text-[12px] shrink-0">
                      {idx + 1}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[13px] font-bold text-[#232529] block truncate">
                        {item.nivelNome}
                      </span>
                      <span className="text-[11.5px] text-[#6E6E73]">
                        {item.percent}% do corpo docente municipal
                      </span>
                    </div>
                  </div>
                  <span className="text-[13px] font-bold font-mono tabular-nums bg-white px-3 py-1 rounded-full ring-1 ring-[#E8E8ED] text-[#232529] shrink-0">
                    {item.count} doc.
                  </span>
                </SoftCard>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: Regime & Validação */}
        {activeTab === 'regime' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">
                Regime de Trabalho & Estado de Validação Documental
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                Controlo de servidores efectivos, contratados e processo de homologação.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {matrix.byRegimeTrabalho.map((reg) => (
                <SoftCard key={reg.regime} variant="inset" padding="sm" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[#232529]">{reg.regime}</span>
                    <StatusPill tone="neutral">{reg.count} total</StatusPill>
                  </div>
                  <div className="space-y-1.5 text-[12.5px] pt-2 border-t border-[#E8E8ED]">
                    <div className="flex justify-between items-center text-[#232529]">
                      <span className="text-[#6E6E73]">Habilitações Validadas</span>
                      <span className="font-mono tabular-nums font-bold">{reg.validados}</span>
                    </div>
                    <div className="flex justify-between items-center text-[#232529]">
                      <span className="text-[#6E6E73]">Pendentes / Sem validação</span>
                      <span className="font-mono tabular-nums font-bold text-[#f75142]">
                        {reg.naoValidados}
                      </span>
                    </div>
                  </div>
                </SoftCard>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
