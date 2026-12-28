import type {
  DirectorRegistrationData,
  DirectorCargo,
  DirectorRegime,
  DirectorDedicacao,
  DirectorAttachedDoc,
  DirectorAuditLog,
  PreviousDirectorRecord,
  TeacherFaixaEtaria,
  TeacherNaturezaEscola,
  TeacherClassificacaoPedagogica,
  TeacherNivelAcademico,
  AdminSchool
} from '../types';
import {
  calculateAge,
  calculateFaixaEtaria,
  computeClassificacaoPedagogica,
  NIVEL_ACADEMICO_OPTIONS
} from './teacherStorage';
import { initialAdminSchools } from '../data/adminData';
import { saveDirectorToFirestore } from './firestoreSync';
import { isExpressApiAvailable } from './apiAvailability';

export const STORAGE_KEY_DIRECTORS = 'ucore_registered_directors_v2';

export const DIRECTOR_CARGO_OPTIONS: DirectorCargo[] = [
  'Director(a) Geral',
  'Subdirector(a) Pedagógico(a)',
  'Subdirector(a) Administrativo(a)',
  'Director(a)',
  'Director(a) Adjunto(a)',
  'Secretário(a) Geral / Administrativo',
  'Coordenador(a) Pedagógico(a)',
  'Outro',
];

export const DIRECTOR_REGIME_OPTIONS: DirectorRegime[] = [
  'Efectivo',
  'Contratado',
  'Em comissão de serviço',
  'Outro',
];

export const DIRECTOR_DEDICACAO_OPTIONS: DirectorDedicacao[] = [
  'Tempo Inteiro',
  'Acumula com leccionação',
];

export const ESCOLA_NIVEIS_OPTIONS: string[] = [
  'Pré-escolar',
  'Classe de Iniciação',
  'Ensino Primário (1.ª a 6.ª)',
  'PRAEER (Aceleração Escolar)',
  'Ensino Primário e Secundário de Adultos (EJA)',
  'Iº Ciclo do Ensino Secundário Geral',
  'IIº Ciclo do Ensino Secundário Geral',
  'Ensino Técnico-Profissional',
  'Formação de Professores (Magistério / IMNE)',
  'Educação Especial',
  'Outro',
];

export const DESAFIOS_GESTAO_OPTIONS: string[] = [
  'Falta de professores / carência no corpo docente',
  'Infra-estruturas e número insuficiente de salas',
  'Necessidade de formação pedagógica contínua dos docentes',
  'Recursos pedagógicos, manuais escolares e laboratórios',
  'Alunos sem certidão de nascimento / BI (registo civil)',
  'Saneamento, água potável e fornecimento de energia',
  'Abandono escolar sazonal e assiduidade discente',
  'Apoio à inclusão de alunos com necessidades especiais',
];

export {
  calculateAge,
  calculateFaixaEtaria,
  computeClassificacaoPedagogica,
  NIVEL_ACADEMICO_OPTIONS
};

