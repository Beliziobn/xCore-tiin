import type {
  InideEducationCycle,
  InideMaterialItem,
  InideMaterialKind,
  InideOfficialCatalogEntry,
} from '../types';

export const INIDE_EDUCATION_CYCLES: InideEducationCycle[] = [
  'Educação Pré-Escolar',
  'Ensino Primário',
  'I Ciclo do Secundário',
  'II Ciclo do Secundário',
  'Ensino Técnico-Profissional',
  'Formação de Professores',
];

export const INIDE_KIND_META: Record<
  InideMaterialKind,
  {
    id: InideMaterialKind;
    label: string;
    shortLabel: string;
    description: string;
    accentColor: string;
    folderFront: string;
    folderBack: string;
    sheetTint: string;
  }
> = {
  programa: {
    id: 'programa',
    label: 'Programas de Ensino',
    shortLabel: 'Programas',
    description: 'Planos curriculares oficiais do INADE / INIDE por classe e disciplina.',
    accentColor: '#f75142',
    folderFront: '#FFFFFF',
    folderBack: '#f75142',
    sheetTint: '#fff5f4',
  },
  manual: {
    id: 'manual',
    label: 'Manuais Escolares',
    shortLabel: 'Manuais',
    description: 'Livros escolares oficiais disponibilizados pela plataforma Xilonga / MED.',
    accentColor: '#f75142',
    folderFront: '#FFFFFF',
    folderBack: '#f75142',
    sheetTint: '#fff5f4',
  },
  guia_metodologico: {
    id: 'guia_metodologico',
    label: 'Guias Metodológicos',
    shortLabel: 'Guias',
    description: 'Guias e normativos oficiais do Ministério da Educação de Angola.',
    accentColor: '#f75142',
    folderFront: '#FFFFFF',
    folderBack: '#f75142',
    sheetTint: '#fff5f4',
  },
};

export function normalizeInideText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanMaterialTitle(rawTitle: string): string {
  const cleaned = String(rawTitle || '')
    .trim()
    .replace(/^(programa|manual|guia\s+metodol[oó]gico|guia\s+do\s+professor|livro\s+do\s+aluno)\s*[-–—:]\s*/i, '')
    .replace(/\.pdf$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || String(rawTitle || '').trim();
}

export function normalizeGradeLevel(raw: string): string {
  const txt = normalizeInideText(raw);
  if (!txt) return 'Geral';
  if (txt.includes('normativo')) return 'Normativos MED';
  if (txt.includes('pre') || txt.includes('iniciacao') || txt.includes('jardim') || txt.includes('creche')) {
    if (txt.includes('iniciacao')) return 'Iniciação';
    return 'Pré-Escolar';
  }
  const match = txt.match(/(\d{1,2})\s*[ªa°º]?\s*(classe|ano)?/i);
  if (match) {
    const n = Number(match[1]);
    if (n >= 1 && n <= 13) {
      return `${n}.ª Classe`;
    }
  }
  return String(raw || '').trim() || 'Geral';
}

export function inferCycleFromGrade(grade: string, titleHint = ''): InideEducationCycle {
  const g = normalizeInideText(grade);
  const t = normalizeInideText(titleHint);
  const combined = `${g} ${t}`;

  if (
    combined.includes('magisterio') ||
    combined.includes('formacao de professor') ||
    combined.includes('pedagogia') ||
    combined.includes('didactica') ||
    combined.includes('didatica') ||
    combined.includes('imne') ||
    combined.includes('normativo') ||
    combined.includes('decreto') ||
    combined.includes('lei de bases')
  ) {
    return 'Formação de Professores';
  }

  if (
    combined.includes('tecnico') ||
    combined.includes('profissional') ||
    combined.includes('agrari') ||
    combined.includes('contabilidade') ||
    combined.includes('electricidade') ||
    combined.includes('eletricidade') ||
    combined.includes('informatica aplicada') ||
    combined.includes('construcao civil') ||
    combined.includes('13')
  ) {
    return 'Ensino Técnico-Profissional';
  }

  if (g.includes('pre') || g.includes('iniciacao') || g.includes('creche') || g.includes('jardim')) {
    return 'Educação Pré-Escolar';
  }

  const numMatch = g.match(/(\d{1,2})/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 1 && n <= 6) return 'Ensino Primário';
    if (n >= 7 && n <= 9) return 'I Ciclo do Secundário';
    if (n >= 10 && n <= 12) return 'II Ciclo do Secundário';
    if (n === 13) return 'Ensino Técnico-Profissional';
  }

  return 'Ensino Primário';
}

