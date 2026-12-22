import { collection, deleteDoc, doc, getDocs, limit, query, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { isSupabaseConfigured } from '../supabase';
import { supabaseDeleteDoc, supabaseFetchCollectionPaginated, supabaseSetDoc } from './supabaseSync';
import { isExpressApiAvailable, checkExpressApiResponse } from './apiAvailability';
import type {
  RagDocumentClient,
  RagQueryResultClient,
  RagStatsClient,
  RagChunkClient,
  RagCategory,
} from '../types';

interface StoredRagDocument extends RagDocumentClient {
  content: string;
}

/**
 * Base normativa oficial de referência do MED Angola & SIGRE Quêssua.
 * Garante consulta instantânea mesmo sem backend Express, somada a todos os documentos
 * indexados pela equipa na coleção Cloud Firestore `rag_documents`.
 */
const OFFICIAL_MED_BASELINE_DOCS: StoredRagDocument[] = [
  {
    id: 'med-lei-bases-17-16',
    title: 'Lei de Bases do Sistema de Educação e Ensino (Lei n.º 17/16 e Alteração Lei n.º 32/20)',
    category: 'normativo_med',
    summary: 'Estrutura oficial dos subsistemas de ensino em Angola: Pré-Escolar, Primário (1ª–6ª), Iº Ciclo (7ª–9ª), IIº Ciclo (10ª–12ª) e Técnico-Profissional.',
    author: 'Assembleia Nacional / MED Angola',
    legalReference: 'Lei n.º 17/16 de 7 de Outubro e Lei n.º 32/20 de 12 de Agosto',
    chunkCount: 2,
    createdAt: '2026-01-10T08:00:00.000Z',
    isCustom: false,
    content:
      'O Sistema de Educação e Ensino em Angola compreende o Ensino Pré-Escolar (Iniciação), o Ensino Primário com duração de 6 classes (1ª à 6ª classe), o Iº Ciclo do Ensino Secundário (7ª à 9ª classe) e o IIº Ciclo do Ensino Secundário Geral e Técnico-Profissional (10ª à 12ª/13ª classe). A matrícula escolar é obrigatória e gratuita no Ensino Primário. As escolas públicas municipais reportam periodicamente os mapas estatísticos, efectivos docentes e pautas trimestrais à Direção Municipal da Educação.',
  },
  {
    id: 'med-regulamento-avaliacao-pautas',
    title: 'Regulamento da Avaliação das Aprendizagens (RAA) — Decreto Executivo n.º 424/25',
    category: 'pedagogico',
    summary: 'Escalas oficiais (Anexos I e II), fórmulas MAC/NPT/MT/MFD/MFED/MEC (Anexo III), transição, exames especiais, RDEC/RDEA, Art. 29.º e Art. 35.º.',
    author: 'Ministério da Educação (MED)',
    legalReference: 'Decreto Executivo n.º 424/25, de 18 de Junho de 2025 (RAA)',
    chunkCount: 3,
    createdAt: '2026-01-12T08:00:00.000Z',
    isCustom: false,
    content:
      'O Decreto Executivo n.º 424/25, de 18 de Junho de 2025 (RAA), regula a avaliação das aprendizagens na Educação Pré-Escolar, Ensino Primário e Ensino Secundário em Angola. Na Educação Pré-Escolar e 1.ª à 4.ª Classe a avaliação é qualitativa (Anexo I: Excelente, Bom, Suficiente, Insuficiente), sem retenção na Pré-Escolar; na 5.ª e 6.ª Classe é mista de 1 a 10 valores (positiva ≥ 5); no Ensino Secundário (7.ª à 13.ª Classe) é de 0 a 20 valores (positiva ≥ 10, Anexo II: Excelente, Bom, Suficiente, Insuficiente, Mau). Todas as classificações finais são arredondadas às unidades (0,5 arredonda para a unidade superior — Art. 16.º, n.º 2). A Média Trimestral calcula-se por MT = (MAC + NPT) / 2, sem Prova do Professor (NPP). Nas classes de Exame Nacional (6.ª, 9.ª e 12.ª) o III.º Trimestre usa MT3 = MAC e a Média Final com Exame é MFED = 0,6×MFD + 0,4×EN (6.ª/9.ª) ou 0,5×MFD + 0,5×EN (12.ª). Prevê ainda Exames Combinados (MEC = (N1+N2)/2), Época Especial (Recurso, Extraordinário e Melhoria de Nota), adaptações obrigatórias para alunos com Albinismo e NEE (Art. 29.º), destaque a vermelho e negrito exclusivo para classificações/menções negativas em pautas electrónicas (Art. 35.º, n.º 2) e emissão oficial de RDEC, RDEA e Relatório de Avaliação.',
  },
  {
    id: 'med-efectividade-carreira-docente',
    title: 'Normas de Efectividade Docente, Declarações de Serviço e Guias Administrativas',
    category: 'institucional',
    summary: 'Procedimentos mensais do Mapa de Efectividade, Declaração de Serviço, Guia de Férias, Guia de Colocação e Ficha de Avaliação de Desempenho.',
    author: 'Direção Municipal da Educação de Quêssua',
    legalReference: 'Estatuto da Carreira Docente & Despacho Municipal DME Quêssua',
    chunkCount: 2,
    createdAt: '2026-01-15T08:00:00.000Z',
    isCustom: false,
    content:
      'O controlo mensal de efectividade dos professores e funcionários administrativos é consolidado no Mapa de Efectividade até ao dia 25 de cada mês e submetido à Direção Municipal da Educação (DME). A emissão de Declarações de Efectividade, Declarações de Serviço, Guias de Férias e Guias de Colocação é competência exclusiva da Direção Municipal da Educação, vinculada obrigatoriamente ao código SIGE e escola oficial do funcionário. As escolas emitem a Ficha de Avaliação de Desempenho e o Livro de Ponto interno.',
  },
  {
    id: 'med-secretaria-matriculas-transferencias',
    title: 'Normas de Matrículas, Confirmação de Vagas e Transferências Escolares',
    category: 'secretaria_matriculas',
    summary: 'Documentação exigida (BI ou Cédula Pessoal), validação de duplicidade de BI e fluxo de transferência entre escolas do município.',
    author: 'Repartição de Ensino Geral — DME Quêssua',
    legalReference: 'Circular Anual de Matrículas MED',
    chunkCount: 2,
    createdAt: '2026-01-18T08:00:00.000Z',
    isCustom: false,
    content:
      'Para efetivar a matrícula ou transferência de um aluno na rede escolar de Quêssua, é obrigatório registar o nome completo, data de nascimento, Bilhete de Identidade (formato angolano 9 dígitos + 2 letras + 3 dígitos) ou Cédula Pessoal e a escola oficial de destino. Nenhuma matrícula pode duplicar um BI já ativo noutra turma no mesmo ano letivo. Pedidos de transferência requerem confirmação prévia de vaga na escola de destino através do Balcão de Serviços Rápidos SIGRE.',
  },
  {
    id: 'sigre-manual-operacional-quessua',
    title: 'Manual Operacional SIGRE — Rede Escolar do Município de Quêssua',
    category: 'sistema_ucore',
    summary: 'Perfis de acesso (Administrador DME, Diretor Geral, Subdiretores, Secretário Escolar e Professor), integridade de escolas e sincronização Cloud.',
    author: 'Equipa Técnica SIGRE Quêssua',
    legalReference: 'Guia Técnico SIGRE v2026',
    chunkCount: 2,
    createdAt: '2026-02-01T08:00:00.000Z',
    isCustom: false,
    content:
      'O SIGRE organiza a rede escolar de Quêssua em 50 escolas oficiais identificadas pelo código SIGE. Cada perfil possui acesso estritamente segregado: a Administração DME gere a rede global, homologações, backups e declarações; o Diretor Geral gere a sua escola, corpo docente, alunos e aprovação de inscrições; o Subdiretor Pedagógico acompanha classes e pautas; o Professor regista presenças e avaliações das suas turmas atribuídas. Todos os dados sincronizam em tempo real com Cloud Firestore.',
  },
];

function normalizeText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'para', 'como', 'qual', 'quais', 'sobre', 'pelo', 'pela', 'com', 'sem', 'uma', 'uns', 'umas',
    'dos', 'das', 'que', 'nao', 'sim', 'mais', 'menos', 'onde', 'quando', 'entre', 'cada', 'isso',
    'esta', 'este', 'esse', 'essa', 'sao', 'ser', 'ter', 'pode', 'deve', 'fazer', 'nos', 'nas',
  ]);
  const tokens = normalizeText(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return Array.from(new Set(tokens)).slice(0, 24);
}