export function normalizeDirectorRegistrationRecord(raw: any): DirectorRegistrationData {
  const base = raw?.registrationData && typeof raw.registrationData === 'object'
    ? { ...raw, ...raw.registrationData }
    : { ...(raw || {}) };
  const nomeCompleto = String(base.nomeCompleto || base.name || 'Director Escolar').trim();
  const dataNascimento = String(base.dataNascimento || '1975-01-01').trim();
  const temFormacaoPedagogica =
    typeof base.temFormacaoPedagogica === 'boolean' ? base.temFormacaoPedagogica : true;
  const temMagisterioCompleto =
    typeof base.temMagisterioCompleto === 'boolean' ? base.temMagisterioCompleto : true;
  const temImneCompleto =
    typeof base.temImneCompleto === 'boolean' ? base.temImneCompleto : false;
  const temOutraFormacaoPedagogica =
    typeof base.temOutraFormacaoPedagogica === 'boolean' ? base.temOutraFormacaoPedagogica : false;

  return {
    ...base,
    id: String(base.id || `dir-${nomeCompleto.toLowerCase().replace(/\s+/g, '-')}`),
    nomeCompleto,
    biNif: String(base.biNif || base.bi || base.biNumber || '004819234ME042'),
    sexo: base.sexo === 'Feminino' ? 'Feminino' : base.sexo === 'Outro' ? 'Outro' : 'Masculino',
    dataNascimento,
    idade: typeof base.idade === 'number' ? base.idade : calculateAge(dataNascimento),
    faixaEtaria: base.faixaEtaria || calculateFaixaEtaria(dataNascimento),
    telefone: String(base.telefone || base.phone || ''),
    emailPessoal: String(base.emailPessoal || base.email || ''),
    emailInstitucional: String(base.emailInstitucional || base.email || ''),
    morada: String(base.morada || 'Bairro Central de Quêssua'),
    provinciaResidencia: String(base.provinciaResidencia || 'Malanje'),
    municipioResidencia: String(base.municipioResidencia || 'Quêssua'),
    escolaId: String(base.escolaId || base.schoolId || 'esc-quessua-01'),
    nomeEscola: String(base.nomeEscola || base.schoolName || 'Escola Municipal de Quêssua'),
    codigoEscola: String(base.codigoEscola || 'SIGE-2026'),
    naturezaEscola: (base.naturezaEscola || 'Pública') as TeacherNaturezaEscola,
    provinciaEscola: String(base.provinciaEscola || 'Malanje'),
    municipioEscola: String(base.municipioEscola || 'Quêssua'),
    niveisEscolaOferece: Array.isArray(base.niveisEscolaOferece)
      ? base.niveisEscolaOferece
      : ['Classe de Iniciação', 'Ensino Primário (1.ª a 6.ª)'],
    cargo: (base.cargo || 'Director(a)') as DirectorCargo,
    dataNomeacao: String(base.dataNomeacao || `${base.appointmentYear || 2025}-02-01`),
    regime: (base.regime || 'Efectivo') as DirectorRegime,
    dedicacao: (base.dedicacao || 'Acumula com leccionação') as DirectorDedicacao,
    anosExperienciaDirector:
      typeof base.anosExperienciaDirector === 'number' ? base.anosExperienciaDirector : 4,
    anosServicoEducacao:
      typeof base.anosServicoEducacao === 'number' ? base.anosServicoEducacao : 10,
    situacaoMandato: base.situacaoMandato || 'Atual / Em Exercício',
    temFormacaoPedagogica,
    temMagisterioCompleto,
    temImneCompleto,
    temOutraFormacaoPedagogica,
    classificacaoPedagogica:
      base.classificacaoPedagogica ||
      computeClassificacaoPedagogica(
        temFormacaoPedagogica,
        temMagisterioCompleto,
        temImneCompleto,
        temOutraFormacaoPedagogica
      ),
    nivelAcademico: (base.nivelAcademico || 'Licenciado') as TeacherNivelAcademico,
    temFormacaoAdministracaoGestao:
      typeof base.temFormacaoAdministracaoGestao === 'boolean'
        ? base.temFormacaoAdministracaoGestao
        : true,
    temFormacaoLiderancaSupervisao:
      typeof base.temFormacaoLiderancaSupervisao === 'boolean'
        ? base.temFormacaoLiderancaSupervisao
        : true,
    foiDirectorOutrasEscolas: Boolean(base.foiDirectorOutrasEscolas),
    possuiValidacaoHabilitacoesCargo:
      typeof base.possuiValidacaoHabilitacoesCargo === 'boolean'
        ? base.possuiValidacaoHabilitacoesCargo
        : true,
    documentosAnexos: Array.isArray(base.documentosAnexos) ? base.documentosAnexos : [],
    professoresSobDirecao:
      typeof base.professoresSobDirecao === 'number'
        ? base.professoresSobDirecao
        : typeof base.teachersCount === 'number'
          ? base.teachersCount
          : 15,
    alunosSobDirecao:
      typeof base.alunosSobDirecao === 'number'
        ? base.alunosSobDirecao
        : typeof base.studentsCount === 'number'
          ? base.studentsCount
          : 350,
    desafiosGestao: Array.isArray(base.desafiosGestao) ? base.desafiosGestao : [],
    disponibilidadeFormacaoContinua: base.disponibilidadeFormacaoContinua || 'Total',
    directoresAnteriores: Array.isArray(base.directoresAnteriores)
      ? base.directoresAnteriores
      : [],
    historicoAlteracoes: Array.isArray(base.historicoAlteracoes) ? base.historicoAlteracoes : [],
    criadoEm: String(base.criadoEm || '2025-02-01T08:00:00Z'),
    atualizadoEm: String(base.atualizadoEm || base.updatedAt || new Date().toISOString()),
  };
}