export function inferSubjectFromTitle(title: string): string {
  const norm = normalizeInideText(title);
  const subjects: Array<[string, string[]]> = [
    ['Língua Portuguesa', ['portugues', 'lingua portuguesa', 'leitura e escrita', 'gramatica']],
    ['Matemática', ['matematica', 'algebra', 'geometria', 'calculo']],
    ['Estudo do Meio', ['estudo do meio']],
    ['Ciências da Natureza', ['ciencias da natureza', 'ciencias naturais', 'ciencia da natureza']],
    ['Biologia', ['biologia']],
    ['Física', ['fisica']],
    ['Química', ['quimica']],
    ['História', ['historia']],
    ['Geografia', ['geografia']],
    ['Língua Inglesa', ['ingles', 'english', 'lingua inglesa']],
    ['Língua Francesa', ['frances', 'lingua francesa']],
    ['Educação Moral e Cívica', ['moral e civica', 'emc', 'educacao civica']],
    ['Educação Manual e Plástica', ['manual e plastica', 'emp', 'expressao plastica']],
    ['Educação Musical', ['musical', 'musica']],
    ['Educação Física', ['educacao fisica', 'expressao motora']],
    ['Educação Visual e Plástica', ['visual e plastica', 'evp']],
    ['Educação Laboral', ['laboral']],
    ['Informática', ['informatica', 'tic', 'tecnologias de informacao']],
    ['Filosofia', ['filosofia']],
    ['Psicologia', ['psicologia']],
    ['Sociologia', ['sociologia']],
    ['Desenho Técnico', ['desenho tecnico', 'geometria descritiva']],
    ['Empreendedorismo', ['empreendedorismo']],
    ['Pedagogia e Didáctica', ['pedagogia', 'didactica', 'didatica', 'pratica pedagogica']],
    ['Agro-Pecuária', ['agro', 'pecuaria', 'agricultura', 'zootecnia']],
  ];

  for (const [label, keys] of subjects) {
    if (keys.some((k) => norm.includes(k))) return label;
  }
  return 'Multidisciplinar';
}

export function inferKindFromTitle(title: string): InideMaterialKind {
  const norm = normalizeInideText(title);
  if (norm.includes('guia') || norm.includes('orientacao') || norm.includes('metodologic') || norm.includes('decreto') || norm.includes('lei ') || norm.includes('regulamento')) {
    return 'guia_metodologico';
  }
  if (norm.includes('manual') || norm.includes('livro do aluno') || norm.includes('caderno') || norm.includes('compendio')) {
    return 'manual';
  }
  return 'programa';
}

export function getInideCycleOrder(cycle: string): number {
  const idx = INIDE_EDUCATION_CYCLES.indexOf(cycle as InideEducationCycle);
  return idx === -1 ? 99 : idx;
}

export function getInideGradeOrder(grade: string): number {
  const norm = normalizeInideText(grade);
  if (norm.includes('pre')) return -2;
  if (norm.includes('iniciacao')) return -1;
  if (norm.includes('normativo')) return 90;
  const m = norm.match(/(\d{1,2})/);
  if (m) return Number(m[1]);
  return 99;
}

/**
 * Catálogo oficial real obtido directamente dos portais institucionais do
 * Ministério da Educação de Angola:
 * - INADE (antigo INIDE): https://inade.gov.ao (48 Programas oficiais com capas reais)
 * - Plataforma Xilonga: https://xilonga.med.gov.ao (34 Manuais Escolares + 3 Normativos oficiais)
 */
