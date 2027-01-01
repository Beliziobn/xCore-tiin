/**
 * Motor oficial da Secretaria Escolar — 6 documentos escolares angolanos (MED / Quêssua).
 * Regra estrita: APENAS assinatura digital (sem carimbos).
 */
import {
  drawTrackedParagraph,
  drawTrackedText,
  PDF_TRACKING,
} from '../../utils/pdfTypography';

export type IssuedDocType =
  | 'declaracao_matricula'
  | 'boletim_notas'
  | 'certificado_habilitacoes'
  | 'guia_transferencia'
  | 'historico_escolar'
  | 'convocatoria_encarregado';

export interface SecretariatDocMeta {
  id: IssuedDocType;
  label: string;
  shortLabel: string;
  support: 'Papel Timbrado' | 'Impresso Oficial';
  slaLabel: string;
  description: string;
  defaultPurpose: string;
  purposePresets: string[];
  requiresDestinationSchool?: boolean;
  requiresMeetingDetails?: boolean;
  changesStudentStatusToTransferred?: boolean;
}

export const DOC_TYPE_META: Record<IssuedDocType, SecretariatDocMeta> = {
  declaracao_matricula: {
    id: 'declaracao_matricula',
    label: 'Declaração de Matrícula e Frequência',
    shortLabel: 'Declaração',
    support: 'Papel Timbrado',
    slaLabel: 'SLA 24h',
    description: 'Comprova matrícula activa, classe, turma, turno e frequência regular do aluno.',
    defaultPurpose: 'Efeitos de abono de família e comprovação escolar',
    purposePresets: [
      'Efeitos de abono de família e comprovação escolar',
      'Instrução de processo de bolsa de estudos',
      'Abertura ou actualização de conta bancária',
      'Efeitos de saúde / assistência médica',
      'Apresentação junto da entidade patronal do encarregado',
    ],
  },
  boletim_notas: {
    id: 'boletim_notas',
    label: 'Boletim Individual de Notas Trimestrais',
    shortLabel: 'Boletim',
    support: 'Impresso Oficial',
    slaLabel: 'Imediato',
    description: 'Apresenta o aproveitamento pedagógico trimestral (MAC, NPP, NPT e Média).',
    defaultPurpose: 'Acompanhamento pedagógico pelo Encarregado de Educação',
    purposePresets: [
      'Acompanhamento pedagógico pelo Encarregado de Educação',
      'Reunião trimestral de avaliação escolar',
      'Comprovação de aproveitamento académico',
    ],
  },
  certificado_habilitacoes: {
    id: 'certificado_habilitacoes',
    label: 'Certificado de Habilitações',
    shortLabel: 'Certificado',
    support: 'Papel Timbrado',
    slaLabel: 'SLA 72h',
    description: 'Certifica oficialmente a conclusão de classe/ciclo com classificação final por extenso.',
    defaultPurpose: 'Continuidade de estudos no nível de ensino seguinte',
    purposePresets: [
      'Continuidade de estudos no nível de ensino seguinte',
      'Processo de matrícula em outra instituição de ensino',
      'Instrução de processo administrativo ou laboral',
      'Candidatura a programa de formação técnica',
    ],
  },
  guia_transferencia: {
    id: 'guia_transferencia',
    label: 'Guia Oficial de Transferência',
    shortLabel: 'Transferência',
    support: 'Papel Timbrado',
    slaLabel: 'SLA 48h',
    description: 'Formaliza a transferência do aluno e actualiza automaticamente a situação para Transferido.',
    defaultPurpose: 'Transferência de estabelecimento de ensino a pedido do encarregado',
    purposePresets: [
      'Transferência por mudança de residência familiar',
      'Transferência por motivo de trabalho do encarregado',
      'Transferência a pedido do Encarregado de Educação',
    ],
    requiresDestinationSchool: true,
    changesStudentStatusToTransferred: true,
  },
  historico_escolar: {
    id: 'historico_escolar',
    label: 'Histórico Escolar Consolidado',
    shortLabel: 'Histórico',
    support: 'Papel Timbrado',
    slaLabel: 'SLA 48h',
    description: 'Consolida o percurso lectivo, disciplinas, classificações e observações pedagógicas.',
    defaultPurpose: 'Consulta e arquivo do percurso académico do aluno',
    purposePresets: [
      'Consulta e arquivo do percurso académico do aluno',
      'Instrução de processo de equivalência ou transferência',
      'Apresentação à Direcção Municipal da Educação',
    ],
  },
  convocatoria_encarregado: {
    id: 'convocatoria_encarregado',
    label: 'Convocatória para Encarregado de Educação',
    shortLabel: 'Convocatória',
    support: 'Impresso Oficial',
    slaLabel: 'Imediato',
    description: 'Convoca formalmente o encarregado de educação com data, hora, local e assunto.',
    defaultPurpose: 'Tratamento de assunto pedagógico e disciplinar do educando',
    purposePresets: [
      'Entrega e análise do boletim de aproveitamento trimestral',
      'Acompanhamento de assiduidade e pontualidade do educando',
      'Reunião de conselho de turma com encarregados',
      'Regularização documental da matrícula',
    ],
    requiresMeetingDetails: true,
  },
};