let _cachedDirectorsRaw: string | null | undefined = undefined;
let _cachedDirectorsResult: DirectorRegistrationData[] | null = null;

export function invalidateDirectorsCache(): void {
  _cachedDirectorsRaw = undefined;
  _cachedDirectorsResult = null;
}

/**
 * Loads stored director registration dossiers from localStorage
 */
export function getStoredDirectors(): DirectorRegistrationData[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY_DIRECTORS) : null;
    if (raw) {
      if (_cachedDirectorsRaw === raw && _cachedDirectorsResult !== null) {
        return _cachedDirectorsResult;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const normalized = parsed
          .filter((d: any) => d && (d.nomeCompleto || d.name || d.registrationData?.nomeCompleto))
          .map((d: any) => normalizeDirectorRegistrationRecord(d));
        _cachedDirectorsRaw = raw;
        _cachedDirectorsResult = normalized;
        return normalized;
      }
    }
    // Auto-seed all 31 municipal schools with compliant Director dossiers
    const seeded = initialAdminSchools.map((school, index) =>
      buildInitialDirectorDossier(school, index)
    );
    const serialized = JSON.stringify(seeded);
    try {
      localStorage.setItem(STORAGE_KEY_DIRECTORS, serialized);
    } catch {
      // ignore storage quota errors in sandbox
    }
    _cachedDirectorsRaw = serialized;
    _cachedDirectorsResult = seeded;
    return seeded;
  } catch (err) {
    console.warn('Erro ao carregar directores armazenados:', err);
    return initialAdminSchools.map((school, index) =>
      buildInitialDirectorDossier(school, index)
    );
  }
}

/**
 * Saves or updates a director registration dossier with audit logging
 */
