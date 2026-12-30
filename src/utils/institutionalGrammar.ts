/**
 * Motor de Concordância Gramatical e Artigos Institucionais (PT-AO / SIGRE).
 *
 * Identifica automaticamente género, número, quantificadores e contracções
 * preposicionais adequadas para escolas e órgãos educativos em anúncios,
 * comunicados oficiais, circulares, editais e exportação PDF:
 *
 * - "A todas as Escolas do Município" (sem crase antes de "todas/todos/toda/todo")
 * - "Ao Complexo Escolar N.º 166" / "do Complexo Escolar..." / "no Complexo Escolar..."
 * - "À Escola Primária N.º 314" / "da Escola Primária..." / "na Escola Primária..."
 * - "Ao Liceu...", "Ao Magistério...", "Ao Instituto Politécnico...", "Ao Colégio..."
 * - "Às Escolas Primárias...", "Aos Complexos Escolares...", "À Direcção Municipal..."
 */

export type GrammaticalGender = 'm' | 'f';
export type GrammaticalNumber = 's' | 'p';
export type PortuguesePreposition = 'a' | 'de' | 'em' | 'por';

export interface InstitutionalGrammarProfile {
  /** Nome limpo sem artigo redundante no início (para composição com preposição). */
  cleanName: string;
  /** Nome original aparado. */
  originalName: string;
  gender: GrammaticalGender;
  number: GrammaticalNumber;
  /** True quando começa por quantificador indefinido ("Todas as...", "Todos os...", "Toda a...", "Todo o..."), caso em que NÃO existe crase. */
  isQuantified: boolean;
  /** Categoria/termo institucional reconhecido (ex.: "Complexo Escolar", "Escola Primária", "Liceu"). */
  termLabel: string;
  /** Artigo definido correspondente (vazio quando já tem quantificador próprio). */
  article: '' | 'o' | 'a' | 'os' | 'as';
  /** Contracção com preposição "a" (ex.: "ao", "à", "aos", "às", "a"). */
  prepA: 'ao' | 'à' | 'aos' | 'às' | 'a';
  /** Cabeçalho formal em maiúsculas para a folha oficial A4 (ex.: "AO", "À", "AOS", "ÀS", "A"). */
  prepAHeading: 'AO' | 'À' | 'AOS' | 'ÀS' | 'A';
  /** Contracção com preposição "de" (ex.: "do", "da", "dos", "das", "de"). */
  prepDe: 'do' | 'da' | 'dos' | 'das' | 'de';
  /** Contracção com preposição "em" (ex.: "no", "na", "nos", "nas", "em"). */
  prepEm: 'no' | 'na' | 'nos' | 'nas' | 'em';
  /** Contracção com preposição "por" (ex.: "pelo", "pela", "pelos", "pelas", "por"). */
  prepPor: 'pelo' | 'pela' | 'pelos' | 'pelas' | 'por';
  /** Explicação curta e legível para ajudar o redactor a confirmar o artigo correcto. */
  grammarHint: string;
}

export interface TargetSchoolsAddressResolution {
  /** Linha de preposição/tratamento no topo do bloco destinatário A4 (ex.: "A", "AO", "À", "ÀS DIRECÇÕES DAS ESCOLAS"). */
  headingPreposition: string;
  /** Texto do(s) destinatário(s) logo abaixo do cabeçalho (ex.: "Todas as Escolas do Município", "Complexo Escolar N.º 166"). */
  headingTarget: string;
  /** Forma completa para uso no corpo da frase após "comunica ..." (ex.: "a todas as escolas do município", "ao Complexo Escolar N.º 166", "à Escola Primária N.º 314"). */
  inlineAddressee: string;
  /** Forma capitalizada para etiquetas, pré-visualizações e cartões (ex.: "Ao Complexo Escolar N.º 166", "À Escola Primária N.º 314", "A Todas as Escolas do Município"). */
  displayPhrase: string;
  /** Etiqueta curta explicativa do artigo/termo identificado (ex.: "AO · Complexo Escolar", "À · Escola Primária", "A · Sem crase antes de Todas"). */
  articleBadge: string;
  /** Nota gramatical de ajuda rápida para o utilizador. */
  grammarHint: string;
  /** Perfil principal quando existe 0 ou 1 alvo. */
  primaryProfile: InstitutionalGrammarProfile;
}

export interface InstitutionalArticleIssue {
  id: string;
  found: string;
  suggestion: string;
  reason: string;
}

interface TermRule {
  pattern: RegExp;
  gender: GrammaticalGender;
  number: GrammaticalNumber;
  termLabel: string;
}

