/**
 * Utilitário partilhado (browser + Node.js server.ts) para enriquecimento, inferência de página,
 * normalização de datas e filtragem de extractos de auditoria.
 * ZERO imports de DOM, React ou imagens.
 */
import type { AdminAuditItem } from '../types/audit';

export interface AuditFilterOptions {
  fromDate?: string; // YYYY-MM-DD
  toDate?: string; // YYYY-MM-DD
  pageFilter?: string; // 'todas' | '' | nome da página
}

export interface EnrichedAuditEntry extends AdminAuditItem {
  resolvedPage: string;
  parsedTimestampMs: number | null;
  displayTimestamp: string;
  summaryText: string;
  computedDurationSeconds?: number;
  durationLabel: string;
}

export interface AuditEnrichResult {
  entries: EnrichedAuditEntry[];
  distinctPages: string[];
  totalBeforeFilter: number;
}

const SECTION_TO_PAGE_MAP: Record<string, string> = {
  home: 'Início',
  'admin-dashboard': 'Painel Central',
  'admin-estatisticas': 'Estatísticas DMEQ',
  'admin-escolas': 'Escolas',
  escolas: 'Escolas',
  'admin-directores': 'Directores',
  'admin-professores': 'Docentes',
  professores: 'Docentes',
  'admin-alunos': 'Alunos',
  alunos: 'Alunos',
  'admin-aprovacoes': 'Homologações',
  'admin-inscricoes': 'Homologações',
  'admin-anuncios': 'Editais e Comunicados',
  'admin-aplicativos': 'Aplicativos',
  aplicativos: 'Aplicativos',
  'admin-perfil': 'Meu Perfil',
  'admin-auditoria': 'Auditoria',
  'admin-servicos-rapidos': 'Serviços Rápidos',
  'diretor-dashboard': 'Painel da Escola',
  'diretor-estatisticas': 'Estatísticas',
  'diretor-professores': 'Docentes',
  'diretor-alunos': 'Alunos',
  'diretor-salas': 'Salas',
  'diretor-classes': 'Classes e Turmas',
  'diretor-turmas': 'Classes e Turmas',
  'diretor-pautas': 'Mini-Pautas e Pautas',
  pautas: 'Mini-Pautas e Pautas',
  'mini-pautas': 'Mini-Pautas e Pautas',
  'diretor-presenca': 'Livro de Ponto',
  'diretor-aprovacoes': 'Inscrições e Aprovações',
  'diretor-perfil': 'Meu Perfil',
  'diretor-auditoria': 'Auditoria',
  'diretor-secretaria': 'Secretaria Escolar',
  'secretaria-escolar': 'Secretaria Escolar',
  'diretor-servicos-rapidos': 'Serviços Rápidos',
  'professor-estatisticas': 'Estatísticas',
  estatisticas: 'Estatísticas',
  'professor-turma': 'Minhas Turmas',
  'minha-turma': 'Minhas Turmas',
  'professor-presenca': 'Chamada',
  'professor-perfil': 'Meu Perfil',
  'perfil-professor': 'Meu Perfil',
  'professor-auditoria': 'Auditoria',
  auditoria: 'Auditoria',
  'aluno-perfil': 'Ficha do Aluno',
  'declaracao-efectividade': 'Serviços SIGRE',
  'declaracao-servico': 'Declaração de Serviço',
  'guia-ferias': 'Guia de Férias',
  'guia-colocacao': 'Guia de Colocação',
  'ficha-avaliacao': 'Ficha de Avaliação',
  'cadastro-docente': 'Pedido de Vaga',
  'servicos-rapidos': 'Serviços Rápidos',
  'materiais-programas': 'Acervo INIDE',
  'acervo-inide': 'Acervo INIDE',
  reunioes: 'Reuniões',
  mapas: 'Escolas e Rotas',
};

export function mapUiSectionToAuditPage(sectionKey?: string | null): string {
  const key = String(sectionKey ?? '').trim().toLowerCase();
  if (!key) return '';
  if (SECTION_TO_PAGE_MAP[key]) return SECTION_TO_PAGE_MAP[key];
  if (key.includes('secretaria')) return 'Secretaria Escolar';
  if (key.includes('audit')) return 'Auditoria';
  if (key.includes('pauta')) return 'Mini-Pautas e Pautas';
  if (key.includes('presenca') || key.includes('chamada') || key.includes('ponto')) {
    return 'Livro de Ponto';
  }
  if (key.includes('perfil') || key.includes('assinatura')) return 'Meu Perfil';
  if (key.includes('aluno') || key.includes('student')) return 'Alunos';
  if (key.includes('professor') || key.includes('teacher') || key.includes('docente')) {
    return 'Docentes';
  }
  if (key.includes('escola') || key.includes('school')) return 'Escolas';
  if (key.includes('director') || key.includes('diretor')) return 'Directores';
  if (key.includes('estatistic')) return 'Estatísticas';
  if (key.includes('anuncio') || key.includes('edital') || key.includes('comunicado')) {
    return 'Editais e Comunicados';
  }
  if (key.includes('servico') || key.includes('declarac')) return 'Serviços SIGRE';
  if (key.includes('aprov') || key.includes('homolog') || key.includes('inscri')) {
    return 'Homologações';
  }
  if (key.includes('turma') || key.includes('class')) return 'Classes e Turmas';
  if (key.includes('sala') || key.includes('room')) return 'Salas';
  return '';
}