export function saveDirector(
  director: DirectorRegistrationData,
  author: string = 'Administrador Municipal'
): void {
  try {
    const current = [...getStoredDirectors()];
    const existingIndex = current.findIndex((d) => d.id === director.id);
    const existingItem = existingIndex >= 0 ? current[existingIndex] : undefined;
    const prevDirTs = Math.max(
      Number((existingItem as any)?._updatedAt || 0),
      Date.parse(String((existingItem as any)?.updatedAt || (existingItem as any)?.atualizadoEm || '')) || 0,
      Number((director as any)?._updatedAt || 0),
      Date.parse(String((director as any)?.updatedAt || (director as any)?.atualizadoEm || '')) || 0
    );
    const nowTs = prevDirTs > 1_000_000_000_000 ? Math.max(prevDirTs + 1000, Date.now()) : Date.now();
    const now = new Date(nowTs).toISOString();

    const auditEntry: DirectorAuditLog = {
      id: `audit-${nowTs}`,
      data: now,
      autor: author,
      acao: existingIndex >= 0 ? 'Atualização' : 'Criação',
      detalhes: existingIndex >= 0 
        ? `Atualização cadastral do(a) Director(a) ${director.nomeCompleto} na escola ${director.nomeEscola}`
        : `Homologação e registo inicial do(a) Director(a) ${director.nomeCompleto} (${director.cargo})`,
    };

    const updatedDirector: DirectorRegistrationData & { _updatedAt?: number; updatedAt?: string } = {
      ...director,
      idade: calculateAge(director.dataNascimento),
      faixaEtaria: calculateFaixaEtaria(director.dataNascimento),
      classificacaoPedagogica: computeClassificacaoPedagogica(
        director.temFormacaoPedagogica,
        director.temMagisterioCompleto,
        director.temImneCompleto,
        director.temOutraFormacaoPedagogica
      ),
      atualizadoEm: now,
      updatedAt: now,
      _updatedAt: nowTs,
      historicoAlteracoes: [auditEntry, ...(director.historicoAlteracoes || [])],
    };

    if (existingIndex >= 0) {
      current[existingIndex] = updatedDirector;
    } else {
      current.unshift(updatedDirector);
    }

    localStorage.setItem(STORAGE_KEY_DIRECTORS, JSON.stringify(current));
    invalidateDirectorsCache();

    // Also sync ucore_admin_directors so AdminDirectorsPage immediately sees the updated dossier
    let persistedAdminEntry: any = null;
    try {
      const rawAdminDirs = localStorage.getItem('ucore_admin_directors');
      const adminDirsList = rawAdminDirs ? JSON.parse(rawAdminDirs) : [];
      const safeAdminDirs = Array.isArray(adminDirsList) ? [...adminDirsList] : [];
      const adminEntry = {
        id: updatedDirector.id,
        name: updatedDirector.nomeCompleto,
        phone: updatedDirector.telefone || '',
        email: updatedDirector.emailInstitucional || updatedDirector.emailPessoal || '',
        schoolName: updatedDirector.nomeEscola || 'Escola Municipal de Quêssua',
        schoolId: updatedDirector.escolaId,
        location: `${updatedDirector.municipioEscola || 'Quêssua'} (${updatedDirector.provinciaEscola || 'Malanje'})`,
        yearsInRole: updatedDirector.anosExperienciaDirector || 1,
        presenceRate: 100,
        schoolPerformance: 92,
        status: (updatedDirector.situacaoMandato === 'Anterior / Histórico' ? 'Anterior' : 'Ativo') as 'Ativo' | 'Anterior',
        registrationData: updatedDirector,
        updatedAt: now,
        _updatedAt: nowTs,
      };
      const existingAdminIdx = safeAdminDirs.findIndex(
        (d: any) =>
          d.id === updatedDirector.id ||
          String(d.name || '').trim().toLowerCase() === updatedDirector.nomeCompleto.trim().toLowerCase()
      );
      if (existingAdminIdx >= 0) {
        persistedAdminEntry = { ...safeAdminDirs[existingAdminIdx], ...adminEntry };
        safeAdminDirs[existingAdminIdx] = persistedAdminEntry;
      } else {
        persistedAdminEntry = adminEntry;
        safeAdminDirs.unshift(adminEntry);
      }
      localStorage.setItem('ucore_admin_directors', JSON.stringify(safeAdminDirs));
    } catch {}

    // Sync matching director user account (active & registered) so reloads keep edited director info
    try {
      const dirEmail = String(updatedDirector.emailInstitucional || updatedDirector.emailPessoal || '').trim().toLowerCase();
      const dirBi = String(updatedDirector.biNif || '').replace(/\s+/g, '').toUpperCase();
      const matchesDirUser = (u: any) => {
        if (!u || typeof u !== 'object') return false;
        if (updatedDirector.id && (u.id === updatedDirector.id || u.userId === updatedDirector.id)) return true;
        if (dirEmail && String(u.email || '').trim().toLowerCase() === dirEmail) return true;
        if (dirBi && String(u.biNumber || u.biNif || '').replace(/\s+/g, '').toUpperCase() === dirBi) return true;
        return false;
      };
      const nameParts = String(updatedDirector.nomeCompleto || '').trim().split(/\s+/);
      const userPatch = {
        ...(nameParts[0] ? { firstName: nameParts[0], lastName: nameParts.slice(1).join(' ') } : {}),
        ...(updatedDirector.telefone ? { phone: updatedDirector.telefone } : {}),
        ...(dirEmail ? { email: dirEmail } : {}),
        ...(updatedDirector.nomeEscola ? { schoolName: updatedDirector.nomeEscola } : {}),
        ...(updatedDirector.escolaId ? { schoolId: updatedDirector.escolaId } : {}),
        ...(dirBi ? { biNumber: dirBi } : {}),
        updatedAt: now,
        _updatedAt: nowTs,
      };
      const rawActive = localStorage.getItem('ucore_active_user');
      if (rawActive) {
        const activeUser = JSON.parse(rawActive);
        if (matchesDirUser(activeUser)) {
          localStorage.setItem('ucore_active_user', JSON.stringify({ ...activeUser, ...userPatch }));
          window.dispatchEvent(new CustomEvent('ucore-auth-changed'));
        }
      }
      const rawUsers = localStorage.getItem('ucore_registered_users');
      if (rawUsers) {
        const usersList = JSON.parse(rawUsers);
        if (Array.isArray(usersList)) {
          let usersChanged = false;
          const nextUsers = usersList.map((u: any) => {
            if (!matchesDirUser(u)) return u;
            usersChanged = true;
            return { ...u, ...userPatch };
          });
          if (usersChanged) {
            localStorage.setItem('ucore_registered_users', JSON.stringify(nextUsers));
          }
        }
      }
    } catch {}

    // Persist immediately to cloud or Express database
    saveDirectorToFirestore({ ...(updatedDirector as any), updatedAt: now, _updatedAt: nowTs }).catch((err) =>
      console.error('[directorStorage] Erro ao gravar director:', err)
    );
    if (typeof window !== 'undefined' && isExpressApiAvailable() && persistedAdminEntry) {
      fetch('/api/network/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sigre-Client-Request': 'sigre-quessua-2026',
        },
        body: JSON.stringify({
          directors: [persistedAdminEntry],
          preferIncoming: true,
          syncImmediate: true,
        }),
        keepalive: true,
      }).catch(() => {});
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    }
  } catch (err) {
    console.error('Erro ao gravar director:', err);
  }
}