export const INIDE_OFFICIAL_CATALOG: InideOfficialCatalogEntry[] = [
  {"id":"inade-pre-1742566700","inideCode":"INADE / MED","title":"Expressão Motora","kind":"programa","disciplina":"Expressão Motora","classe":"Pré-Escolar","ciclo":"Educação Pré-Escolar","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-pre-escolar-expressao-motora.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566700.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566700.jpg"},
  {"id":"inade-pre-1742566731","inideCode":"INADE / MED","title":"Manual e Plástica","kind":"programa","disciplina":"Manual e Plástica","classe":"Pré-Escolar","ciclo":"Educação Pré-Escolar","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-pre-escolar-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566731.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566731.jpg"},
  {"id":"inade-pre-1742566749","inideCode":"INADE / MED","title":"Meio Físico e Social","kind":"programa","disciplina":"Meio Físico e Social","classe":"Pré-Escolar","ciclo":"Educação Pré-Escolar","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-pre-escolar-meio-fisico-e-social.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566749.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566749.jpg"},
  {"id":"inade-pre-1742566798","inideCode":"INADE / MED","title":"Comunicação Linguística e Literatura Infantil","kind":"programa","disciplina":"Comunicação Linguística e Literatura Infantil","classe":"Pré-Escolar","ciclo":"Educação Pré-Escolar","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-pre-escolar-comunicacao-linguistica-e-literatura-infantil.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566798.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566798.jpg"},
  {"id":"inade-pre-1742566821","inideCode":"INADE / MED","title":"Expressão Musical","kind":"programa","disciplina":"Expressão Musical","classe":"Pré-Escolar","ciclo":"Educação Pré-Escolar","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-pre-escolar-expressao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566821.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566821.jpg"},
  {"id":"inade-pre-1742566839","inideCode":"INADE / MED","title":"Representação Matemática","kind":"programa","disciplina":"Representação Matemática","classe":"Pré-Escolar","ciclo":"Educação Pré-Escolar","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-pre-escolar-representacao-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566839.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566839.jpg"},
  {"id":"inade-p1-1742563556","inideCode":"INADE / MED","title":"Matemática","kind":"programa","disciplina":"Matemática","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-1-classe-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742563556.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742563556.jpg"},
  {"id":"inade-p1-1742563657","inideCode":"INADE / MED","title":"Língua Portuguesa","kind":"programa","disciplina":"Língua Portuguesa","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-1-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742563657.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742563657.jpg"},
  {"id":"inade-p1-1742563677","inideCode":"INADE / MED","title":"Estudo do Meio","kind":"programa","disciplina":"Estudo do Meio","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-1-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742563677.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742563677.jpg"},
  {"id":"inade-p1-1742563715","inideCode":"INADE / MED","title":"Educação Manual e Plástica","kind":"programa","disciplina":"Educação Manual e Plástica","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-1-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742563715.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742563715.jpg"},
  {"id":"inade-p1-1742563790","inideCode":"INADE / MED","title":"Educação Física","kind":"programa","disciplina":"Educação Física","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-1-classe-educacao-fisica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742563790.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742563790.jpg"},
  {"id":"inade-p1-1742564298","inideCode":"INADE / MED","title":"Educação Musical","kind":"programa","disciplina":"Educação Musical","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-1-classe-educacao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564298.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564298.jpg"},
  {"id":"inade-p2-1742564357","inideCode":"INADE / MED","title":"Matemática","kind":"programa","disciplina":"Matemática","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-2-classe-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564357.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564357.jpg"},
  {"id":"inade-p2-1742564380","inideCode":"INADE / MED","title":"Língua Portuguesa","kind":"programa","disciplina":"Língua Portuguesa","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-2-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564380.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564380.jpg"},
  {"id":"inade-p2-1742564408","inideCode":"INADE / MED","title":"Estudo do Meio","kind":"programa","disciplina":"Estudo do Meio","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-2-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564408.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564408.jpg"},
  {"id":"inade-p2-1742564427","inideCode":"INADE / MED","title":"Educação Manual e Plástica","kind":"programa","disciplina":"Educação Manual e Plástica","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-2-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564427.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564427.jpg"},
  {"id":"inade-p2-1742564505","inideCode":"INADE / MED","title":"Educação Física","kind":"programa","disciplina":"Educação Física","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-2-classe-educacao-fisica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564505.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564505.jpg"},
  {"id":"inade-p2-1742564524","inideCode":"INADE / MED","title":"Educação Musical","kind":"programa","disciplina":"Educação Musical","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-2-classe-educacao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564524.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564524.jpg"},
  {"id":"inade-p3-1742564629","inideCode":"INADE / MED","title":"Matemática","kind":"programa","disciplina":"Matemática","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-3-classe-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564629.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564629.jpg"},
  {"id":"inade-p3-1742564682","inideCode":"INADE / MED","title":"Língua Portuguesa","kind":"programa","disciplina":"Língua Portuguesa","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-3-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564682.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564682.jpg"},
  {"id":"inade-p3-1742564701","inideCode":"INADE / MED","title":"Estudo do Meio","kind":"programa","disciplina":"Estudo do Meio","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-3-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564701.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564701.jpg"},
  {"id":"inade-p3-1742564746","inideCode":"INADE / MED","title":"Educação Manual e Plástica","kind":"programa","disciplina":"Educação Manual e Plástica","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-3-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564746.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564746.jpg"},
  {"id":"inade-p3-1742564774","inideCode":"INADE / MED","title":"Educação Física","kind":"programa","disciplina":"Educação Física","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-3-classe-educacao-fisica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564774.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564774.jpg"},
  {"id":"inade-p3-1742564791","inideCode":"INADE / MED","title":"Educação Musical","kind":"programa","disciplina":"Educação Musical","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-3-classe-educacao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564791.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564791.jpg"},
  {"id":"inade-p4-1742564836","inideCode":"INADE / MED","title":"Matemática","kind":"programa","disciplina":"Matemática","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-4-classe-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564836.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564836.jpg"},
  {"id":"inade-p4-1742564854","inideCode":"INADE / MED","title":"Língua Portuguesa","kind":"programa","disciplina":"Língua Portuguesa","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-4-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564854.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564854.jpg"},
  {"id":"inade-p4-1742564874","inideCode":"INADE / MED","title":"Estudo do Meio","kind":"programa","disciplina":"Estudo do Meio","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-4-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564874.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564874.jpg"},
  {"id":"inade-p4-1742564899","inideCode":"INADE / MED","title":"Educação Manual e Plástica","kind":"programa","disciplina":"Educação Manual e Plástica","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-4-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564899.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564899.jpg"},
  {"id":"inade-p4-1742564922","inideCode":"INADE / MED","title":"Educação Física","kind":"programa","disciplina":"Educação Física","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-4-classe-educacao-fisica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564922.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564922.jpg"},
  {"id":"inade-p4-1742564941","inideCode":"INADE / MED","title":"Educação Musical","kind":"programa","disciplina":"Educação Musical","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-4-classe-educacao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742564941.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742564941.jpg"},
  {"id":"inade-p5-1742565008","inideCode":"INADE / MED","title":"Matemática","kind":"programa","disciplina":"Matemática","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565008.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565008.jpg"},
  {"id":"inade-p5-1742565026","inideCode":"INADE / MED","title":"Língua Portuguesa","kind":"programa","disciplina":"Língua Portuguesa","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565026.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565026.jpg"},
  {"id":"inade-p5-1742565059","inideCode":"INADE / MED","title":"Educação Manual e Plástica","kind":"programa","disciplina":"Educação Manual e Plástica","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565059.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565059.jpg"},
  {"id":"inade-p5-1742565078","inideCode":"INADE / MED","title":"Ciências da Natureza","kind":"programa","disciplina":"Ciências da Natureza","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-ciencias-da-natureza.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565078.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565078.jpg"},
  {"id":"inade-p5-1742565116","inideCode":"INADE / MED","title":"Geografia","kind":"programa","disciplina":"Geografia","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-geografia.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565116.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565116.jpg"},
  {"id":"inade-p5-1742565132","inideCode":"INADE / MED","title":"História","kind":"programa","disciplina":"História","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-historia.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565132.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565132.jpg"},
  {"id":"inade-p5-1742565177","inideCode":"INADE / MED","title":"Educação Física","kind":"programa","disciplina":"Educação Física","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-educacao-fisica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565177.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565177.jpg"},
  {"id":"inade-p5-1742565205","inideCode":"INADE / MED","title":"Educação Musical","kind":"programa","disciplina":"Educação Musical","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-educacao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565205.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565205.jpg"},
  {"id":"inade-p5-1742565505","inideCode":"INADE / MED","title":"Educação Moral e Cívica","kind":"programa","disciplina":"Educação Moral e Cívica","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-5-classe-educacao-moral-e-civica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565505.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565505.jpg"},
  {"id":"inade-p6-1742565570","inideCode":"INADE / MED","title":"Matemática","kind":"programa","disciplina":"Matemática","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-matematica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565570.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565570.jpg"},
  {"id":"inade-p6-1742565591","inideCode":"INADE / MED","title":"Língua Portuguesa","kind":"programa","disciplina":"Língua Portuguesa","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565591.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565591.jpg"},
  {"id":"inade-p6-1742565611","inideCode":"INADE / MED","title":"Educação Manual e Plástica","kind":"programa","disciplina":"Educação Manual e Plástica","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565611.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565611.jpg"},
  {"id":"inade-p6-1742565630","inideCode":"INADE / MED","title":"Ciências da Natureza","kind":"programa","disciplina":"Ciências da Natureza","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-ciencias-da-natureza.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565630.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565630.jpg"},
  {"id":"inade-p6-1742565658","inideCode":"INADE / MED","title":"Educação Moral e Cívica","kind":"programa","disciplina":"Educação Moral e Cívica","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-educacao-moral-e-civica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565658.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565658.jpg"},
  {"id":"inade-p6-1742565675","inideCode":"INADE / MED","title":"Geografia","kind":"programa","disciplina":"Geografia","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-geografia.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565675.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565675.jpg"},
  {"id":"inade-p6-1742565692","inideCode":"INADE / MED","title":"História","kind":"programa","disciplina":"História","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-historia.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565692.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565692.jpg"},
  {"id":"inade-p6-1742565728","inideCode":"INADE / MED","title":"Educação Musical","kind":"programa","disciplina":"Educação Musical","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-educacao-musical.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742565728.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742565728.jpg"},
  {"id":"inade-p6-1742566016","inideCode":"INADE / MED","title":"Educação Física","kind":"programa","disciplina":"Educação Física","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2025","publisher":"INADE — Ministério da Educação de Angola","fileName":"programa-6-classe-educacao-fisica.pdf","sourcePdfUrl":"https://inade.gov.ao/storage/programa/programa-1742566016.pdf","sourceCoverUrl":"https://inade.gov.ao/storage/capa/capa-1742566016.png"},
  {"id":"xilonga-p1-emp01-lr","inideCode":"XILONGA / MED","title":"Educação Manual e Plástica","kind":"manual","disciplina":"Educação Manual e Plástica","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-1-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/1classe/EMP01-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/1classe/EMP01.webp"},
  {"id":"xilonga-p1-mat01-lr","inideCode":"XILONGA / MED","title":"Matemática","kind":"manual","disciplina":"Matemática","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-1-classe-matematica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/1classe/MAT01-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/1classe/MAT01.webp"},
  {"id":"xilonga-p1-em-lr","inideCode":"XILONGA / MED","title":"Educação Musical","kind":"manual","disciplina":"Educação Musical","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-1-classe-educacao-musical.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/1classe/EM-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/1classe/EM.webp"},
  {"id":"xilonga-p1-edm01-lr","inideCode":"XILONGA / MED","title":"Estudo do Meio","kind":"manual","disciplina":"Estudo do Meio","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-1-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/1classe/EDM01-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/1classe/EDM01.webp"},
  {"id":"xilonga-p1-prt01-lr","inideCode":"XILONGA / MED","title":"Língua Portuguesa","kind":"manual","disciplina":"Língua Portuguesa","classe":"1.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-1-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/1classe/PRT01-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/1classe/PRT01.webp"},
  {"id":"xilonga-p2-prt02-lr","inideCode":"XILONGA / MED","title":"Língua Portuguesa","kind":"manual","disciplina":"Língua Portuguesa","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-2-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/2classe/PRT02-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/2classe/PRT02.webp"},
  {"id":"xilonga-p2-edm02-lr","inideCode":"XILONGA / MED","title":"Estudo do Meio","kind":"manual","disciplina":"Estudo do Meio","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-2-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/2classe/EDM02-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/2classe/EDM02.webp"},
  {"id":"xilonga-p2-emp02-lr","inideCode":"XILONGA / MED","title":"Educação Manual e Plástica","kind":"manual","disciplina":"Educação Manual e Plástica","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-2-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/2classe/EMP02-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/2classe/EMP02.webp"},
  {"id":"xilonga-p2-em-lr","inideCode":"XILONGA / MED","title":"Educação Musical","kind":"manual","disciplina":"Educação Musical","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-2-classe-educacao-musical.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/2classe/EM-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/2classe/EM.webp"},
  {"id":"xilonga-p3-em03-04","inideCode":"XILONGA / MED","title":"Educação Musical","kind":"manual","disciplina":"Educação Musical","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-3-classe-educacao-musical.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/3classe/EM03-04.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/3classe/EM03.webp"},
  {"id":"xilonga-p3-edm03-lr","inideCode":"XILONGA / MED","title":"Estudo do Meio","kind":"manual","disciplina":"Estudo do Meio","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-3-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/3classe/EDM03-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/3classe/EDM03.webp"},
  {"id":"xilonga-p3-mat03-lr","inideCode":"XILONGA / MED","title":"Matemática","kind":"manual","disciplina":"Matemática","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-3-classe-matematica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/3classe/MAT03-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/3classe/MAT03.webp"},
  {"id":"xilonga-p3-prt03-lr","inideCode":"XILONGA / MED","title":"Língua Portuguesa","kind":"manual","disciplina":"Língua Portuguesa","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-3-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/3classe/PRT03-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/3classe/PRT03.webp"},
  {"id":"xilonga-p4-edm04-lr","inideCode":"XILONGA / MED","title":"Estudo do Meio","kind":"manual","disciplina":"Estudo do Meio","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-4-classe-estudo-do-meio.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/4classe/EDM04-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/4classe/EDM04.webp"},
  {"id":"xilonga-p4-emp04-lr","inideCode":"XILONGA / MED","title":"Educação Manual e Plástica","kind":"manual","disciplina":"Educação Manual e Plástica","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-4-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/4classe/EMP04-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/4classe/EMP04.webp"},
  {"id":"xilonga-p4-mat04-lr","inideCode":"XILONGA / MED","title":"Matemática","kind":"manual","disciplina":"Matemática","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-4-classe-matematica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/4classe/MAT04-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/4classe/MAT04.webp"},
  {"id":"xilonga-p4-prt04-lr","inideCode":"XILONGA / MED","title":"Língua Portuguesa","kind":"manual","disciplina":"Língua Portuguesa","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-4-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/4classe/PRT04-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/4classe/PRT04.webp"},
  {"id":"xilonga-p4-em03-04","inideCode":"XILONGA / MED","title":"Educação Musical","kind":"manual","disciplina":"Educação Musical","classe":"4.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-4-classe-educacao-musical.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/4classe/EM03-04.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/4classe/EM04.webp"},
  {"id":"xilonga-p5-cdn05-lr","inideCode":"XILONGA / MED","title":"Ciências da Natureza","kind":"manual","disciplina":"Ciências da Natureza","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-ciencias-da-natureza.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/CDN05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/CDN05.webp"},
  {"id":"xilonga-p5-emc05-lr","inideCode":"XILONGA / MED","title":"Educação Moral e Cívica","kind":"manual","disciplina":"Educação Moral e Cívica","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-educacao-moral-e-civica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/EMC05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/EMC05.webp"},
  {"id":"xilonga-p5-grf05-lr","inideCode":"XILONGA / MED","title":"Geografia","kind":"manual","disciplina":"Geografia","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-geografia.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/GRF05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/GRF05.webp"},
  {"id":"xilonga-p5-emp05-lr","inideCode":"XILONGA / MED","title":"Educação Manual e Plástica","kind":"manual","disciplina":"Educação Manual e Plástica","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/EMP05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/EMP05.webp"},
  {"id":"xilonga-p5-his05-lr","inideCode":"XILONGA / MED","title":"História","kind":"manual","disciplina":"História","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-historia.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/HIS05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/HIS05.webp"},
  {"id":"xilonga-p5-mat05-lr","inideCode":"XILONGA / MED","title":"Matemática","kind":"manual","disciplina":"Matemática","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-matematica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/MAT05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/MAT05.webp"},
  {"id":"xilonga-p5-prt05-lr","inideCode":"XILONGA / MED","title":"Língua Portuguesa","kind":"manual","disciplina":"Língua Portuguesa","classe":"5.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-5-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/5classe/PRT05-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/5classe/PRT05.webp"},
  {"id":"xilonga-p6-cdn06-lr","inideCode":"XILONGA / MED","title":"Ciências da Natureza","kind":"manual","disciplina":"Ciências da Natureza","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-ciencias-da-natureza.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/CDN06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/CDN06.webp"},
  {"id":"xilonga-p6-emc06-lr","inideCode":"XILONGA / MED","title":"Educação Moral e Cívica","kind":"manual","disciplina":"Educação Moral e Cívica","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-educacao-moral-e-civica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/EMC06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/EMC06.webp"},
  {"id":"xilonga-p6-emp06-lr","inideCode":"XILONGA / MED","title":"Educação Manual e Plástica","kind":"manual","disciplina":"Educação Manual e Plástica","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/EMP06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/EMP06.webp"},
  {"id":"xilonga-p6-grf06-lr","inideCode":"XILONGA / MED","title":"Geografia","kind":"manual","disciplina":"Geografia","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-geografia.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/GRF06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/GRF06.webp"},
  {"id":"xilonga-p6-his06-lr","inideCode":"XILONGA / MED","title":"História","kind":"manual","disciplina":"História","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-historia.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/HIS06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/HIS06.webp"},
  {"id":"xilonga-p6-mat06-lr","inideCode":"XILONGA / MED","title":"Matemática","kind":"manual","disciplina":"Matemática","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-matematica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/MAT06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/MAT06.webp"},
  {"id":"xilonga-p6-prt06-lr","inideCode":"XILONGA / MED","title":"Língua Portuguesa","kind":"manual","disciplina":"Língua Portuguesa","classe":"6.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-6-classe-lingua-portuguesa.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/6classe/PRT06-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/6classe/PRT06.webp"},
  {"id":"xilonga-p2-mat02-lr","inideCode":"XILONGA / MED","title":"Matemática","kind":"manual","disciplina":"Matemática","classe":"2.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-2-classe-matematica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/2classe/MAT02-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/2classe/MAT02.webp"},
  {"id":"xilonga-p3-emp03-lr","inideCode":"XILONGA / MED","title":"Educação Manual e Plástica","kind":"manual","disciplina":"Educação Manual e Plástica","classe":"3.ª Classe","ciclo":"Ensino Primário","editionYear":"2024","publisher":"Ministério da Educação de Angola (Xilonga)","fileName":"manual-3-classe-educacao-manual-e-plastica.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/pdfs/livros/3classe/EMP03-LR.pdf","sourceCoverUrl":"https://xilonga.med.gov.ao/images/Livros/Capas/3classe/EMP03.webp"},
  {"id":"med-lei-32-20","inideCode":"MED Angola","title":"Lei de Bases do Sistema de Educação e Ensino (Lei n.º 32/20)","kind":"guia_metodologico","disciplina":"Legislação Educativa","classe":"Normativos MED","ciclo":"Formação de Professores","editionYear":"2020","publisher":"República de Angola / MED","fileName":"lei-32-20-bases-sistema-educacao-ensino.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/site/assets/pdf/lei.pdf"},
  {"id":"med-dp-321-20","inideCode":"MED Angola","title":"Regulamento de Ensino a Distância e Semi-Presencial (DP n.º 321/20)","kind":"guia_metodologico","disciplina":"Ensino a Distância","classe":"Normativos MED","ciclo":"Formação de Professores","editionYear":"2020","publisher":"República de Angola / MED","fileName":"dp-321-20-regulamento-ensino-distancia.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/site/assets/pdf/regulamento_ead.pdf"},
  {"id":"med-dp-222-20","inideCode":"MED Angola","title":"Estatuto Orgânico do Ministério da Educação (DP n.º 222/20)","kind":"guia_metodologico","disciplina":"Organização Escolar","classe":"Normativos MED","ciclo":"Formação de Professores","editionYear":"2020","publisher":"República de Angola / MED","fileName":"dp-222-20-estatuto-organico-med.pdf","sourcePdfUrl":"https://xilonga.med.gov.ao/site/assets/pdf/decreto.pdf"},
];