function normalizeLookup(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingDefiniteArticle(raw: string): string {
  const trimmed = String(raw || '').trim();
  // Remove artigo definido isolado no início apenas se seguido por termo institucional
  // (preserva "Todas as...", "Todos os...", "Toda a...", "Todo o...")
  const stripped = trimmed.replace(/^(?:o|a|os|as)\s+(?=[A-ZÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ])/i, '');
  const norm = normalizeLookup(stripped);
  if (
    /^(?:complexos?|escolas?|liceus?|magisterios?|institutos?|colegios?|centros?|jardins?|jardim|unidades?|direcc?oes?|direcc?ao|secretarias?|coordenac(?:oes|ao)|repartic(?:oes|ao)|gabinetes?|nucleos?|polos?|internatos?|creches?|instituic(?:oes|ao)|directores?|directoras?|subdirectores?|subdirectoras?|professores?|professoras?|docentes?|encarregados?|alunos?|alunas?|rede\b)/i.test(
      norm
    )
  ) {
    return stripped;
  }
  return trimmed;
}

const INSTITUTIONAL_TERM_RULES: TermRule[] = [
  // Plurais masculinos
  { pattern: /^complexos?\s+escolares\b|^complexos\b/, gender: 'm', number: 'p', termLabel: 'Complexos Escolares' },
  { pattern: /^liceus\b/, gender: 'm', number: 'p', termLabel: 'Liceus' },
  { pattern: /^magisterios\b/, gender: 'm', number: 'p', termLabel: 'Magistérios' },
  { pattern: /^institutos\b/, gender: 'm', number: 'p', termLabel: 'Institutos' },
  { pattern: /^colegios\b/, gender: 'm', number: 'p', termLabel: 'Colégios' },
  { pattern: /^centros\b/, gender: 'm', number: 'p', termLabel: 'Centros Escolares' },
  { pattern: /^jardins\b/, gender: 'm', number: 'p', termLabel: 'Jardins de Infância' },
  { pattern: /^estabelecimentos\b/, gender: 'm', number: 'p', termLabel: 'Estabelecimentos de Ensino' },
  { pattern: /^gabinetes\b/, gender: 'm', number: 'p', termLabel: 'Gabinetes' },
  { pattern: /^nucleos\b/, gender: 'm', number: 'p', termLabel: 'Núcleos' },
  { pattern: /^polos\b/, gender: 'm', number: 'p', termLabel: 'Polos' },
  { pattern: /^departamentos\b/, gender: 'm', number: 'p', termLabel: 'Departamentos' },
  { pattern: /^conselhos\b/, gender: 'm', number: 'p', termLabel: 'Conselhos' },
  { pattern: /^(?:sub)?directores\b/, gender: 'm', number: 'p', termLabel: 'Directores' },
  { pattern: /^professores\b|^docentes\b/, gender: 'm', number: 'p', termLabel: 'Professores' },
  { pattern: /^encarregados\b/, gender: 'm', number: 'p', termLabel: 'Encarregados de Educação' },
  { pattern: /^coordenadores\b/, gender: 'm', number: 'p', termLabel: 'Coordenadores' },
  { pattern: /^secretarios\b/, gender: 'm', number: 'p', termLabel: 'Secretários' },
  { pattern: /^alunos\b|^estudantes\b/, gender: 'm', number: 'p', termLabel: 'Alunos' },
  { pattern: /^funcionarios\b|^gestores\b/, gender: 'm', number: 'p', termLabel: 'Gestores' },

  // Plurais femininos
  { pattern: /^escolas\s+primarias\b/, gender: 'f', number: 'p', termLabel: 'Escolas Primárias' },
  { pattern: /^escolas\s+secundarias\b/, gender: 'f', number: 'p', termLabel: 'Escolas Secundárias' },
  { pattern: /^escolas\b/, gender: 'f', number: 'p', termLabel: 'Escolas' },
  { pattern: /^unidades\s+escolares\b|^unidades\b/, gender: 'f', number: 'p', termLabel: 'Unidades Escolares' },
  { pattern: /^instituicoes\b/, gender: 'f', number: 'p', termLabel: 'Instituições de Ensino' },
  { pattern: /^direcc?oes\b/, gender: 'f', number: 'p', termLabel: 'Direcções' },
  { pattern: /^secretarias\b/, gender: 'f', number: 'p', termLabel: 'Secretarias' },
  { pattern: /^coordenacoes\b/, gender: 'f', number: 'p', termLabel: 'Coordenações' },
  { pattern: /^reparticoes\b/, gender: 'f', number: 'p', termLabel: 'Repartições' },
  { pattern: /^comissoes\b/, gender: 'f', number: 'p', termLabel: 'Comissões' },
  { pattern: /^equipas\b|^equipes\b/, gender: 'f', number: 'p', termLabel: 'Equipas' },
  { pattern: /^creches\b/, gender: 'f', number: 'p', termLabel: 'Creches' },
  { pattern: /^(?:sub)?directoras\b/, gender: 'f', number: 'p', termLabel: 'Directoras' },
  { pattern: /^professoras\b/, gender: 'f', number: 'p', termLabel: 'Professoras' },
  { pattern: /^alunas\b/, gender: 'f', number: 'p', termLabel: 'Alunas' },

  // Singulares masculinos
  { pattern: /^complexo\s+escolar\b|^complexo\b/, gender: 'm', number: 's', termLabel: 'Complexo Escolar' },
  { pattern: /^liceu\b/, gender: 'm', number: 's', termLabel: 'Liceu' },
  { pattern: /^magisterio\b/, gender: 'm', number: 's', termLabel: 'Magistério' },
  { pattern: /^instituto\s+politecnico\b/, gender: 'm', number: 's', termLabel: 'Instituto Politécnico' },
  { pattern: /^instituto\s+medio\b/, gender: 'm', number: 's', termLabel: 'Instituto Médio' },
  { pattern: /^instituto\b/, gender: 'm', number: 's', termLabel: 'Instituto' },
  { pattern: /^colegio\b/, gender: 'm', number: 's', termLabel: 'Colégio' },
  { pattern: /^centro\s+de\s+formacao\b/, gender: 'm', number: 's', termLabel: 'Centro de Formação' },
  { pattern: /^centro\s+escolar\b|^centro\b/, gender: 'm', number: 's', termLabel: 'Centro Escolar' },
  { pattern: /^jardim\s+de\s+infancia\b|^jardim\b/, gender: 'm', number: 's', termLabel: 'Jardim de Infância' },
  { pattern: /^estabelecimento\b/, gender: 'm', number: 's', termLabel: 'Estabelecimento de Ensino' },
  { pattern: /^gabinete\b/, gender: 'm', number: 's', termLabel: 'Gabinete' },
  { pattern: /^nucleo\b/, gender: 'm', number: 's', termLabel: 'Núcleo Pedagógico' },
  { pattern: /^polo\b/, gender: 'm', number: 's', termLabel: 'Polo Escolar' },
  { pattern: /^internato\b/, gender: 'm', number: 's', termLabel: 'Internato' },
  { pattern: /^departamento\b/, gender: 'm', number: 's', termLabel: 'Departamento' },
  { pattern: /^conselho\b/, gender: 'm', number: 's', termLabel: 'Conselho' },
  { pattern: /^corpo\s+directivo\b|^corpo\s+docente\b|^corpo\b/, gender: 'm', number: 's', termLabel: 'Corpo Institucional' },
  { pattern: /^subdirector\b/, gender: 'm', number: 's', termLabel: 'Subdirector' },
  { pattern: /^director\b/, gender: 'm', number: 's', termLabel: 'Director' },
  { pattern: /^coordenador\b/, gender: 'm', number: 's', termLabel: 'Coordenador' },
  { pattern: /^secretario\b/, gender: 'm', number: 's', termLabel: 'Secretário' },
  { pattern: /^professor\b|^docente\b/, gender: 'm', number: 's', termLabel: 'Professor' },
  { pattern: /^encarregado\b/, gender: 'm', number: 's', termLabel: 'Encarregado de Educação' },
  { pattern: /^municipio\b|^sector\b|^servico\b|^posto\b/, gender: 'm', number: 's', termLabel: 'Órgão Municipal' },

  // Singulares femininos
  { pattern: /^escola\s+primaria\b/, gender: 'f', number: 's', termLabel: 'Escola Primária' },
  { pattern: /^escola\s+secundaria\b/, gender: 'f', number: 's', termLabel: 'Escola Secundária' },
  { pattern: /^escola\s+do\s+(?:i|1\.?[ºo]?)\s+ciclo\b/, gender: 'f', number: 's', termLabel: 'Escola do I Ciclo' },
  { pattern: /^escola\s+do\s+(?:ii|2\.?[ºo]?)\s+ciclo\b/, gender: 'f', number: 's', termLabel: 'Escola do II Ciclo' },
  { pattern: /^escola\s+de\s+formacao\b/, gender: 'f', number: 's', termLabel: 'Escola de Formação' },
  { pattern: /^escola\b/, gender: 'f', number: 's', termLabel: 'Escola' },
  { pattern: /^unidade\s+escolar\b|^unidade\s+organica\b|^unidade\b/, gender: 'f', number: 's', termLabel: 'Unidade Escolar' },
  { pattern: /^instituicao\b/, gender: 'f', number: 's', termLabel: 'Instituição de Ensino' },
  { pattern: /^direcc?ao\s+municipal\b/, gender: 'f', number: 's', termLabel: 'Direcção Municipal' },
  { pattern: /^direcc?ao\b/, gender: 'f', number: 's', termLabel: 'Direcção' },
  { pattern: /^secretaria\b/, gender: 'f', number: 's', termLabel: 'Secretaria' },
  { pattern: /^coordenacao\b/, gender: 'f', number: 's', termLabel: 'Coordenação' },
  { pattern: /^reparticao\b/, gender: 'f', number: 's', termLabel: 'Repartição' },
  { pattern: /^comissao\b/, gender: 'f', number: 's', termLabel: 'Comissão' },
  { pattern: /^equipa\b|^equipe\b/, gender: 'f', number: 's', termLabel: 'Equipa' },
  { pattern: /^rede\s+escolar\b|^rede\b/, gender: 'f', number: 's', termLabel: 'Rede Escolar' },
  { pattern: /^creche\b/, gender: 'f', number: 's', termLabel: 'Creche' },
  { pattern: /^delegacao\b|^inspecc?ao\b|^academia\b|^faculdade\b/, gender: 'f', number: 's', termLabel: 'Instituição' },
  { pattern: /^subdirectora\b/, gender: 'f', number: 's', termLabel: 'Subdirectora' },
  { pattern: /^directora\b/, gender: 'f', number: 's', termLabel: 'Directora' },
  { pattern: /^coordenadora\b/, gender: 'f', number: 's', termLabel: 'Coordenadora' },
  { pattern: /^professora\b/, gender: 'f', number: 's', termLabel: 'Professora' },
];

/**
 * Analisa o nome de uma escola, órgão ou público-alvo e devolve o perfil gramatical
 * completo (género, número, artigos e contracções em português).
 */
export function detectInstitutionalGrammar(rawName: string): InstitutionalGrammarProfile {
  const originalName = String(rawName || '').trim();
  const normalizedFull = normalizeLookup(originalName);

  // Regra crítica de português: quantificadores "Todas as", "Todos os", "Toda a", "Todo o", "Cada", "Qualquer"
  // NÃO admitem crase antes deles ("A todas as escolas", nunca "À todas as escolas"!).
  if (/^(?:todas\s+as|todos\s+os|toda\s+a|todo\s+o|cada\s+|qualquer\s+|quaisquer\s+)\b/.test(normalizedFull)) {
    const isFem = /^(?:todas\s+as|toda\s+a)\b/.test(normalizedFull);
    const isPlur = /^(?:todas\s+as|todos\s+os|quaisquer\s+)\b/.test(normalizedFull);
    const termLabel = normalizedFull.includes('escola')
      ? 'Todas as Escolas'
      : normalizedFull.includes('complexo')
      ? 'Todos os Complexos'
      : normalizedFull.includes('unidade')
      ? 'Todas as Unidades'
      : normalizedFull.includes('rede')
      ? 'Toda a Rede Escolar'
      : 'Todos os Destinatários';
    return {
      cleanName: originalName,
      originalName,
      gender: isFem ? 'f' : 'm',
      number: isPlur ? 'p' : 's',
      isQuantified: true,
      termLabel,
      article: '',
      prepA: 'a',
      prepAHeading: 'A',
      prepDe: 'de',
      prepEm: 'em',
      prepPor: 'por',
      grammarHint: 'Sem crase antes de "Todas/Todos/Toda/Todo" — usa-se "A".',
    };
  }

  const cleanName = stripLeadingDefiniteArticle(originalName);
  const norm = normalizeLookup(cleanName);

  let gender: GrammaticalGender = 'f';
  let number: GrammaticalNumber = 's';
  let termLabel = 'Unidade Escolar';
  let matched = false;

  for (const rule of INSTITUTIONAL_TERM_RULES) {
    if (rule.pattern.test(norm)) {
      gender = rule.gender;
      number = rule.number;
      termLabel = rule.termLabel;
      matched = true;
      break;
    }
  }

  // Heurística de fallback se for um nome personalizado fora da lista (ex.: "EP N.º 120", "CE N.º 45", "IMN ...")
  if (!matched) {
    if (/^(?:ce|c\.e\.|im|i\.m\.|ip|i\.p\.|imp|l\.m\.)\b/i.test(norm)) {
      gender = 'm';
      number = 's';
      termLabel = 'Complexo / Instituto';
    } else if (/^(?:ep|e\.p\.|es|e\.s\.|ue|u\.e\.|dme)\b/i.test(norm)) {
      gender = 'f';
      number = 's';
      termLabel = 'Escola / Unidade';
    } else {
      const firstWord = norm.split(/\s+/)[0] || '';
      if (firstWord.endsWith('os') || firstWord.endsWith('es') && !firstWord.endsWith('coes') && !firstWord.endsWith('ades')) {
        gender = 'm';
        number = 'p';
      } else if (firstWord.endsWith('as') || firstWord.endsWith('coes') || firstWord.endsWith('ades')) {
        gender = 'f';
        number = 'p';
      } else if (firstWord.endsWith('o') || firstWord.endsWith('eu') || firstWord.endsWith('al') || firstWord.endsWith('im')) {
        gender = 'm';
        number = 's';
      } else {
        gender = 'f';
        number = 's';
      }
      termLabel = gender === 'm' ? (number === 'p' ? 'Instituições (Masc.)' : 'Instituição (Masc.)') : (number === 'p' ? 'Instituições (Fem.)' : 'Escola / Instituição');
    }
  }

  const article = gender === 'm' ? (number === 's' ? 'o' : 'os') : number === 's' ? 'a' : 'as';
  const prepA = gender === 'm' ? (number === 's' ? 'ao' : 'aos') : number === 's' ? 'à' : 'às';
  const prepAHeading = prepA.toUpperCase() as 'AO' | 'À' | 'AOS' | 'ÀS';
  const prepDe = gender === 'm' ? (number === 's' ? 'do' : 'dos') : number === 's' ? 'da' : 'das';
  const prepEm = gender === 'm' ? (number === 's' ? 'no' : 'nos') : number === 's' ? 'na' : 'nas';
  const prepPor = gender === 'm' ? (number === 's' ? 'pelo' : 'pelos') : number === 's' ? 'pela' : 'pelas';

  const grammarHint =
    gender === 'm'
      ? number === 's'
        ? `Termo masculino singular (${termLabel}) — usa-se "Ao / Do / No".`
        : `Termo masculino plural (${termLabel}) — usa-se "Aos / Dos / Nos".`
      : number === 's'
      ? `Termo feminino singular (${termLabel}) — usa-se "À / Da / Na" (com crase).`
      : `Termo feminino plural (${termLabel}) — usa-se "Às / Das / Nas" (com crase).`;

  return {
    cleanName: cleanName || originalName,
    originalName,
    gender,
    number,
    isQuantified: false,
    termLabel,
    article,
    prepA,
    prepAHeading,
    prepDe,
    prepEm,
    prepPor,
    grammarHint,
  };
}

function capitalizeFirst(value: string): string {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Formata uma instituição com a preposição certa:
 * - formatEntityWithPreposition('Complexo Escolar N.º 166', 'a') => 'ao Complexo Escolar N.º 166'
 * - formatEntityWithPreposition('Escola Primária N.º 314', 'a') => 'à Escola Primária N.º 314'
 * - formatEntityWithPreposition('Todas as Escolas do Município', 'a') => 'a Todas as Escolas do Município'
 */
export function formatEntityWithPreposition(
  name: string,
  prep: PortuguesePreposition = 'a',
  options?: { capitalize?: boolean; lowercaseQuantified?: boolean }
): string {
  const profile = detectInstitutionalGrammar(name);
  if (!profile.cleanName) return '';
  const contraction =
    prep === 'a'
      ? profile.prepA
      : prep === 'de'
      ? profile.prepDe
      : prep === 'em'
      ? profile.prepEm
      : profile.prepPor;

  const formattedPrep = options?.capitalize ? capitalizeFirst(contraction) : contraction;
  const targetText =
    options?.lowercaseQuantified && profile.isQuantified
      ? profile.cleanName.charAt(0).toLowerCase() + profile.cleanName.slice(1)
      : profile.cleanName;

  return `${formattedPrep} ${targetText}`;
}

/**
 * Resolve o cabeçalho oficial, texto de corpo e etiqueta gramatical para 0, 1 ou várias escolas-alvo.
 */
export function resolveTargetSchoolsAddress(names?: string[]): TargetSchoolsAddressResolution {
  const list = Array.isArray(names)
    ? names.map((n) => String(n || '').trim()).filter(Boolean)
    : [];

  // Caso 0: Todas as escolas do município (sem crase antes de "Todas"!)
  if (list.length === 0) {
    const defaultTarget = 'Todas as Escolas do Município';
    const profile = detectInstitutionalGrammar(defaultTarget);
    return {
      headingPreposition: 'A',
      headingTarget: defaultTarget,
      inlineAddressee: 'a todas as escolas do município',
      displayPhrase: 'A Todas as Escolas do Município',
      articleBadge: 'A · Sem crase antes de "Todas"',
      grammarHint: profile.grammarHint,
      primaryProfile: profile,
    };
  }

  // Caso 1: Escola ou órgão único (ex.: "Ao Complexo Escolar...", "À Escola Primária...", "Ao Liceu...")
  if (list.length === 1) {
    const single = list[0];
    const profile = detectInstitutionalGrammar(single);
    const displayPhrase = formatEntityWithPreposition(single, 'a', { capitalize: true });
    const inlineAddressee = formatEntityWithPreposition(single, 'a', {
      capitalize: false,
      lowercaseQuantified: true,
    });
    return {
      headingPreposition: profile.prepAHeading,
      headingTarget: profile.cleanName,
      inlineAddressee,
      displayPhrase,
      articleBadge: profile.isQuantified
        ? `${profile.prepAHeading} · Sem crase`
        : `${profile.prepAHeading} · ${profile.termLabel}`,
      grammarHint: profile.grammarHint,
      primaryProfile: profile,
    };
  }

  // Caso 2+: Várias instituições seleccionadas
  const profiles = list.map((name) => detectInstitutionalGrammar(name));
  const allEscolas = profiles.every((p) => p.gender === 'f' && normalizeLookup(p.cleanName).startsWith('escola'));
  const allComplexos = profiles.every((p) => p.gender === 'm' && normalizeLookup(p.cleanName).startsWith('complexo'));
  const allMasculine = profiles.every((p) => p.gender === 'm' && !p.isQuantified);

  const headingPreposition = allEscolas
    ? 'ÀS DIRECÇÕES DAS ESCOLAS'
    : allComplexos
    ? 'ÀS DIRECÇÕES DOS COMPLEXOS ESCOLARES'
    : allMasculine
    ? 'AOS ESTABELECIMENTOS DE ENSINO'
    : 'ÀS DIRECÇÕES DAS UNIDADES ESCOLARES';

  const headingTarget =
    list.length === 2
      ? `${list[0]} e ${list[1]}`
      : `${list[0]}, ${list[1]} e mais ${list.length - 2}`;

  const inlineAddressee =
    list.length === 2
      ? `${formatEntityWithPreposition(list[0], 'a', { lowercaseQuantified: true })} e ${formatEntityWithPreposition(list[1], 'a', { lowercaseQuantified: true })}`
      : list.length === 3
      ? `${formatEntityWithPreposition(list[0], 'a', { lowercaseQuantified: true })}, ${formatEntityWithPreposition(list[1], 'a', { lowercaseQuantified: true })} e ${formatEntityWithPreposition(list[2], 'a', { lowercaseQuantified: true })}`
      : `${allComplexos ? 'aos Complexos Escolares abrangidos' : allEscolas ? 'às Escolas abrangidas' : 'às Unidades Escolares abrangidas'} (${list[0]}, ${list[1]} e mais ${list.length - 2})`;

  const displayPhrase =
    list.length === 2
      ? `${formatEntityWithPreposition(list[0], 'a', { capitalize: true })} e ${formatEntityWithPreposition(list[1], 'a', { lowercaseQuantified: true })}`
      : `${capitalizeFirst(allComplexos ? 'aos Complexos Escolares' : allEscolas ? 'às Escolas' : 'às Unidades Escolares')} (${list.length})`;

  const articleBadge = allComplexos
    ? `AOS · ${list.length} Complexos Escolares`
    : allEscolas
    ? `ÀS · ${list.length} Escolas`
    : `ÀS · ${list.length} Unidades Escolares`;

  const grammarHint = allComplexos
    ? 'Vários complexos escolares (masculino plural) — usa-se "Aos" ou "Às Direcções dos Complexos Escolares".'
    : allEscolas
    ? 'Várias escolas (feminino plural) — usa-se "Às" ou "Às Direcções das Escolas".'
    : 'Várias instituições de tipos diferentes — cada uma recebe o seu artigo correcto no texto (Ao / À).';

  return {
    headingPreposition,
    headingTarget,
    inlineAddressee,
    displayPhrase,
    articleBadge,
    grammarHint,
    primaryProfile: profiles[0],
  };
}

/**
 * Formata públicos-alvo com preposição correcta:
 * ['directores', 'professores'] => 'aos Directores e Professores'
 */
export function formatAudienceWithPreposition(
  audiences?: Array<'directores' | 'professores' | 'encarregados' | string>,
  prep: 'a' | 'para' = 'a'
): string {
  const map: Record<string, string> = {
    directores: 'Directores',
    professores: 'Professores',
    encarregados: 'Encarregados de Educação',
  };
  const list = (Array.isArray(audiences) && audiences.length > 0 ? audiences : ['directores', 'professores'])
    .map((key) => map[key] || key)
    .filter(Boolean);

  if (list.length === 0) return prep === 'a' ? 'aos Directores e Professores' : 'para os Directores e Professores';
  const joined =
    list.length === 1
      ? list[0]
      : list.length === 2
      ? `${list[0]} e ${list[1]}`
      : `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`;
  return prep === 'a' ? `aos ${joined}` : `para os ${joined}`;
}

/**
 * Preserva a capitalização da primeira letra do texto original ao aplicar uma substituição.
 */
function matchCase(original: string, replacement: string): string {
  if (!original) return replacement;
  if (original === original.toUpperCase() && /[A-ZÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ]/.test(original)) {
    return replacement.toUpperCase();
  }
  const first = original.charAt(0);
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

interface ArticleFixRule {
  id: string;
  regex: RegExp;
  replace: (match: string, ...groups: string[]) => string;
  reason: string;
}

const ARTICLE_FIX_RULES: ArticleFixRule[] = [
  // 1. Crase indevida antes de "todas as / todos os / toda a / todo o"
  {
    id: 'no-crase-todas',
    regex: /(^|[\s,.;:!?(\["'«—–-])([àÀ][sS]?)\s+(todas\s+as|todos\s+os|toda\s+a|todo\s+o)\b/gi,
    replace: (_m, lead, prep, rest) => `${lead}${matchCase(prep, 'a')} ${rest}`,
    reason: 'Não se usa crase antes de "todas/todos/toda/todo" (use "a todas as escolas").',
  },
  // 2. Artigo/preposição feminina antes de instituição masculina singular
  {
    id: 'masc-sg-a',
    regex: /(^|[\s,.;:!?(\["'«—–-])([àÀ][sS]?)\s+(complexo(?:\s+escolar)?|liceu|magist[ée]rio|instituto(?:\s+polit[ée]cnico|\s+m[ée]dio)?|col[ée]gio|centro(?:\s+escolar|\s+de\s+forma[çc][ãa]o)?|jardim\s+de\s+inf[âa]ncia|gabinete|n[úu]cleo|polo|internato|director\b|subdirector\b)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'ao')} ${noun}`,
    reason: 'Instituição masculina singular exige "ao" (ex.: "ao Complexo Escolar", "ao Liceu").',
  },
  {
    id: 'masc-sg-de',
    regex: /(^|[\s,.;:!?(\["'«—–-])(da|das)\s+(complexo(?:\s+escolar)?|liceu|magist[ée]rio|instituto(?:\s+polit[ée]cnico|\s+m[ée]dio)?|col[ée]gio|centro(?:\s+escolar|\s+de\s+forma[çc][ãa]o)?|jardim\s+de\s+inf[âa]ncia|gabinete|n[úu]cleo|polo|internato|director\b|subdirector\b)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'do')} ${noun}`,
    reason: 'Instituição masculina singular exige "do" (ex.: "do Complexo Escolar").',
  },
  {
    id: 'masc-sg-em',
    regex: /(^|[\s,.;:!?(\["'«—–-])(na|nas)\s+(complexo(?:\s+escolar)?|liceu|magist[ée]rio|instituto(?:\s+polit[ée]cnico|\s+m[ée]dio)?|col[ée]gio|centro(?:\s+escolar|\s+de\s+forma[çc][ãa]o)?|jardim\s+de\s+inf[âa]ncia|gabinete|n[úu]cleo|polo|internato)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'no')} ${noun}`,
    reason: 'Instituição masculina singular exige "no" (ex.: "no Complexo Escolar").',
  },
  // 3. Artigo/preposição masculina antes de instituição feminina singular
  {
    id: 'fem-sg-a',
    regex: /(^|[\s,.;:!?(\["'«—–-])(ao|aos)\s+(escola(?:\s+prim[áa]ri[ao]|\s+secund[áa]ri[ao]|\s+do\s+[iI12º°]+\s+ciclo)?|unidade\s+escolar|direc?[çc][ãa]o(?:\s+municipal|\s+escolar)?|secretaria|coordena[çc][ãa]o|reparti[çc][ãa]o|directora\b|subdirectora\b)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'à')} ${noun}`,
    reason: 'Instituição feminina singular exige "à" com crase (ex.: "à Escola Primária").',
  },
  {
    id: 'fem-sg-de',
    regex: /(^|[\s,.;:!?(\["'«—–-])(do|dos)\s+(escola(?:\s+prim[áa]ri[ao]|\s+secund[áa]ri[ao])?|unidade\s+escolar|direc?[çc][ãa]o(?:\s+municipal|\s+escolar)?|secretaria|coordena[çc][ãa]o|reparti[çc][ãa]o|directora\b)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'da')} ${noun}`,
    reason: 'Instituição feminina singular exige "da" (ex.: "da Escola Primária").',
  },
  {
    id: 'fem-sg-em',
    regex: /(^|[\s,.;:!?(\["'«—–-])(no|nos)\s+(escola(?:\s+prim[áa]ri[ao]|\s+secund[áa]ri[ao])?|unidade\s+escolar|direc?[çc][ãa]o(?:\s+municipal|\s+escolar)?|secretaria|coordena[çc][ãa]o|reparti[çc][ãa]o)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'na')} ${noun}`,
    reason: 'Instituição feminina singular exige "na" (ex.: "na Escola Primária").',
  },
  // 4. Concordância de género no plural
  {
    id: 'fem-pl-a',
    regex: /(^|[\s,.;:!?(\["'«—–-])(aos)\s+(escolas(?:\s+prim[áa]rias|\s+secund[áa]rias)?|unidades\s+escolares|direc?[çc][õo]es|secretarias|institui[çc][õo]es|directoras\b)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'às')} ${noun}`,
    reason: 'Instituições no feminino plural exigem "às" (ex.: "às Escolas Primárias").',
  },
  {
    id: 'masc-pl-a',
    regex: /(^|[\s,.;:!?(\["'«—–-])([àÀ]s)\s+(complexos(?:\s+escolares)?|liceus|magist[ée]rios|institutos|col[ée]gios|centros(?:\s+escolares)?|directores\b|professores\b|encarregados\b)/gi,
    replace: (_m, lead, prep, noun) => `${lead}${matchCase(prep, 'aos')} ${noun}`,
    reason: 'Instituições/cargos no masculino plural exigem "aos" (ex.: "aos Complexos Escolares").',
  },
  // 5. Falta de contracção após verbos institucionais comuns ("comunica a Escola..." -> "comunica à Escola...", "comunica a Complexo..." -> "comunica ao Complexo...")
  {
    id: 'verb-fem-crase',
    regex: /\b(comunica|informa|dirigid[oa]|destinad[oa]|encaminhad[oa]|remetid[oa]|enviad[oa]|notifica)\s+(a)\s+(escola(?:\s+prim[áa]ri[ao]|\s+secund[áa]ri[ao])?|unidade\s+escolar|direc?[çc][ãa]o(?:\s+municipal|\s+escolar)?|secretaria|coordena[çc][ãa]o)/gi,
    replace: (_m, verb, _a, noun) => `${verb} à ${noun}`,
    reason: 'Antes de instituição feminina singular após este verbo usa-se crase ("à Escola...").',
  },
  {
    id: 'verb-masc-ao',
    regex: /\b(comunica|informa|dirigid[oa]|destinad[oa]|encaminhad[oa]|remetid[oa]|enviad[oa]|notifica)\s+(a)\s+(complexo(?:\s+escolar)?|liceu|magist[ée]rio|instituto|col[ée]gio|centro(?:\s+escolar)?|director\b)/gi,
    replace: (_m, verb, _a, noun) => `${verb} ao ${noun}`,
    reason: 'Antes de instituição masculina singular usa-se "ao" ("ao Complexo Escolar...").',
  },
  // 6. Concordância de género em adjectivo muito comum ("escola primario" -> "escola primária")
  {
    id: 'escola-primario',
    regex: /\b(escola)\s+(prim[áa]rio)\b/gi,
    replace: (_m, escola, adj) => `${escola} ${matchCase(adj, 'primária')}`,
    reason: '"Escola" é feminino — o correcto é "Escola Primária".',
  },
  {
    id: 'escola-secundario',
    regex: /\b(escola)\s+(secund[áa]rio)\b/gi,
    replace: (_m, escola, adj) => `${escola} ${matchCase(adj, 'secundária')}`,
    reason: '"Escola" é feminino — o correcto é "Escola Secundária".',
  },
];

/**
 * Detecta erros frequentes de artigos e concordância institucional num texto de comunicado/anúncio.
 */
export function detectInstitutionalArticleIssues(text: string): InstitutionalArticleIssue[] {
  const source = String(text || '');
  if (!source.trim()) return [];
  const issues: InstitutionalArticleIssue[] = [];
  const seen = new Set<string>();

  for (const rule of ARTICLE_FIX_RULES) {
    rule.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.regex.exec(source)) !== null) {
      const rawFound = match[0];
      const rawSuggestion = rule.replace(match[0], ...match.slice(1));
      const found = rawFound.replace(/^[\s,.;:!?(\["'«—–-]+/, '');
      const suggestion = rawSuggestion.replace(/^[\s,.;:!?(\["'«—–-]+/, '');
      if (found.toLowerCase() === suggestion.toLowerCase()) continue;
      const key = `${rule.id}:${found.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        id: `${rule.id}-${issues.length}`,
        found,
        suggestion,
        reason: rule.reason,
      });
    }
  }
  return issues;
}

/**
 * Aplica todas as correcções de artigos e concordância institucional num texto.
 */
export function applyInstitutionalArticleFixes(text: string): string {
  let result = String(text || '');
  if (!result.trim()) return result;
  for (const rule of ARTICLE_FIX_RULES) {
    rule.regex.lastIndex = 0;
    result = result.replace(rule.regex, (...args) => {
      const fullMatch = args[0] as string;
      const groups = args.slice(1, -2) as string[];
      return rule.replace(fullMatch, ...groups);
    });
  }
  return result;
}

/**
 * Referência rápida de termos e artigos para inspiração / inserção com 1 clique no editor.
 */
export const INSTITUTIONAL_ARTICLE_QUICK_EXAMPLES: ReadonlyArray<{
  label: string;
  phrase: string;
  badge: string;
}> = [
  { label: 'Todas as Escolas', phrase: 'a todas as escolas do município', badge: 'A (sem crase)' },
  { label: 'Complexo Escolar', phrase: 'ao Complexo Escolar', badge: 'AO' },
  { label: 'Escola Primária', phrase: 'à Escola Primária', badge: 'À' },
  { label: 'Escola Secundária', phrase: 'à Escola Secundária', badge: 'À' },
  { label: 'Liceu', phrase: 'ao Liceu', badge: 'AO' },
  { label: 'Magistério', phrase: 'ao Magistério', badge: 'AO' },
  { label: 'Instituto Politécnico', phrase: 'ao Instituto Politécnico', badge: 'AO' },
  { label: 'Direcção Municipal', phrase: 'à Direcção Municipal de Educação', badge: 'À' },
];