export async function saveDirectorAsync(
  director: DirectorRegistrationData,
  author: string = 'Administrador Municipal'
): Promise<{ ok: boolean; id?: string; director?: DirectorRegistrationData; error?: string }> {
  const existingStored = getStoredDirectors();
  const existingIndex = existingStored.findIndex((d) => d.id === director.id);
  const existingItem = existingIndex >= 0 ? existingStored[existingIndex] : undefined;
  let adminExistingTs = 0;
  try {
    const rawAdminDirs = localStorage.getItem('ucore_admin_directors');
    const adminList = rawAdminDirs ? JSON.parse(rawAdminDirs) : [];
    if (Array.isArray(adminList)) {
      const match = adminList.find((d: any) => d?.id === director.id);
      if (match) {
        adminExistingTs = Math.max(
          Number(match._updatedAt || 0),
          Date.parse(String(match.updatedAt || '')) || 0
        );
      }
    }
  } catch {}
  const prevDirTs = Math.max(
    adminExistingTs,
    Number((existingItem as any)?._updatedAt || 0),
    Date.parse(String((existingItem as any)?.updatedAt || (existingItem as any)?.atualizadoEm || '')) || 0,
    Number((director as any)?._updatedAt || 0),
    Date.parse(String((director as any)?.updatedAt || (director as any)?.atualizadoEm || '')) || 0
  );
  const nowTs = prevDirTs > 1_000_000_000_000 ? Math.max(prevDirTs + 1000, Date.now()) : Date.now();
  const now = new Date(nowTs).toISOString();
  const resolvedStatus: 'Ativo' | 'Anterior' =
    director.situacaoMandato === 'Anterior / Histórico' ? 'Anterior' : 'Ativo';
  const auditEntry: DirectorAuditLog = {
    id: `audit-${nowTs}`,
    data: now,
    autor: author,
    acao: existingIndex >= 0 ? 'Atualização' : 'Criação',
    detalhes:
      existingIndex >= 0
        ? `Atualização cadastral do(a) Director(a) ${director.nomeCompleto} na escola ${director.nomeEscola}`
        : `Homologação e registo inicial do(a) Director(a) ${director.nomeCompleto} (${director.cargo})`,
  };
  const updatedDirector: DirectorRegistrationData & { _updatedAt?: number; updatedAt?: string } = {
    ...director,
    idade: calculateAge(director.dataNascimento),
    faixaEtaria: calculateFaixaEtaria(director.dataNascimento),
    classificacaoPedagogica: computeClassificacaoPedagogica(
      director.temFormacaoPedagogica,
      director.temMagisterioCompleto,
      director.temImneCompleto,
      director.temOutraFormacaoPedagogica
    ),
    atualizadoEm: now,
    updatedAt: now,
    _updatedAt: nowTs,
    historicoAlteracoes: [auditEntry, ...(director.historicoAlteracoes || [])],
  };
  const updatedWithTs = {
    ...(updatedDirector as any),
    name: updatedDirector.nomeCompleto,
    phone: updatedDirector.telefone || '',
    email: updatedDirector.emailInstitucional || updatedDirector.emailPessoal || '',
    schoolName: updatedDirector.nomeEscola || 'Escola Municipal de Quêssua',
    schoolId: updatedDirector.escolaId,
    status: resolvedStatus,
    atualizadoEm: now,
    updatedAt: now,
    _updatedAt: nowTs,
  };
  const cloudRes = await saveDirectorToFirestore(updatedWithTs);
  if (!cloudRes.ok) {
    return { ok: false, error: cloudRes.error || 'Erro ao gravar director na base de dados.' };
  }
  try {
    const current = [...existingStored];
    if (existingIndex >= 0) {
      current[existingIndex] = updatedDirector;
    } else {
      current.unshift(updatedDirector);
    }
    localStorage.setItem(STORAGE_KEY_DIRECTORS, JSON.stringify(current));
    invalidateDirectorsCache();
    const rawAdminDirs = localStorage.getItem('ucore_admin_directors');
    const adminDirsList = rawAdminDirs ? JSON.parse(rawAdminDirs) : [];
    const safeAdminDirs = Array.isArray(adminDirsList) ? [...adminDirsList] : [];
    const adminEntry = {
      id: updatedDirector.id,
      name: updatedDirector.nomeCompleto,
      phone: updatedDirector.telefone || '',
      email: updatedDirector.emailInstitucional || updatedDirector.emailPessoal || '',
      schoolName: updatedDirector.nomeEscola || 'Escola Municipal de Quêssua',
      schoolId: updatedDirector.escolaId,
      location: `${updatedDirector.municipioEscola || 'Quêssua'} (${updatedDirector.provinciaEscola || 'Malanje'})`,
      yearsInRole: updatedDirector.anosExperienciaDirector || 1,
      presenceRate: 100,
      schoolPerformance: 92,
      status: resolvedStatus,
      registrationData: updatedDirector,
      updatedAt: now,
      _updatedAt: nowTs,
    };
    const existingAdminIdx = safeAdminDirs.findIndex(
      (d: any) =>
        d.id === updatedDirector.id ||
        String(d.name || '').trim().toLowerCase() === updatedDirector.nomeCompleto.trim().toLowerCase()
    );
    if (existingAdminIdx >= 0) {
      safeAdminDirs[existingAdminIdx] = { ...safeAdminDirs[existingAdminIdx], ...adminEntry };
    } else {
      safeAdminDirs.unshift(adminEntry);
    }
    localStorage.setItem('ucore_admin_directors', JSON.stringify(safeAdminDirs));
    // Sync matching director user account mirrors so reloads keep edited director info
    try {
      const dirEmail = String(updatedDirector.emailInstitucional || updatedDirector.emailPessoal || '').trim().toLowerCase();
      const dirBi = String(updatedDirector.biNif || '').replace(/\s+/g, '').toUpperCase();
      const matchesDirUser = (u: any) => {
        if (!u || typeof u !== 'object') return false;
        if (updatedDirector.id && (u.id === updatedDirector.id || u.userId === updatedDirector.id)) return true;
        if (dirEmail && String(u.email || '').trim().toLowerCase() === dirEmail) return true;
        if (dirBi && String(u.biNumber || u.biNif || '').replace(/\s+/g, '').toUpperCase() === dirBi) return true;
        return false;
      };
      const nameParts = String(updatedDirector.nomeCompleto || '').trim().split(/\s+/);
      const userPatch = {
        ...(nameParts[0] ? { firstName: nameParts[0], lastName: nameParts.slice(1).join(' ') } : {}),
        ...(updatedDirector.telefone ? { phone: updatedDirector.telefone } : {}),
        ...(dirEmail ? { email: dirEmail } : {}),
        ...(updatedDirector.nomeEscola ? { schoolName: updatedDirector.nomeEscola } : {}),
        ...(updatedDirector.escolaId ? { schoolId: updatedDirector.escolaId } : {}),
        ...(dirBi ? { biNumber: dirBi } : {}),
        updatedAt: now,
        _updatedAt: nowTs,
      };
      const rawActive = localStorage.getItem('ucore_active_user');
      if (rawActive) {
        const activeUser = JSON.parse(rawActive);
        if (matchesDirUser(activeUser)) {
          localStorage.setItem('ucore_active_user', JSON.stringify({ ...activeUser, ...userPatch }));
          window.dispatchEvent(new CustomEvent('ucore-auth-changed'));
        }
      }
      const rawUsers = localStorage.getItem('ucore_registered_users');
      if (rawUsers) {
        const usersList = JSON.parse(rawUsers);
        if (Array.isArray(usersList)) {
          let usersChanged = false;
          const nextUsers = usersList.map((u: any) => {
            if (!matchesDirUser(u)) return u;
            usersChanged = true;
            return { ...u, ...userPatch };
          });
          if (usersChanged) {
            localStorage.setItem('ucore_registered_users', JSON.stringify(nextUsers));
          }
        }
      }
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    }
  } catch (err) {
    console.warn('[directorStorage] Erro ao actualizar cache local de directores:', err);
  }
  return { ok: true, id: cloudRes.id || updatedDirector.id, director: updatedDirector };
}