export function inferAuditPage(entry: Partial<AdminAuditItem>): string {
  const explicit = String(entry.page ?? '').trim();
  if (explicit) {
    const mapped = mapUiSectionToAuditPage(explicit);
    return mapped || explicit;
  }

  const hay = `${entry.action ?? ''} ${entry.target ?? ''} ${entry.detail ?? ''}`.toLowerCase();

  if (/(auth_login|auth_logout|auth_register|sess[aã]o|login|logout|autentica)/.test(hay)) {
    return 'Sessão';
  }
  if (/(secretaria|certificado|declara[cç][aã]o de matr|boletim individual|guia.*transfer|hist[oó]rico escolar|convocat[oó]ria|protocolo|arquivo da escola|sec-2026|prot-2026)/.test(hay)) {
    return 'Secretaria Escolar';
  }
  if (/(assinatura|perfil|password|palavra-passe|avatar)/.test(hay)) {
    return 'Meu Perfil';
  }
  if (/(audit|extracto|extrato)/.test(hay)) {
    return 'Auditoria';
  }
  if (/(mini.?pauta|pauta|nota|grade|trimestr)/.test(hay)) {
    return 'Mini-Pautas e Pautas';
  }
  if (/(presen[cç]a|livro de ponto|chamada|falta|attendance)/.test(hay)) {
    return 'Livro de Ponto';
  }
  if (/(student|aluno|matr[ií]cula|transfer)/.test(hay)) {
    return 'Alunos';
  }
  if (/(teacher|professor|docente|vaga docente)/.test(hay)) {
    return 'Docentes';
  }
  if (/(school|escola)/.test(hay)) {
    return 'Escolas';
  }
  if (/(director|diretor)/.test(hay)) {
    return 'Directores';
  }
  if (/(an[uú]ncio|edital|comunicado|announcement)/.test(hay)) {
    return 'Editais e Comunicados';
  }
  if (/(aprov|homolog|rejei|candidat|pending)/.test(hay)) {
    return 'Homologações';
  }
  if (/(efectividade|servi[cç]o|f[eé]rias|coloca[cç][aã]o|avalia[cç][aã]o|quick)/.test(hay)) {
    return 'Serviços SIGRE';
  }
  if (/(security|idor|rate_limit|constraint|rollback|integridade)/.test(hay)) {
    return 'Segurança';
  }
  return 'Sistema';
}