function splitDocumentIntoChunks(docItem: StoredRagDocument): RagChunkClient[] {
  const rawParagraphs = String(docItem.content || docItem.summary || '')
    .split(/\n{2,}|(?<=\.)\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ])/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: RagChunkClient[] = [];
  let buffer = '';
  let sectionIdx = 1;

  const flushBuffer = () => {
    if (!buffer.trim()) return;
    chunks.push({
      id: `${docItem.id}_chunk_${sectionIdx}`,
      documentId: docItem.id,
      documentTitle: docItem.title,
      category: docItem.category,
      sectionTitle: sectionIdx === 1 ? 'Disposição Principal' : `Secção ${sectionIdx}`,
      content: buffer.trim(),
      legalReference: docItem.legalReference,
      keywords: extractKeywords(`${docItem.title} ${buffer}`),
      createdAt: docItem.createdAt,
    });
    sectionIdx += 1;
    buffer = '';
  };

  for (const para of rawParagraphs) {
    if ((buffer + ' ' + para).length > 520 && buffer.length > 140) {
      flushBuffer();
    }
    buffer = buffer ? `${buffer} ${para}` : para;
  }
  flushBuffer();

  if (chunks.length === 0) {
    chunks.push({
      id: `${docItem.id}_chunk_1`,
      documentId: docItem.id,
      documentTitle: docItem.title,
      category: docItem.category,
      sectionTitle: 'Resumo Normativo',
      content: docItem.summary || docItem.title,
      legalReference: docItem.legalReference,
      keywords: extractKeywords(`${docItem.title} ${docItem.summary}`),
      createdAt: docItem.createdAt,
    });
  }

  return chunks;
}