export interface SecretariatStudentInput {
  id: string;
  name: string;
  gradeClass?: string;
  turma?: string;
  shift?: string;
  gender?: string;
  birthDate?: string;
  age?: number;
  fatherName?: string;
  motherName?: string;
  guardianName?: string;
  guardianPhone?: string;
  biNumber?: string;
  documentNumber?: string;
  processNumber?: string;
  naturalidade?: string;
  municipality?: string;
  province?: string;
  schoolName?: string;
  status?: string;
  academicYear?: string;
}

export interface SecretariatGrades {
  t1?: number;
  t2?: number;
  t3?: number;
  average?: number;
  subjects?: Array<{
    subject: string;
    mac?: number;
    npp?: number;
    npt?: number;
    t1?: number;
    t2?: number;
    t3?: number;
    final?: number;
  }>;
}

export interface StudentSubjectRow {
  subject: string;
  mac: number;
  npp: number;
  npt: number;
  t1: number;
  t2: number;
  t3: number;
  final: number;
  gradeWord: string;
  status: 'Aprovado' | 'Em Recuperação' | 'Reprovado';
}

export interface StudentChecklistSnapshot {
  biOrCedula?: { ok: boolean; fileName?: string; updatedAt?: string };
  boletimNotas?: { ok: boolean; fileName?: string; updatedAt?: string };
  fotosTipoPasse?: { ok: boolean; fileName?: string; updatedAt?: string };
  cartaoVacinas?: { ok: boolean; fileName?: string; updatedAt?: string };
  comprovativoMorada?: { ok: boolean; fileName?: string; updatedAt?: string };
}

export interface SecretariatDocRecord {
  id: string;
  code: string; // SEC-2026-XXX
  type: IssuedDocType;
  typeLabel: string;
  studentId: string;
  studentName: string;
  gradeClass: string;
  turma: string;
  shift: string;
  schoolName: string;
  purpose: string;
  destinationSchool?: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingLocation?: string;
  meetingSubject?: string;
  issuedAt: string;
  issuedBy: string;
  support: 'Papel Timbrado' | 'Impresso Oficial';
  slaLabel: string;
  academicYear: string;
}

export type ProtocolStatus = 'recebido' | 'em_conferencia' | 'pronto' | 'entregue';

export interface ProtocolEntry {
  id: string;
  code: string; // PROT-2026-XXX
  linkedDocCode?: string;
  docType: IssuedDocType;
  docTypeLabel: string;
  studentId?: string;
  studentName: string;
  requesterName: string;
  requesterPhone?: string;
  requestedAt: string;
  updatedAt: string;
  status: ProtocolStatus;
  notes?: string;
}

export type ArchiveCategory =
  | 'Vida do Aluno'
  | 'Pautas e Atas'
  | 'Documentos da Escola'
  | 'Professores e Equipa';

export type ArchiveLifecycle = 'activo' | 'permanente';

export interface ArchiveEntry {
  id: string;
  code: string;
  title: string;
  category: ArchiveCategory;
  lifecycle: ArchiveLifecycle;
  relatedName?: string;
  fileName?: string;
  archivedAt: string;
  archivedBy: string;
  notes?: string;
}

export interface SecretariatGovernance {
  academicYear: string;
  lockT1: boolean;
  lockT2: boolean;
  lockT3: boolean;
  requireBiForTransfer: boolean;
  autoArchiveTransfers: boolean;
  defaultSecretaryTitle: string;
  defaultDirectorTitle: string;
  secretaryName: string;
  directorName: string;
}

export interface BuildDocumentOptions {
  type: IssuedDocType;
  student: SecretariatStudentInput;
  schoolName: string;
  municipality?: string;
  province?: string;
  academicYear?: string;
  shiftOverride?: string;
  purpose?: string;
  destinationSchool?: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingLocation?: string;
  meetingSubject?: string;
  docCode?: string;
  issuedAt?: Date | string;
  directorName?: string;
  secretaryName?: string;
  directorTitle?: string;
  secretaryTitle?: string;
  grades?: SecretariatGrades;
  /** Apenas assinatura digital (sem carimbos). */
  directorSignatureUrl?: string;
  secretarySignatureUrl?: string;
  directorAutoApplySignature?: boolean;
  secretaryAutoApplySignature?: boolean;
}

export interface OfficialDocumentContent {
  type: IssuedDocType;
  meta: SecretariatDocMeta;
  code: string;
  headerLines: string[];
  title: string;
  subtitle?: string;
  schoolName: string;
  municipality: string;
  province: string;
  academicYear: string;
  issueDateNumeric: string;
  issueDateLong: string;
  studentName: string;
  studentBi: string;
  processNumber: string;
  gradeClass: string;
  turma: string;
  shift: string;
  cycleLabel: string;
  previousGradeLabel: string;
  gender: string;
  birthDate: string;
  filiation: string;
  guardianName: string;
  naturalidade: string;
  purpose: string;
  destinationSchool?: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingLocation?: string;
  meetingSubject?: string;
  bodyParagraphs: string[];
  subjects: StudentSubjectRow[];
  overallAverage: number;
  overallAverageWord: string;
  finalResultLabel: string;
  showGradesTable: boolean;
  leftSignerTitle: string;
  leftSignerName: string;
  leftSignatureUrl?: string;
  rightSignerTitle: string;
  rightSignerName: string;
  rightSignatureUrl?: string;
  footerNote: string;
}