export function officialEntryToMaterialItem(entry: InideOfficialCatalogEntry): InideMaterialItem {
  return {
    id: entry.id,
    inideCode: entry.inideCode,
    title: entry.title,
    kind: entry.kind,
    subjectArea: entry.disciplina,
    gradeLevel: normalizeGradeLevel(entry.classe),
    educationCycle: entry.ciclo,
    editionYear: entry.editionYear,
    publisher: entry.publisher,
    curricularUnits: entry.curricularUnits || [],
    attachmentName: entry.fileName,
    attachmentDataUrl: entry.sourcePdfUrl
      ? `/api/inide-official/${encodeURIComponent(entry.id)}/pdf`
      : undefined,
    externalSourceUrl: entry.sourcePdfUrl || undefined,
    coverUrl: entry.sourceCoverUrl
      ? `/api/inide-official/${encodeURIComponent(entry.id)}/cover`
      : undefined,
    suppliedBy: entry.publisher,
    updatedAt: `${entry.editionYear}-01-01T00:00:00.000Z`,
    isOfficialCatalog: true,
    hasDownloadableFile: Boolean(entry.sourcePdfUrl),
  };
}

function buildDedupKey(item: InideMaterialItem): string {
  return [
    item.kind,
    normalizeInideText(item.educationCycle),
    normalizeInideText(normalizeGradeLevel(item.gradeLevel)),
    normalizeInideText(cleanMaterialTitle(item.title)),
    normalizeInideText(item.attachmentName || ''),
  ].join('|');
}