async function loadAllFirestoreAndBaselineDocs(): Promise<StoredRagDocument[]> {
  const map = new Map<string, StoredRagDocument>();
  OFFICIAL_MED_BASELINE_DOCS.forEach((d) => map.set(d.id, d));

  try {
    if (isSupabaseConfigured()) {
      const sbDocs = await supabaseFetchCollectionPaginated<Partial<StoredRagDocument>>('rag_documents', {
        maxItems: 50,
        orderField: 'createdAt',
        orderDirection: 'desc',
      });
      sbDocs.forEach((d) => {
        if (!d || !d.title || !d.id) return;
        const content = d.content || d.summary || d.title;
        map.set(d.id, {
          id: d.id,
          title: d.title,
          category: (d.category as RagCategory) || 'normativo_med',
          summary: d.summary || content.slice(0, 180),
          author: d.author || 'DME Quêssua',
          legalReference: d.legalReference,
          chunkCount: Number(d.chunkCount || 1),
          createdAt: d.createdAt || new Date().toISOString(),
          isCustom: d.isCustom !== false,
          content,
        });
      });
    } else {
      const snap = await getDocs(query(collection(db, 'rag_documents'), limit(50)));
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Partial<StoredRagDocument>;
        if (!d.title) return;
        const content = d.content || d.summary || d.title;
        map.set(docSnap.id, {
          id: d.id || docSnap.id,
          title: d.title,
          category: (d.category as RagCategory) || 'normativo_med',
          summary: d.summary || content.slice(0, 180),
          author: d.author || 'DME Quêssua',
          legalReference: d.legalReference,
          chunkCount: Number(d.chunkCount || 1),
          createdAt: d.createdAt || new Date().toISOString(),
          isCustom: d.isCustom !== false,
          content,
        });
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'rag_documents');
  }

  return Array.from(map.values()).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}

