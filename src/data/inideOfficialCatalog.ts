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
    description: 'Planos curriculares oficiais, objectivos gerais e conteúdos programáticos por classe e disciplina.',
    accentColor: '#f75142',
    folderFront: '#f75142',
    folderBack: '#c83a2d',
    sheetTint: '#fff5f4',
  },
  manual: {
    id: 'manual',
    label: 'Manuais Escolares',
    shortLabel: 'Manuais',
    description: 'Livros do aluno, cadernos de actividades e compêndios aprovados pelo INIDE / MED.',
    accentColor: '#2563eb',
    folderFront: '#3b82f6',
    folderBack: '#1d4ed8',
    sheetTint: '#f0f6ff',
  },
  guia_metodologico: {
    id: 'guia_metodologico',
    label: 'Guias Metodológicos',
    shortLabel: 'Guias',
    description: 'Orientações didácticas, planos de aula e cadernos de apoio pedagógico ao professor.',
    accentColor: '#0f766e',
    folderFront: '#14b8a6',
    folderBack: '#0f766e',
    sheetTint: '#f0fdfa',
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
    combined.includes('imne')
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
    ['Ciências da Natureza', ['ciencias da natureza', 'ciencias naturais']],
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
    ['Educação Física', ['educacao fisica']],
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
  if (norm.includes('guia') || norm.includes('orientacao') || norm.includes('metodologic') || norm.includes('professor')) {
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
  const m = norm.match(/(\d{1,2})/);
  if (m) return Number(m[1]);
  return 99;
}

function makeEntry(
  id: string,
  kind: InideMaterialKind,
  ciclo: InideEducationCycle,
  classe: string,
  disciplina: string,
  title: string,
  editionYear = '2024',
  curricularUnits: string[] = []
): InideOfficialCatalogEntry {
  const slug = normalizeInideText(`${kind}-${classe}-${disciplina}`).replace(/[^a-z0-9]+/g, '-');
  return {
    id,
    inideCode: 'INIDE / MED',
    title,
    kind,
    disciplina,
    classe,
    ciclo,
    editionYear,
    publisher: 'INIDE — Ministério da Educação de Angola',
    fileName: `${slug}.pdf`,
    // Mantemos vazio quando ainda não foi carregado/importado um ficheiro PDF oficial local
    // para evitar links quebrados; ao importar por URL ou carregar PDF, fica imediatamente disponível.
    sourcePdfUrl: '',
    curricularUnits,
  };
}

/**
 * Catálogo oficial estruturado do Acervo Curricular INIDE / MED Angola.
 * Abrange os 6 ciclos do sistema educativo angolano (Pré-Escolar à 13.ª Classe),
 * com Programas de Ensino, Manuais Escolares e Guias Metodológicos prontos
 * para associação a ficheiros PDF reais (por upload local ou importação de URL pública).
 */
export const INIDE_OFFICIAL_CATALOG: InideOfficialCatalogEntry[] = [
  // Educação Pré-Escolar
  makeEntry('cat-pre-prog-global', 'programa', 'Educação Pré-Escolar', 'Pré-Escolar', 'Multidisciplinar', 'Programa da Educação Pré-Escolar (Iniciação)', '2023', ['Linguagem e Comunicação', 'Raciocínio Lógico', 'Expressão Motora e Plástica', 'Conhecimento do Meio']),
  makeEntry('cat-pre-man-atividades', 'manual', 'Educação Pré-Escolar', 'Pré-Escolar', 'Multidisciplinar', 'Caderno de Actividades — Pré-Escolar', '2023', ['Grafomotricidade', 'Cores e Formas', 'Números Iniciais']),
  makeEntry('cat-pre-guia-educador', 'guia_metodologico', 'Educação Pré-Escolar', 'Pré-Escolar', 'Multidisciplinar', 'Guia Metodológico do Educador de Infância', '2023', ['Organização da Sala', 'Rotinas Pedagógicas', 'Avaliação Qualitativa']),
  makeEntry('cat-ini-prog-global', 'programa', 'Educação Pré-Escolar', 'Iniciação', 'Multidisciplinar', 'Programa da Classe de Iniciação', '2023', ['Oralidade', 'Pré-Matemática', 'Educação Plástica e Musical']),
  makeEntry('cat-ini-man-ativ', 'manual', 'Educação Pré-Escolar', 'Iniciação', 'Multidisciplinar', 'Manual da Classe de Iniciação', '2023'),
  makeEntry('cat-ini-guia-prof', 'guia_metodologico', 'Educação Pré-Escolar', 'Iniciação', 'Multidisciplinar', 'Guia Metodológico — Classe de Iniciação', '2023'),

  // Ensino Primário (1.ª à 6.ª Classe)
  ...(['1.ª Classe', '2.ª Classe', '3.ª Classe', '4.ª Classe', '5.ª Classe', '6.ª Classe'] as const).flatMap((classe) => {
    const n = classe.slice(0, 1);
    const baseSubjects = Number(n) <= 4
      ? ['Língua Portuguesa', 'Matemática', 'Estudo do Meio', 'Educação Manual e Plástica', 'Educação Musical', 'Educação Física']
      : ['Língua Portuguesa', 'Matemática', 'Ciências da Natureza', 'História', 'Geografia', 'Educação Moral e Cívica', 'Educação Manual e Plástica', 'Educação Musical', 'Educação Física'];
    const entries: InideOfficialCatalogEntry[] = [];
    for (const subj of baseSubjects) {
      const code = normalizeInideText(subj).replace(/[^a-z0-9]/g, '').slice(0, 6);
      entries.push(
        makeEntry(`cat-p${n}-prog-${code}`, 'programa', 'Ensino Primário', classe, subj, `Programa - ${subj} (${classe})`, '2024', ['Objectivos Gerais', 'Conteúdos Trimestrais', 'Avaliação'])
      );
      if (['Língua Portuguesa', 'Matemática', 'Estudo do Meio', 'Ciências da Natureza', 'História', 'Geografia'].includes(subj)) {
        entries.push(
          makeEntry(`cat-p${n}-man-${code}`, 'manual', 'Ensino Primário', classe, subj, `Manual - ${subj} (${classe})`, '2024')
        );
        entries.push(
          makeEntry(`cat-p${n}-guia-${code}`, 'guia_metodologico', 'Ensino Primário', classe, subj, `Guia Metodológico - ${subj} (${classe})`, '2024')
        );
      }
    }
    return entries;
  }),

  // I Ciclo do Secundário (7.ª, 8.ª e 9.ª Classe)
  ...(['7.ª Classe', '8.ª Classe', '9.ª Classe'] as const).flatMap((classe) => {
    const n = classe.slice(0, 1);
    const subjects = [
      'Língua Portuguesa',
      'Matemática',
      'Biologia',
      'Física',
      'Química',
      'História',
      'Geografia',
      'Língua Inglesa',
      'Língua Francesa',
      'Educação Moral e Cívica',
      'Educação Visual e Plástica',
      'Educação Laboral',
      'Educação Física',
    ];
    const entries: InideOfficialCatalogEntry[] = [];
    for (const subj of subjects) {
      const code = normalizeInideText(subj).replace(/[^a-z0-9]/g, '').slice(0, 6);
      entries.push(
        makeEntry(`cat-c1-${n}-prog-${code}`, 'programa', 'I Ciclo do Secundário', classe, subj, `Programa - ${subj} (${classe})`, '2024')
      );
      if (['Língua Portuguesa', 'Matemática', 'Biologia', 'Física', 'Química', 'História', 'Geografia', 'Língua Inglesa'].includes(subj)) {
        entries.push(
          makeEntry(`cat-c1-${n}-man-${code}`, 'manual', 'I Ciclo do Secundário', classe, subj, `Manual - ${subj} (${classe})`, '2024')
        );
        entries.push(
          makeEntry(`cat-c1-${n}-guia-${code}`, 'guia_metodologico', 'I Ciclo do Secundário', classe, subj, `Guia Metodológico - ${subj} (${classe})`, '2024')
        );
      }
    }
    return entries;
  }),

  // II Ciclo do Secundário (10.ª, 11.ª e 12.ª Classe)
  ...(['10.ª Classe', '11.ª Classe', '12.ª Classe'] as const).flatMap((classe) => {
    const n = classe.slice(0, 2);
    const subjects = [
      'Língua Portuguesa',
      'Matemática',
      'Física',
      'Química',
      'Biologia',
      'Filosofia',
      'História',
      'Geografia',
      'Língua Inglesa',
      'Informática',
      'Desenho Técnico',
      'Educação Física',
    ];
    const entries: InideOfficialCatalogEntry[] = [];
    for (const subj of subjects) {
      const code = normalizeInideText(subj).replace(/[^a-z0-9]/g, '').slice(0, 6);
      entries.push(
        makeEntry(`cat-c2-${n}-prog-${code}`, 'programa', 'II Ciclo do Secundário', classe, subj, `Programa - ${subj} (${classe})`, '2024')
      );
      if (['Língua Portuguesa', 'Matemática', 'Física', 'Química', 'Biologia', 'Filosofia'].includes(subj)) {
        entries.push(
          makeEntry(`cat-c2-${n}-man-${code}`, 'manual', 'II Ciclo do Secundário', classe, subj, `Manual - ${subj} (${classe})`, '2024')
        );
      }
    }
    return entries;
  }),

  // Ensino Técnico-Profissional (10.ª à 13.ª Classe)
  ...(['10.ª Classe', '11.ª Classe', '12.ª Classe', '13.ª Classe'] as const).flatMap((classe) => {
    const n = classe.slice(0, 2);
    const subjects = ['Agro-Pecuária', 'Informática', 'Desenho Técnico', 'Empreendedorismo', 'Matemática'];
    return subjects.map((subj) => {
      const code = normalizeInideText(subj).replace(/[^a-z0-9]/g, '').slice(0, 6);
      return makeEntry(
        `cat-tp-${n}-prog-${code}`,
        'programa',
        'Ensino Técnico-Profissional',
        classe,
        subj,
        `Programa Técnico - ${subj} (${classe})`,
        '2024'
      );
    });
  }),

  // Formação de Professores (10.ª à 13.ª Classe)
  ...(['10.ª Classe', '11.ª Classe', '12.ª Classe', '13.ª Classe'] as const).flatMap((classe) => {
    const n = classe.slice(0, 2);
    return [
      makeEntry(`cat-fp-${n}-prog-ped`, 'programa', 'Formação de Professores', classe, 'Pedagogia e Didáctica', `Programa - Pedagogia e Didáctica (${classe})`, '2024'),
      makeEntry(`cat-fp-${n}-prog-psi`, 'programa', 'Formação de Professores', classe, 'Psicologia', `Programa - Psicologia da Educação (${classe})`, '2024'),
      makeEntry(`cat-fp-${n}-guia-pra`, 'guia_metodologico', 'Formação de Professores', classe, 'Pedagogia e Didáctica', `Guia Metodológico - Prática Pedagógica (${classe})`, '2024'),
    ];
  }),
];

export function officialEntryToMaterialItem(entry: InideOfficialCatalogEntry): InideMaterialItem {
  const hasRemote = Boolean(entry.sourcePdfUrl && entry.sourcePdfUrl.trim().length > 0);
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
    attachmentDataUrl: hasRemote ? `/api/inide-official/${encodeURIComponent(entry.id)}/pdf` : undefined,
    externalSourceUrl: hasRemote ? entry.sourcePdfUrl : undefined,
    coverUrl: entry.sourceCoverUrl ? `/api/inide-official/${encodeURIComponent(entry.id)}/cover` : undefined,
    suppliedBy: 'Catálogo Oficial INIDE / MED',
    updatedAt: `${entry.editionYear}-01-01T00:00:00.000Z`,
    isOfficialCatalog: true,
    hasDownloadableFile: hasRemote,
    sourceUnavailableNote: hasRemote
      ? undefined
      : 'Documento catalogado. Carregue o ficheiro PDF oficial ou importe por URL para activar a leitura integrada.',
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

    // Prioriza sempre registos dinâmicos (com PDF carregado/importado) sobre placeholders do catálogo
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