function buildSoftKey(item: InideMaterialItem): string {
  return [
    item.kind,
    normalizeInideText(item.educationCycle),
    normalizeInideText(normalizeGradeLevel(item.gradeLevel)),
    normalizeInideText(item.subjectArea),
    normalizeInideText(cleanMaterialTitle(item.title)),
  ].join('|');
}

export function deduplicateInideMaterials(items: InideMaterialItem[]): InideMaterialItem[] {
  const exactMap = new Map<string, InideMaterialItem>();
  const softMap = new Map<string, InideMaterialItem>();

  for (const item of items) {
    const exactKey = buildDedupKey(item);
    const softKey = buildSoftKey(item);

    const existing = exactMap.get(exactKey) || softMap.get(softKey);
    if (!existing) {
      exactMap.set(exactKey, item);
      softMap.set(softKey, item);
      continue;
    }

    const itemHasFile = Boolean(item.attachmentDataUrl || item.externalSourceUrl);
    const existingHasFile = Boolean(existing.attachmentDataUrl || existing.externalSourceUrl);
    const preferIncoming =
      (itemHasFile && !existingHasFile) ||
      (!item.isOfficialCatalog && existing.isOfficialCatalog) ||
      (itemHasFile === existingHasFile && (item.updatedAt || '') > (existing.updatedAt || ''));

    if (preferIncoming) {
      exactMap.set(exactKey, item);
      softMap.set(softKey, item);
    }
  }

  return Array.from(new Set(exactMap.values())).sort((a, b) => {
    const cycleDiff = getInideCycleOrder(a.educationCycle) - getInideCycleOrder(b.educationCycle);
    if (cycleDiff !== 0) return cycleDiff;
    const gradeDiff = getInideGradeOrder(a.gradeLevel) - getInideGradeOrder(b.gradeLevel);
    if (gradeDiff !== 0) return gradeDiff;
    return cleanMaterialTitle(a.title).localeCompare(cleanMaterialTitle(b.title), 'pt');
  });
}

export function mergeCatalogAndMaterials(
  dynamicMaterials: InideMaterialItem[],
  catalogEntries: InideOfficialCatalogEntry[] = INIDE_OFFICIAL_CATALOG
): InideMaterialItem[] {
  const normalizedDynamic = (Array.isArray(dynamicMaterials) ? dynamicMaterials : []).map((m) => ({
    ...m,
    gradeLevel: normalizeGradeLevel(m.gradeLevel),
    hasDownloadableFile: Boolean(m.attachmentDataUrl || m.externalSourceUrl),
    isOfficialCatalog: false,
  }));
  const mappedCatalog = catalogEntries.map(officialEntryToMaterialItem);
  return deduplicateInideMaterials([...normalizedDynamic, ...mappedCatalog]);
}