function rankChunksForQuery(
  docs: StoredRagDocument[],
  queryText: string,
  category?: string,
  maxChunks = 5
): RagChunkClient[] {
  const qNorm = normalizeText(queryText);
  const qTokens = extractKeywords(queryText);

  const candidateDocs =
    category && category !== 'all'
      ? docs.filter((d) => d.category === category)
      : docs;

  const scored: RagChunkClient[] = [];

  for (const d of candidateDocs) {
    const chunks = splitDocumentIntoChunks(d);
    const titleNorm = normalizeText(d.title);
    const refNorm = normalizeText(d.legalReference || '');

    for (const chunk of chunks) {
      const bodyNorm = normalizeText(chunk.content);
      let score = 0;

      if (qNorm.length >= 4 && bodyNorm.includes(qNorm)) score += 0.55;
      if (qNorm.length >= 4 && titleNorm.includes(qNorm)) score += 0.45;

      if (qTokens.length > 0) {
        let matched = 0;
        for (const tok of qTokens) {
          if (titleNorm.includes(tok)) {
            score += 0.28;
            matched += 1;
          } else if (refNorm.includes(tok)) {
            score += 0.22;
            matched += 1;
          } else if (bodyNorm.includes(tok)) {
            score += 0.16;
            matched += 1;
          }
        }
        score += (matched / qTokens.length) * 0.35;
      } else {
        score = 0.25;
      }

      if (score > 0.08) {
        scored.push({
          ...chunk,
          similarityScore: Math.min(0.99, Math.round(score * 100) / 100),
        });
      }
    }
  }

  scored.sort((a, b) => (b.similarityScore || 0) - (a.similarityScore || 0));
  return scored.slice(0, maxChunks);
}