/**
 * Seeds rich initial DirectorRegistrationData from existing schools if storage is empty
 */
export function buildInitialDirectorDossier(
  school?: AdminSchool,
  index: number = 0
): DirectorRegistrationData {
  const safeSchool: AdminSchool = school || {
    id: 'esc-quessua-01',
    name: 'Direcção Municipal da Educação de Quêssua',
    directorName: 'Director Municipal da Educação',
    location: 'Quêssua - Zona Central',
    category: 'Ensino Primário',
    teachersCount: 0,
    classesCount: 0,
    roomsCount: 0,
    turmasCount: 0,
    studentsWithDocs: 0,
    studentsWithoutDocs: 0,
    performanceRate: 0,
    attendanceRate: 0,
    phone: '',
    email: 'dmedoquessua@gmail.com',
  };

  const birthYear = 1970 + (index % 18);
  const birthMonth = String((index % 12) + 1).padStart(2, '0');
  const birthDay = String(((index * 3) % 25) + 1).padStart(2, '0');
  const birthDate = `${birthYear}-${birthMonth}-${birthDay}`;
  const appointmentYear = 2019 + (index % 7);
  const isFemale = index % 2 === 0;

  const hasMagisterio = index % 3 !== 1;
  const hasImne = index % 4 === 0;
  const hasOutra = !hasMagisterio && !hasImne;

  const nivelAcademico: TeacherNivelAcademico = 
    index % 4 === 0 ? 'Pós-licenciado (mestrado / doutoramento)' :
    index % 4 === 1 ? 'Licenciado' :
    index % 4 === 2 ? 'Bacharelato' : 'Licenciado';

  const classificacaoPedagogica = computeClassificacaoPedagogica(
    true,
    hasMagisterio,
    hasImne,
    hasOutra
  );

  const dirName = safeSchool.directorName || 'Director Municipal da Educação';
  const schName = safeSchool.name || 'Direcção Municipal da Educação de Quêssua';
  const schId = safeSchool.id || 'esc-quessua-01';

  return {
    id: `dir-${schId}`,
    nomeCompleto: dirName,
    biNif: `00${34500000 + index * 1234}LA04${(index % 9) + 1}`,
    sexo: isFemale ? 'Feminino' : 'Masculino',
    dataNascimento: birthDate,
    idade: calculateAge(birthDate),
    faixaEtaria: calculateFaixaEtaria(birthDate),
    telefone: safeSchool.phone || `+244 923 ${String(100000 + index * 3333).slice(0, 6)}`,
    emailPessoal: `${dirName.toLowerCase().replace(/\s+/g, '.')}@gmail.com`,
    emailInstitucional: safeSchool.email || `${schName.toLowerCase().replace(/[^a-z0-9]/g, '')}@sigre.edu.ao`,
    morada: `Bairro Central de Quêssua, Zona ${String.fromCharCode(65 + (index % 6))}`,
    provinciaResidencia: 'Malanje',
    municipioResidencia: 'Quêssua',

    escolaId: schId,
    nomeEscola: schName,
    codigoEscola: `ESC-QSS-${String(index + 1).padStart(3, '0')}`,
    naturezaEscola: index % 5 === 0 ? 'Público-Privada' : index % 7 === 0 ? 'Privada' : 'Pública',
    provinciaEscola: 'Malanje',
    municipioEscola: 'Quêssua',
    niveisEscolaOferece: [
      'Classe de Iniciação',
      'Ensino Primário (1.ª a 6.ª)',
      index % 2 === 0 ? 'Iº Ciclo do Ensino Secundário Geral' : 'PRAEER (Aceleração Escolar)',
    ],

    cargo: 'Director(a)',
    dataNomeacao: `${appointmentYear}-02-01`,
    regime: index % 4 === 3 ? 'Em comissão de serviço' : 'Efectivo',
    dedicacao: index % 3 === 0 ? 'Acumula com leccionação' : 'Tempo Inteiro',
    anosExperienciaDirector: 2026 - appointmentYear + (index % 5),
    anosServicoEducacao: 2026 - appointmentYear + 10 + (index % 8),
    situacaoMandato: 'Atual / Em Exercício',

    temFormacaoPedagogica: true,
    temMagisterioCompleto: hasMagisterio,
    temImneCompleto: hasImne,
    temOutraFormacaoPedagogica: hasOutra,
    outraFormacaoPedagogicaDesc: hasOutra ? 'Agregação Pedagógica e Curso de Gestão de Unidades Escolares (CFL)' : undefined,
    classificacaoPedagogica,
    nivelAcademico,

    temFormacaoAdministracaoGestao: true,
    temFormacaoLiderancaSupervisao: index % 2 === 0,
    outrasFormacoesGestao: 'Supervisão Pedagógica, Gestão Orçamental Escolar e Liderança Educativa (MED Angola)',
    anoUltimaFormacaoGestao: 2024,

    foiDirectorOutrasEscolas: index % 2 === 1,
    experienciaOutrasEscolasDetalhe: index % 2 === 1 ? 'Exerceu Direcção no Complexo Escolar 28 de Agosto (Primário e I Ciclo) durante 4 anos' : undefined,
    possuiValidacaoHabilitacoesCargo: true,
    documentosAnexos: [
      {
        id: `doc-homologacao-${index}`,
        nome: `Despacho_Nomeacao_Oficial_${appointmentYear}.pdf`,
        tamanho: '1.4 MB',
        tipo: 'nomeacao',
        data: `${appointmentYear}-02-01`,
      },
      {
        id: `doc-diploma-${index}`,
        nome: `Certificado_Habilitacoes_Pedagogicas.pdf`,
        tamanho: '2.8 MB',
        tipo: 'diploma',
        data: '2016-11-20',
      },
    ],
    observacoes: `Director(a) com excelente assiduidade institucional e forte liderança comunitária junto à comissão de pais de ${schName}.`,

    professoresSobDirecao: safeSchool.teachersCount || 0,
    alunosSobDirecao: (safeSchool.studentsWithDocs || 0) + (safeSchool.studentsWithoutDocs || 0),
    desafiosGestao: [
      'Infra-estruturas e número insuficiente de salas',
      'Alunos sem certidão de nascimento / BI (registo civil)',
      'Necessidade de formação pedagógica contínua dos docentes',
    ],
    disponibilidadeFormacaoContinua: 'Total',

    directoresAnteriores: index % 3 === 0 ? [
      {
        id: `prev-${index}-1`,
        nomeCompleto: 'Prof. Bernardo Kassanje Vunge',
        cargo: 'Director(a)',
        periodoInicio: '2015',
        periodoFim: `${appointmentYear}`,
        motivoSaida: 'Transferência para Gabinete Provincial de Educação',
        observacoes: 'Transição pacífica de pastas e inventário patrimonial homologado.',
      }
    ] : [],
    historicoAlteracoes: [
      {
        id: `log-init-${index}`,
        data: `${appointmentYear}-02-01T08:30:00Z`,
        autor: 'Gabinete Municipal de Educação de Quêssua',
        acao: 'Homologação',
        detalhes: `Homologação formal do mandato directivo na ${schName}.`,
      },
    ],
    criadoEm: `${appointmentYear}-02-01T08:30:00Z`,
    atualizadoEm: new Date().toISOString(),
  };
}