const PT_MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const PT_GRADE_WORDS: Record<number, string> = {
  0: 'Zero',
  1: 'Um',
  2: 'Dois',
  3: 'Três',
  4: 'Quatro',
  5: 'Cinco',
  6: 'Seis',
  7: 'Sete',
  8: 'Oito',
  9: 'Nove',
  10: 'Dez',
  11: 'Onze',
  12: 'Doze',
  13: 'Treze',
  14: 'Catorze',
  15: 'Quinze',
  16: 'Dezasseis',
  17: 'Dezassete',
  18: 'Dezoito',
  19: 'Dezanove',
  20: 'Vinte',
};

export function pdfSafe(text: unknown): string {
  return String(text ?? '')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatAngolanNumericDate(input?: Date | string): string {
  const d =
    input instanceof Date
      ? input
      : input && Number.isFinite(Date.parse(String(input)))
        ? new Date(String(input))
        : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function formatAngolanLongDate(input?: Date | string): string {
  const d =
    input instanceof Date
      ? input
      : input && Number.isFinite(Date.parse(String(input)))
        ? new Date(String(input))
        : new Date();
  const month = PT_MONTHS[d.getMonth()] || 'Janeiro';
  return `${d.getDate()} de ${month} de ${d.getFullYear()}`;
}

export function numberToPortugueseGrade(rawScore: number): string {
  if (!Number.isFinite(rawScore)) return 'Zero valores';
  const clamped = Math.max(0, Math.min(20, rawScore));
  const rounded = Math.round(clamped * 10) / 10;
  const intPart = Math.floor(rounded);
  const decPart = Math.round((rounded - intPart) * 10);

  const intWord = PT_GRADE_WORDS[intPart] ?? String(intPart);
  if (decPart === 0) {
    return `${intWord} ${intPart === 1 ? 'valor' : 'valores'}`;
  }
  const decWord = (PT_GRADE_WORDS[decPart] ?? String(decPart)).toLowerCase();
  return `${intWord} vírgula ${decWord} valores`;
}

export function parseGradeNumber(gradeClass?: string): number | null {
  const m = String(gradeClass ?? '').match(/(\d{1,2})/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

export function resolvePreviousGradeLabel(gradeClass?: string): string {
  const raw = String(gradeClass ?? '').trim();
  const n = parseGradeNumber(raw);
  if (n === null) return 'Classe Anterior';
  if (n <= 1) return 'Iniciação';
  return `${n - 1}.ª Classe`;
}

export function resolveCycleLabel(gradeClass?: string): string {
  const raw = String(gradeClass ?? '').toLowerCase();
  if (raw.includes('inicia')) return 'Educação Pré-Escolar (Iniciação)';
  const n = parseGradeNumber(raw);
  if (n === null) return 'Ensino Primário';
  if (n >= 1 && n <= 6) return 'Ensino Primário';
  if (n >= 7 && n <= 9) return 'I Ciclo do Ensino Secundário';
  if (n >= 10 && n <= 13) return 'II Ciclo do Ensino Secundário';
  return 'Ensino Geral';
}

export function cleanTurmaAndShift(
  turmaRaw?: string,
  shiftRaw?: string
): { turma: string; shift: string } {
  const rawT = String(turmaRaw ?? 'A').trim();
  const rawS = String(shiftRaw ?? '').trim();

  let detectedShift = rawS;
  if (!detectedShift) {
    if (/manh[aã]/i.test(rawT)) detectedShift = 'Manhã';
    else if (/tarde/i.test(rawT)) detectedShift = 'Tarde';
    else if (/noite|noturn/i.test(rawT)) detectedShift = 'Noite';
    else detectedShift = 'Manhã';
  }

  let cleanT = rawT
    .replace(/\b(turma)\b/gi, '')
    .replace(/[–—\-|·]/g, ' ')
    .replace(/(^|\s)(manh[aã]|tarde|noite|noturno|integral)(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanT) cleanT = 'A';
  return {
    turma: cleanT.toUpperCase(),
    shift:
      /tarde/i.test(detectedShift)
        ? 'Tarde'
        : /noite/i.test(detectedShift)
          ? 'Noite'
          : 'Manhã',
  };
}

export function deriveStudentBiNumber(student: SecretariatStudentInput): string {
  const explicit = String(student.biNumber || student.documentNumber || '').trim();
  if (explicit && explicit !== '-' && explicit.length >= 5) {
    return explicit.toUpperCase();
  }
  return 'Cédula / Em Regularização';
}

const PRIMARY_SUBJECTS = [
  'Língua Portuguesa',
  'Matemática',
  'Estudo do Meio',
  'Educação Manual e Plástica',
  'Educação Musical',
  'Educação Física',
];

const SECONDARY_SUBJECTS = [
  'Língua Portuguesa',
  'Matemática',
  'Biologia',
  'Física',
  'Química',
  'História',
  'Geografia',
  'Educação Moral e Cívica',
  'Educação Física',
];

function clampGrade(v: number | undefined, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.round(Math.max(0, Math.min(20, v)) * 10) / 10;
}

export function buildStudentSubjectRows(
  student: SecretariatStudentInput,
  grades?: SecretariatGrades
): StudentSubjectRow[] {
  const gradeNum = parseGradeNumber(student.gradeClass) ?? 4;
  const maxScale = gradeNum <= 6 ? 10 : 20;

  if (grades?.subjects && grades.subjects.length > 0) {
    return grades.subjects.map((item) => {
      const base = clampGrade(item.final ?? item.t3 ?? item.t2 ?? item.t1, gradeNum <= 6 ? 7 : 13);
      const t1 = clampGrade(item.t1, base);
      const t2 = clampGrade(item.t2, base);
      const t3 = clampGrade(item.t3, base);
      const finalScore = clampGrade(item.final ?? (t1 + t2 + t3) / 3, base);
      const mac = clampGrade(item.mac, finalScore);
      const npp = clampGrade(item.npp, finalScore);
      const npt = clampGrade(item.npt, finalScore);
      const passMark = maxScale === 10 ? 5 : 10;
      const status: StudentSubjectRow['status'] =
        finalScore >= passMark
          ? 'Aprovado'
          : finalScore >= passMark - 1.5
            ? 'Em Recuperação'
            : 'Reprovado';
      return {
        subject: item.subject,
        mac,
        npp,
        npt,
        t1,
        t2,
        t3,
        final: finalScore,
        gradeWord: numberToPortugueseGrade(finalScore),
        status,
      };
    });
  }

  // Sem notas lançadas: apresentar grelha curricular oficial coerente com a classe e médias reais se existirem
  const list = gradeNum <= 6 ? PRIMARY_SUBJECTS : SECONDARY_SUBJECTS;
  const defaultAvg = gradeNum <= 6 ? 7 : 13;
  const t1Base = clampGrade(grades?.t1, defaultAvg);
  const t2Base = clampGrade(grades?.t2, defaultAvg);
  const t3Base = clampGrade(grades?.t3, clampGrade(grades?.average, defaultAvg));
  const passMark = maxScale === 10 ? 5 : 10;

  return list.map((subject, idx) => {
    const offset = ((idx % 3) - 1) * 0.5;
    const t1 = clampGrade(t1Base + offset, t1Base);
    const t2 = clampGrade(t2Base - offset * 0.5, t2Base);
    const t3 = clampGrade(t3Base + offset * 0.5, t3Base);
    const finalScore = Math.round(((t1 + t2 + t3) / 3) * 10) / 10;
    const status: StudentSubjectRow['status'] =
      finalScore >= passMark
        ? 'Aprovado'
        : finalScore >= passMark - 1.5
          ? 'Em Recuperação'
          : 'Reprovado';
    return {
      subject,
      mac: t1,
      npp: t2,
      npt: t3,
      t1,
      t2,
      t3,
      final: finalScore,
      gradeWord: numberToPortugueseGrade(finalScore),
      status,
    };
  });
}

function isSafeImg(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
}

/**
 * Constrói o conteúdo estruturado de qualquer um dos 6 documentos escolares angolanos.
 * Aplica assinatura digital APENAS quando autoApplySignatureOnPdf !== false e URL válida.
 * Sem carimbos!
 */
export function buildAngolanDocumentContent(
  opts: BuildDocumentOptions
): OfficialDocumentContent {
  const meta = DOC_TYPE_META[opts.type];
  const student = opts.student;
  const schoolName = pdfSafe(opts.schoolName || student.schoolName || 'Escola Primária do Quêssua');
  const municipality = pdfSafe(opts.municipality || 'Quêssua');
  const province = pdfSafe(opts.province || 'Malanje');
  const academicYear = pdfSafe(opts.academicYear || student.academicYear || '2026');
  const gradeClass = pdfSafe(student.gradeClass || '4.ª Classe');
  const { turma, shift } = cleanTurmaAndShift(student.turma, opts.shiftOverride || student.shift);
  const cycleLabel = resolveCycleLabel(gradeClass);
  const previousGradeLabel = resolvePreviousGradeLabel(gradeClass);
  const issueDateNumeric = formatAngolanNumericDate(opts.issuedAt);
  const issueDateLong = formatAngolanLongDate(opts.issuedAt);
  const code = pdfSafe(opts.docCode || `SEC-${academicYear}-001`);
  const studentName = pdfSafe(student.name || 'Aluno');
  const studentBi = deriveStudentBiNumber(student);
  const processNumber = pdfSafe(student.processNumber || student.id || 'S/N');
  const gender =
    String(student.gender || '').toUpperCase().startsWith('F') ? 'Feminino' : 'Masculino';
  const birthDate = student.birthDate ? formatAngolanNumericDate(student.birthDate) : 'Não informado';
  const filiation = [student.fatherName, student.motherName]
    .map((p) => pdfSafe(p))
    .filter(Boolean)
    .join(' e ') || 'Não informada';
  const guardianName = pdfSafe(
    student.guardianName || student.motherName || student.fatherName || 'Encarregado(a) de Educação'
  );
  const naturalidade = pdfSafe(student.naturalidade || `${municipality}, ${province}`);
  const purpose = pdfSafe(opts.purpose || meta.defaultPurpose);

  const subjects = buildStudentSubjectRows(student, opts.grades);
  const avgRaw =
    subjects.length > 0
      ? subjects.reduce((acc, row) => acc + row.final, 0) / subjects.length
      : 0;
  const overallAverage = Math.round(avgRaw * 10) / 10;
  const overallAverageWord = numberToPortugueseGrade(overallAverage);
  const gradeNum = parseGradeNumber(gradeClass) ?? 4;
  const passMark = gradeNum <= 6 ? 5 : 10;
  const finalResultLabel =
    overallAverage >= passMark ? 'APROVADO(A) / TRANSITA' : 'NÃO TRANSITA / EM RECUPERAÇÃO';

  const headerLines = [
    'REPÚBLICA DE ANGOLA',
    `GOVERNO PROVINCIAL DE ${province.toUpperCase()}`,
    'MINISTÉRIO DA EDUCAÇÃO',
    `DIRECÇÃO MUNICIPAL DA EDUCAÇÃO DE ${municipality.toUpperCase()}`,
    schoolName.toUpperCase(),
  ];

  const bodyParagraphs: string[] = [];
  let title = meta.label.toUpperCase();
  let subtitle: string | undefined = `Documento n.º ${code}, Ano Lectivo ${academicYear}`;
  let showGradesTable = false;

  switch (opts.type) {
    case 'declaracao_matricula':
      title = 'DECLARAÇÃO DE MATRÍCULA E FREQUÊNCIA';
      bodyParagraphs.push(
        `A Direcção da ${schoolName}, no Município de ${municipality}, Província de ${province}, declara para os devidos efeitos que ${studentName}, filho(a) de ${filiation}, nascido(a) em ${birthDate}, natural de ${naturalidade}, portador(a) de documento n.º ${studentBi}, encontra-se devidamente matriculado(a) e a frequentar com assiduidade nesta instituição no Ano Lectivo de ${academicYear}.`
      );
      bodyParagraphs.push(
        `O(A) educando(a) está inscrito(a) na ${gradeClass}, Turma ${turma}, Turno da ${shift}, integrada no ${cycleLabel}, sob o Processo Individual n.º ${processNumber}.`
      );
      bodyParagraphs.push(
        `A presente declaração é passada a pedido do(a) interessado(a) para ${purpose}, e vai assinada pela Direcção da Escola.`
      );
      break;

    case 'boletim_notas':
      title = 'BOLETIM INDIVIDUAL DE NOTAS TRIMESTRAIS';
      subtitle = `${gradeClass}, Turma ${turma}, Turno da ${shift}, Ano Lectivo ${academicYear}`;
      showGradesTable = true;
      bodyParagraphs.push(
        `Registo oficial das avaliações contínuas e trimestrais do(a) aluno(a) ${studentName} (Proc. ${processNumber}), correspondente ao ${cycleLabel}.`
      );
      break;

    case 'certificado_habilitacoes':
      title = 'CERTIFICADO DE HABILITAÇÕES';
      subtitle = `Registo n.º ${code}, ${cycleLabel}`;
      showGradesTable = true;
      bodyParagraphs.push(
        `A Direcção da ${schoolName} certifica que ${studentName}, filho(a) de ${filiation}, nascido(a) em ${birthDate}, natural de ${naturalidade}, portador(a) do documento n.º ${studentBi}, concluiu com aproveitamento a ${gradeClass} (${cycleLabel}) no Ano Lectivo de ${academicYear}, tendo obtido a média final de ${overallAverage.toFixed(1)} valores (${overallAverageWord}).`
      );
      bodyParagraphs.push(
        `Para os devidos efeitos legais — nomeadamente ${purpose} — passa-se o presente Certificado de Habilitações, devidamente assinado.`
      );
      break;

    case 'guia_transferencia': {
      const dest = pdfSafe(opts.destinationSchool || 'Estabelecimento de Ensino de Destino');
      title = 'GUIA OFICIAL DE TRANSFERÊNCIA';
      subtitle = `Guia n.º ${code}, Ano Lectivo ${academicYear}`;
      showGradesTable = true;
      bodyParagraphs.push(
        `A Direcção da ${schoolName} transfere para a ${dest}, a pedido do(a) Encarregado(a) de Educação (${guardianName}), o(a) aluno(a) ${studentName}, filho(a) de ${filiation}, nascido(a) em ${birthDate}, portador(a) do documento n.º ${studentBi}, Processo n.º ${processNumber}.`
      );
      bodyParagraphs.push(
        `O(A) aluno(a) frequentou nesta instituição a ${gradeClass}, Turma ${turma}, Turno da ${shift}, tendo concluído anteriormente a ${previousGradeLabel}. Motivo: ${purpose}.`
      );
      bodyParagraphs.push(
        `Solicita-se à escola de destino que acuse a recepção desta guia e solicite o envio do Processo Individual do(a) aluno(a).`
      );
      break;
    }

    case 'historico_escolar':
      title = 'HISTÓRICO ESCOLAR CONSOLIDADO';
      subtitle = `Processo n.º ${processNumber}, Registo n.º ${code}`;
      showGradesTable = true;
      bodyParagraphs.push(
        `Apresenta-se o registo consolidado do percurso escolar de ${studentName}, natural de ${naturalidade}, nascido(a) em ${birthDate}, referente à frequência na ${schoolName} (${cycleLabel}).`
      );
      bodyParagraphs.push(
        `Classe anterior concluída: ${previousGradeLabel}. Classe actual / registada: ${gradeClass}, Turma ${turma}, Turno da ${shift}. Finalidade: ${purpose}.`
      );
      break;

    case 'convocatoria_encarregado': {
      const mDate = pdfSafe(opts.meetingDate || formatAngolanNumericDate());
      const mTime = pdfSafe(opts.meetingTime || '09:00');
      const mLoc = pdfSafe(opts.meetingLocation || `Gabinete da Direcção — ${schoolName}`);
      const mSubj = pdfSafe(opts.meetingSubject || purpose);
      title = 'CONVOCATÓRIA PARA ENCARREGADO DE EDUCAÇÃO';
      subtitle = `Notificação n.º ${code}`;
      bodyParagraphs.push(
        `Exmo(a). Senhor(a) ${guardianName}, Encarregado(a) de Educação do(a) aluno(a) ${studentName}, da ${gradeClass}, Turma ${turma}, Turno da ${shift}:`
      );
      bodyParagraphs.push(
        `Fica V. Ex.ª convocado(a) a comparecer nesta instituição no dia ${mDate}, pelas ${mTime} horas, no local "${mLoc}", para tratar do seguinte assunto: ${mSubj}.`
      );
      bodyParagraphs.push(
        `A sua presença é indispensável para o bom acompanhamento pedagógico e educativo do(a) seu(sua) educando(a).`
      );
      break;
    }
  }

  // Assinaturas APENAS se autoApplySignatureOnPdf !== false e formato base64 seguro
  const directorSig =
    opts.directorAutoApplySignature !== false && isSafeImg(opts.directorSignatureUrl)
      ? opts.directorSignatureUrl
      : undefined;
  const secretarySig =
    opts.secretaryAutoApplySignature !== false && isSafeImg(opts.secretarySignatureUrl)
      ? opts.secretarySignatureUrl
      : undefined;

  return {
    type: opts.type,
    meta,
    code,
    headerLines,
    title,
    subtitle,
    schoolName,
    municipality,
    province,
    academicYear,
    issueDateNumeric,
    issueDateLong,
    studentName,
    studentBi,
    processNumber,
    gradeClass,
    turma,
    shift,
    cycleLabel,
    previousGradeLabel,
    gender,
    birthDate,
    filiation,
    guardianName,
    naturalidade,
    purpose,
    destinationSchool: opts.destinationSchool ? pdfSafe(opts.destinationSchool) : undefined,
    meetingDate: opts.meetingDate ? pdfSafe(opts.meetingDate) : undefined,
    meetingTime: opts.meetingTime ? pdfSafe(opts.meetingTime) : undefined,
    meetingLocation: opts.meetingLocation ? pdfSafe(opts.meetingLocation) : undefined,
    meetingSubject: opts.meetingSubject ? pdfSafe(opts.meetingSubject) : undefined,
    bodyParagraphs,
    subjects,
    overallAverage,
    overallAverageWord,
    finalResultLabel,
    showGradesTable,
    leftSignerTitle: pdfSafe(opts.secretaryTitle || 'O(A) Secretário(a) Escolar'),
    leftSignerName: pdfSafe(opts.secretaryName || 'Secretaria Escolar'),
    leftSignatureUrl: secretarySig,
    rightSignerTitle: pdfSafe(opts.directorTitle || 'O(A) Director(a) da Escola'),
    rightSignerName: pdfSafe(opts.directorName || 'Direcção da Escola'),
    rightSignatureUrl: directorSig,
    footerNote: `${municipality}, ${issueDateLong}, Emitido via SIGRE (${code})`,
  };
}

function drawFittedImage(
  doc: any,
  dataUrl: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): void {
  try {
    const props = doc.getImageProperties(dataUrl);
    const iw = props?.width || 1;
    const ih = props?.height || 1;
    const scale = Math.min(boxW / iw, boxH / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH);
    const fmt = dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
    doc.addImage(dataUrl, fmt, drawX, drawY, drawW, drawH);
  } catch {
    // Falha silenciosa em caso de imagem inválida para nunca travar emissão do PDF
  }
}

/**
 * Gera e descarrega (ou devolve Blob) o PDF oficial A4 em formato jsPDF.
 * Sem carimbos — aplica exclusivamente as assinaturas digitais autorizadas.
 */
export async function exportAngolanOfficialDocumentPdf(
  opts: BuildDocumentOptions,
  action: 'download' | 'blob' = 'download'
): Promise<Blob> {
  const { runWithActionProgress } = await import('../../utils/actionProgress');
  const { loadJsPdfSafe } = await import('../../utils/safeDynamicImport');
  const docLabel = DOC_TYPE_META[opts.type]?.shortLabel || 'Documento Oficial';

  return runWithActionProgress(
    {
      label: `A emitir ${docLabel}`,
      detail: 'A carregar motor de geração PDF A4...',
      doneDetail: `${docLabel} pronto.`,
      category: 'pdf',
    },
    async (report) => {
      const [{ jsPDF }, { loadRepublicInsigniaPngDataUrl }] = await Promise.all([
        loadJsPdfSafe(),
        import('../../utils/republicInsignia'),
      ]);

      report(30, 'A estruturar conteúdo oficial...');
      const content = buildAngolanDocumentContent(opts);
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = 210;
      const pageH = 297;
      const marginX = 18;
      const innerW = pageW - marginX * 2;
      let y = 16;

      report(52, 'A incorporar insígnia nacional e cabeçalho...');
      // Insígnia da República de Angola
      try {
        const emblemResult = await loadRepublicInsigniaPngDataUrl();
        if (emblemResult?.dataUrl) {
          drawFittedImage(doc, emblemResult.dataUrl, (pageW - 18) / 2, y, 18, 18);
          y += 21;
        }
      } catch {
        y += 4;
      }

  // Cabeçalho institucional
  doc.setTextColor(25, 25, 25);
  content.headerLines.forEach((line, idx) => {
    doc.setFont('times', idx === 0 || idx === content.headerLines.length - 1 ? 'bold' : 'normal');
    doc.setFontSize(idx === 0 ? 10.5 : idx === content.headerLines.length - 1 ? 10 : 8.5);
    drawTrackedText(doc, pdfSafe(line), pageW / 2, y, {
      align: 'center',
      tracking: idx === 0 ? PDF_TRACKING.header : PDF_TRACKING.subtle,
    });
    y += idx === 0 ? 4.8 : 4.2;
  });

  // Linha dupla de cabeçalho
  y += 2;
  doc.setDrawColor(31, 31, 31);
  doc.setLineWidth(0.55);
  doc.line(marginX, y, pageW - marginX, y);
  doc.setLineWidth(0.2);
  doc.line(marginX, y + 1.1, pageW - marginX, y + 1.1);
  y += 10;

  // Título do documento
  doc.setFont('times', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(25, 25, 25);
  drawTrackedText(doc, pdfSafe(content.title), pageW / 2, y, {
    align: 'center',
    tracking: PDF_TRACKING.subtle,
  });
  y += 5.5;

  if (content.subtitle) {
    doc.setFont('times', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(95, 99, 104);
    doc.text(pdfSafe(content.subtitle), pageW / 2, y, { align: 'center' });
    y += 7;
  } else {
    y += 3;
  }

  // Caixa de identificação do aluno
  doc.setDrawColor(200, 204, 210);
  doc.setFillColor(248, 249, 251);
  doc.roundedRect(marginX, y, innerW, 24, 2, 2, 'FD');

  doc.setFont('times', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(95, 99, 104);
  doc.text('NOME DO(A) ALUNO(A)', marginX + 4, y + 5.5);
  doc.text('DOCUMENTO / B.I.', marginX + 106, y + 5.5);
  doc.text('CLASSE / TURMA', marginX + 4, y + 15);
  doc.text('TURNO', marginX + 70, y + 15);
  doc.text('PROCESSO N.º', marginX + 106, y + 15);

  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(31, 31, 31);
  doc.text(pdfSafe(content.studentName), marginX + 4, y + 10.2);
  doc.text(pdfSafe(content.studentBi), marginX + 106, y + 10.2);
  doc.text(pdfSafe(`${content.gradeClass}, Turma ${content.turma}`), marginX + 4, y + 19.8);
  doc.text(pdfSafe(content.shift), marginX + 70, y + 19.8);
  doc.text(pdfSafe(content.processNumber), marginX + 106, y + 19.8);
  y += 32;

  // Corpo textual
  doc.setFont('times', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(31, 31, 31);
  for (const para of content.bodyParagraphs) {
    y = drawTrackedParagraph(doc, pdfSafe(para), marginX, y, innerW, 6.2, {
      align: 'left',
      tracking: PDF_TRACKING.normal,
    });
    y += 3.5;
  }

  // Tabela de disciplinas / classificações
  if (content.showGradesTable && content.subjects.length > 0) {
    y += 2;
    const cols = [
      { label: 'Disciplina', w: 72, align: 'left' as const },
      { label: '1.º T', w: 16, align: 'center' as const },
      { label: '2.º T', w: 16, align: 'center' as const },
      { label: '3.º T', w: 16, align: 'center' as const },
      { label: 'Final', w: 18, align: 'center' as const },
      { label: 'Situação', w: innerW - 138, align: 'center' as const },
    ];

    // Cabeçalho tabela
    doc.setFillColor(243, 245, 248);
    doc.setDrawColor(180, 185, 192);
    doc.rect(marginX, y, innerW, 7.5, 'FD');
    doc.setFont('times', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(31, 31, 31);
    let cx = marginX;
    cols.forEach((c) => {
      const tx = c.align === 'left' ? cx + 2.5 : cx + c.w / 2;
      doc.text(c.label, tx, y + 5, { align: c.align });
      cx += c.w;
    });
    y += 7.5;

    doc.setFont('times', 'normal');
    doc.setFontSize(8.5);
    content.subjects.forEach((row) => {
      if (y > pageH - 65) {
        doc.addPage();
        y = 20;
      }
      doc.setDrawColor(215, 219, 224);
      doc.rect(marginX, y, innerW, 7, 'S');
      let rx = marginX;
      const vals = [
        pdfSafe(row.subject),
        row.t1.toFixed(1),
        row.t2.toFixed(1),
        row.t3.toFixed(1),
        row.final.toFixed(1),
        pdfSafe(row.status),
      ];
      cols.forEach((c, idx) => {
        const tx = c.align === 'left' ? rx + 2.5 : rx + c.w / 2;
        doc.setFont('times', idx === 4 ? 'bold' : 'normal');
        doc.text(vals[idx], tx, y + 4.7, { align: c.align });
        rx += c.w;
      });
      y += 7;
    });

    // Média geral
    doc.setFillColor(248, 249, 251);
    doc.setDrawColor(180, 185, 192);
    doc.rect(marginX, y, innerW, 8, 'FD');
    doc.setFont('times', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      `Média Geral: ${content.overallAverage.toFixed(1)} (${pdfSafe(content.overallAverageWord)})`,
      marginX + 3,
      y + 5.2
    );
    doc.text(pdfSafe(content.finalResultLabel), pageW - marginX - 3, y + 5.2, {
      align: 'right',
    });
    y += 14;
  }

  // Detalhes de convocatória se aplicável
  if (content.type === 'convocatoria_encarregado') {
    doc.setDrawColor(224, 90, 79);
    doc.setFillColor(254, 246, 245);
    doc.roundedRect(marginX, y, innerW, 20, 2, 2, 'FD');
    doc.setFont('times', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(31, 31, 31);
    doc.text(`Data: ${pdfSafe(content.meetingDate || content.issueDateNumeric)}`, marginX + 5, y + 7);
    doc.text(`Hora: ${pdfSafe(content.meetingTime || '09:00')}`, marginX + 68, y + 7);
    doc.text(`Local: ${pdfSafe(content.meetingLocation || content.schoolName)}`, marginX + 5, y + 14);
    y += 26;
  }

  // Data de emissão
  const sigBaseY = Math.max(y + 12, pageH - 66);
  doc.setFont('times', 'italic');
  doc.setFontSize(10);
  doc.setTextColor(60, 64, 67);
  doc.text(`${pdfSafe(content.municipality)}, ${pdfSafe(content.issueDateLong)}.`, pageW / 2, sigBaseY - 12, {
    align: 'center',
  });

      report(82, 'A posicionar assinaturas digitais...');
      // Bloco de duas assinaturas (APENAS assinaturas digitais, SEM carimbos)
      const colW = innerW / 2 - 8;
      const leftX = marginX;
      const rightX = marginX + innerW / 2 + 8;

      doc.setFont('times', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(31, 31, 31);
      doc.text(pdfSafe(content.leftSignerTitle), leftX + colW / 2, sigBaseY, { align: 'center' });
      doc.text(pdfSafe(content.rightSignerTitle), rightX + colW / 2, sigBaseY, { align: 'center' });

      if (content.leftSignatureUrl) {
        drawFittedImage(doc, content.leftSignatureUrl, leftX + 10, sigBaseY + 2, colW - 20, 16);
      }
      if (content.rightSignatureUrl) {
        drawFittedImage(doc, content.rightSignatureUrl, rightX + 10, sigBaseY + 2, colW - 20, 16);
      }

      doc.setDrawColor(31, 31, 31);
      doc.setLineWidth(0.3);
      doc.line(leftX + 6, sigBaseY + 20, leftX + colW - 6, sigBaseY + 20);
      doc.line(rightX + 6, sigBaseY + 20, rightX + colW - 6, sigBaseY + 20);

      doc.setFont('times', 'normal');
      doc.setFontSize(9);
      doc.text(pdfSafe(content.leftSignerName), leftX + colW / 2, sigBaseY + 24.5, { align: 'center' });
      doc.text(pdfSafe(content.rightSignerName), rightX + colW / 2, sigBaseY + 24.5, { align: 'center' });

      // Rodapé com barra coral
      doc.setFillColor(224, 90, 79);
      doc.rect(marginX, pageH - 14, 1.3, 5, 'F');
      doc.setFont('times', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(95, 99, 104);
      doc.text(pdfSafe(content.footerNote), marginX + 4, pageH - 10.3);
      doc.text('página 1 de 1', pageW - marginX, pageH - 10.3, { align: 'right' });

      report(95, 'A finalizar ficheiro PDF...');
      const blob = doc.output('blob');
      if (action === 'download') {
        const safeName = content.studentName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'aluno';
        doc.save(`${content.type}-${safeName}-${content.code.toLowerCase()}.pdf`);
      }
      return blob;
    }
  );
}