export const ragService = {
  /**
   * Execute an intelligent RAG query (Express + Gemini when available, Cloud Firestore semantic index on Cloudflare Workers Static Assets)
   */
  async query(params: {
    query: string;
    category?: string;
    userRole?: string;
    userName?: string;
    maxChunks?: number;
  }): Promise<RagQueryResultClient> {
    const startedAt = Date.now();

    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/rag/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        if (checkExpressApiResponse(res)) {
          const data = await res.json();
          return {
            query: data.query,
            answer: data.answer,
            retrievedChunks: data.retrievedChunks || [],
            modelUsed: data.modelUsed,
            durationMs: data.durationMs,
            isAugmentedByGemini: data.isAugmentedByGemini,
            timestamp: data.timestamp,
          };
        }
      } catch {
        // Seamlessly fall back to Cloud Firestore normative search
      }
    }

    const docs = await loadAllFirestoreAndBaselineDocs();
    const retrievedChunks = rankChunksForQuery(
      docs,
      params.query,
      params.category,
      params.maxChunks || 5
    );

    let answer: string;
    if (retrievedChunks.length === 0) {
      answer =
        `Não foram encontradas disposições normativas correspondentes a "${params.query}" na base indexada. ` +
        `Tente pesquisar por termos como "efectividade", "pautas", "matrícula", "transferência", "Lei 17/16" ou indexe um novo documento oficial na aba Documentos.`;
    } else {
      const top = retrievedChunks.slice(0, 3);
      const citations = top
        .map(
          (c, idx) =>
            `${idx + 1}. **${c.documentTitle}**${c.legalReference ? ` (${c.legalReference})` : ''}:\n${c.content}`
        )
        .join('\n\n');
      answer = `Com base na Base Normativa Oficial indexada no SIGRE (Cloud Firestore), seguem as disposições aplicáveis à sua consulta:\n\n${citations}`;
    }

    return {
      query: params.query,
      answer,
      retrievedChunks,
      modelUsed: 'SIGRE Firestore Normative Index (Cloud)',
      durationMs: Math.max(12, Date.now() - startedAt),
      isAugmentedByGemini: false,
      timestamp: new Date().toISOString(),
    };
  },

  /**
   * Retrieve all indexed regulatory documents
   */
  async getDocuments(): Promise<RagDocumentClient[]> {
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/rag/documents');
        if (checkExpressApiResponse(res)) {
          const data = await res.json();
          if (Array.isArray(data.documents)) return data.documents;
        }
      } catch {
        // Fallback to Cloud Firestore
      }
    }

    const docs = await loadAllFirestoreAndBaselineDocs();
    return docs.map(({ content: _content, ...meta }) => meta);
  },

  /**
   * Get RAG knowledge base statistics
   */
  async getStats(): Promise<RagStatsClient> {
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/rag/stats');
        if (checkExpressApiResponse(res)) {
          const data = await res.json();
          if (data.stats) return data.stats;
        }
      } catch {
        // Fallback to Cloud Firestore
      }
    }

    const docs = await loadAllFirestoreAndBaselineDocs();
    const totalChunks = docs.reduce((sum, d) => sum + splitDocumentIntoChunks(d).length, 0);
    const categories = Array.from(new Set(docs.map((d) => d.category))) as RagCategory[];

    return {
      totalDocuments: docs.length,
      totalChunks,
      categories,
      geminiConfigured: false,
    };
  },

  /**
   * Ingest a new document into Cloud Firestore `rag_documents` (and Express when available)
   */
  async ingestDocument(params: {
    title: string;
    category: RagCategory;
    summary?: string;
    author: string;
    legalReference?: string;
    content: string;
  }): Promise<{ document: RagDocumentClient; chunksCreated: number }> {
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/rag/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        if (checkExpressApiResponse(res)) {
          const data = await res.json();
          if (data.document) {
            return {
              document: data.document,
              chunksCreated: data.chunksCreated || 1,
            };
          }
        }
      } catch {
        // Fallback to Cloud Firestore
      }
    }

    const nowIso = new Date().toISOString();
    const id = `rag_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const stored: StoredRagDocument = {
      id,
      title: params.title.trim(),
      category: params.category || 'normativo_med',
      summary: (params.summary || params.content.slice(0, 200)).trim(),
      author: params.author || 'DME Quêssua',
      legalReference: params.legalReference?.trim() || undefined,
      chunkCount: 1,
      createdAt: nowIso,
      isCustom: true,
      content: params.content.trim(),
    };
    const chunks = splitDocumentIntoChunks(stored);
    stored.chunkCount = chunks.length;

    if (isSupabaseConfigured()) {
      await supabaseSetDoc(
        'rag_documents',
        id,
        {
          ...stored,
          legalReference: stored.legalReference || '',
          updatedAt: new Date().toISOString(),
        },
        false
      );
    } else {
      await setDoc(doc(db, 'rag_documents', id), {
        ...stored,
        legalReference: stored.legalReference || '',
        updatedAt: Date.now(),
      });
    }

    const { content: _c, ...clientDoc } = stored;
    return {
      document: clientDoc,
      chunksCreated: chunks.length,
    };
  },

  /**
   * Delete custom document from Cloud (Supabase or Firestore)
   */
  async deleteDocument(id: string): Promise<boolean> {
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch(`/api/rag/documents/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        if (checkExpressApiResponse(res)) return true;
      } catch {
        // Continue to cloud delete
      }
    }

    try {
      if (isSupabaseConfigured()) {
        return await supabaseDeleteDoc('rag_documents', id);
      }
      await deleteDoc(doc(db, 'rag_documents', id));
      return true;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `rag_documents/${id}`);
      return false;
    }
  },

  /**
   * Raw chunk similarity search inspector
   */
  async searchChunks(queryText: string, category?: string): Promise<RagChunkClient[]> {
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/rag/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: queryText, category, maxChunks: 8 }),
        });
        if (checkExpressApiResponse(res)) {
          const data = await res.json();
          if (Array.isArray(data.chunks)) return data.chunks;
        }
      } catch {
        // Fallback to Cloud Firestore
      }
    }

    const docs = await loadAllFirestoreAndBaselineDocs();
    return rankChunksForQuery(docs, queryText, category, 8);
  },
};