export function parseAuditTimestampMs(raw?: string | null, fallbackIso?: string | null): number | null {
  const candidates = [fallbackIso, raw].filter((v): v is string => Boolean(v && String(v).trim()));
  for (const val of candidates) {
    const trimmed = String(val).trim();
    const direct = Date.parse(trimmed);
    if (Number.isFinite(direct)) return direct;

    // Formato PT: DD/MM/YYYY[, HH:mm[:ss]] ou DD-MM-YYYY HH:mm
    const ptMatch = trimmed.match(
      /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (ptMatch) {
      const day = Number(ptMatch[1]);
      const month = Number(ptMatch[2]) - 1;
      const year = Number(ptMatch[3]);
      const hour = Number(ptMatch[4] ?? 0);
      const minute = Number(ptMatch[5] ?? 0);
      const second = Number(ptMatch[6] ?? 0);
      const d = new Date(year, month, day, hour, minute, second);
      if (Number.isFinite(d.getTime())) return d.getTime();
    }
  }
  return null;
}

export function formatAuditDateTimePt(ms: number | null, fallback?: string): string {
  if (ms === null || !Number.isFinite(ms)) {
    return String(fallback ?? '').trim() || '-';
  }
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatAuditDuration(durationSeconds?: number | null): string {
  if (durationSeconds === undefined || durationSeconds === null || !Number.isFinite(durationSeconds)) {
    return '-';
  }
  const secs = Math.max(0, Math.round(durationSeconds));
  if (secs <= 0) return '-';
  if (secs < 60) {
    return secs === 1 ? '1 segundo' : `${secs} segundos`;
  }
  const mins = Math.round(secs / 60);
  if (mins < 60) {
    return mins === 1 ? '1 minuto' : `${mins} minutos`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (remMins === 0) return hours === 1 ? '1 hora' : `${hours} horas`;
  return `${hours}h ${remMins}m`;
}

function normalizeSummaryText(entry: AdminAuditItem): string {
  const detail = String(entry.detail ?? '').trim();
  const action = String(entry.action ?? '').trim();
  const target = String(entry.target ?? '').trim();

  if (detail && detail.length > 3) {
    return detail.replace(/\s+/g, ' ');
  }
  const parts = [action, target].filter(Boolean);
  return parts.join(' — ') || 'Acção registada no sistema';
}

function parseDateBoundMs(dateStr: string | undefined, endOfDay: boolean): number | null {
  const raw = String(dateStr ?? '').trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = endOfDay
    ? new Date(year, month, day, 23, 59, 59, 999)
    : new Date(year, month, day, 0, 0, 0, 0);
  return Number.isFinite(d.getTime()) ? d.getTime() : null;
}

const MAX_AUTO_DURATION_MS = 30 * 60 * 1000; // 30 minutos

/**
 * Enriquece entradas de auditoria com página inferida, data normalizada, duração
 * calculada entre eventos do mesmo utilizador (até 30 min) e aplica filtros de data/página.
 */
export function enrichAndFilterAuditEntries(
  entries: AdminAuditItem[],
  options: AuditFilterOptions = {}
): AuditEnrichResult {
  const safeList = Array.isArray(entries) ? entries : [];

  const withMeta: EnrichedAuditEntry[] = safeList.map((entry) => {
    const parsedMs = parseAuditTimestampMs(entry.timestamp, entry.isoTimestamp);
    const resolvedPage = inferAuditPage(entry);
    const explicitDuration =
      typeof entry.durationSeconds === 'number' && Number.isFinite(entry.durationSeconds)
        ? Math.max(0, Math.round(entry.durationSeconds))
        : undefined;

    return {
      ...entry,
      resolvedPage,
      parsedTimestampMs: parsedMs,
      displayTimestamp: formatAuditDateTimePt(parsedMs, entry.timestamp),
      summaryText: normalizeSummaryText(entry),
      computedDurationSeconds: explicitDuration,
      durationLabel: formatAuditDuration(explicitDuration),
    };
  });

  // Ordenar mais recente primeiro
  withMeta.sort((a, b) => {
    const ta = a.parsedTimestampMs ?? 0;
    const tb = b.parsedTimestampMs ?? 0;
    return tb - ta;
  });

  // Calcular duração automática entre eventos consecutivos do mesmo actor (máx. 30 min)
  const latestByActor = new Map<string, number>();
  for (let i = withMeta.length - 1; i >= 0; i--) {
    const item = withMeta[i];
    const actorKey = String(item.actorId || item.actor || '').trim().toLowerCase();
    const ts = item.parsedTimestampMs;
    if (actorKey && ts !== null) {
      const prevTs = latestByActor.get(actorKey);
      if (item.computedDurationSeconds === undefined && prevTs !== undefined) {
        const diffMs = ts - prevTs;
        if (diffMs > 0 && diffMs <= MAX_AUTO_DURATION_MS) {
          const secs = Math.max(1, Math.round(diffMs / 1000));
          item.computedDurationSeconds = secs;
          item.durationLabel = formatAuditDuration(secs);
        }
      }
      latestByActor.set(actorKey, ts);
    }
  }

  const pageSet = new Set<string>();
  for (const item of withMeta) {
    if (item.resolvedPage) pageSet.add(item.resolvedPage);
  }
  const distinctPages = Array.from(pageSet).sort((a, b) => a.localeCompare(b, 'pt-AO'));

  const fromMs = parseDateBoundMs(options.fromDate, false);
  const toMs = parseDateBoundMs(options.toDate, true);
  const rawPage = String(options.pageFilter ?? '').trim().toLowerCase();
  const applyPageFilter = Boolean(rawPage && rawPage !== 'todas' && rawPage !== 'all');

  const filtered = withMeta.filter((item) => {
    if (fromMs !== null && item.parsedTimestampMs !== null && item.parsedTimestampMs < fromMs) {
      return false;
    }
    if (toMs !== null && item.parsedTimestampMs !== null && item.parsedTimestampMs > toMs) {
      return false;
    }
    if (applyPageFilter && item.resolvedPage.toLowerCase() !== rawPage) {
      return false;
    }
    return true;
  });

  return {
    entries: filtered,
    distinctPages,
    totalBeforeFilter: withMeta.length,
  };
}
