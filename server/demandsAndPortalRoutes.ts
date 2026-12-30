import crypto from 'node:crypto';
import type express from 'express';
import type {
  DemandAudience,
  DemandEditalItem,
  DemandKind,
  DemandPriority,
  DemandStatus,
  PublicDeclarationItem,
  PublicPortalConfig,
  QuickDeclarationServiceType,
} from '../src/types/admin';
import {
  cleanMultilineText,
  cleanText,
  validateDeclarationForm,
  validateIsoDate,
} from '../src/utils/formValidation';
import {
  CACHE_CONTROL,
  appendVaryHeader,
  computeWeakEtag,
  isIfNoneMatchFresh,
} from './httpCacheUtils';

export interface DemandsAuthResult {
  ok: boolean;
  actorEmail: string;
  actorRole: string;
  actorAdminRole?: string;
  actorSchoolRole?: string;
  actorSchoolId?: string;
  actorSchoolName?: string;
  verified: boolean;
}

export interface RegisterDemandsAndPortalOptions {
  getDemands: () => DemandEditalItem[];
  setDemands: (next: DemandEditalItem[]) => void;
  getDeclarations: () => PublicDeclarationItem[];
  setDeclarations: (next: PublicDeclarationItem[]) => void;
  getSchools: () => any[];
  persistStore: (syncImmediate?: boolean) => void;
  writeAuditLog: (entry: {
    action: string;
    severity: 'INFO' | 'WARNING' | 'ERROR';
    actorId: string;
    actorRole: string;
    details: string;
    ipAddress?: string;
  }) => void;
  resolveActor: (
    req: express.Request,
    res: express.Response,
    opts?: { allowReadOnlyRoles?: boolean; label?: string }
  ) => Promise<DemandsAuthResult | null>;
  getClientIp?: (req: express.Request) => string;
  defaultIssuePlace?: string;
  declarationPrefix?: string;
}

const VALID_KINDS = new Set<DemandKind>(['demanda', 'edital']);
const VALID_STATUSES = new Set<DemandStatus>(['aberto', 'em_curso', 'concluido', 'arquivado']);
const VALID_PRIORITIES = new Set<DemandPriority>(['normal', 'alta', 'urgente']);
const VALID_AUDIENCES = new Set<DemandAudience>(['directores', 'professores', 'encarregados']);

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function isMunicipalAdminRole(role: string): boolean {
  const r = normalizeText(role);
  return (
    r === 'admin' ||
    r === 'administrador' ||
    r === 'diretor_municipal' ||
    r === 'municipal_director' ||
    r === 'admin_sistema'
  );
}

function isSchoolDirectorRole(role: string): boolean {
  const r = normalizeText(role);
  return (
    r === 'diretor' ||
    r === 'director' ||
    r === 'diretor_geral' ||
    r === 'subdiretor_pedagogico' ||
    r === 'subdiretor_administrativo' ||
    r === 'secretario_escolar' ||
    r === 'coordenador_pedagogico'
  );
}

function canAdminSubRoleManageDemands(adminRole?: string): boolean {
  const sub = normalizeText(adminRole);
  if (!sub) return true;
  return sub !== 'tecnico_estatistica';
}

function isTeacherRole(role: string): boolean {
  const r = normalizeText(role);
  return r === 'professor' || r === 'docente';
}

function isGuardianRole(role: string): boolean {
  const r = normalizeText(role);
  return r === 'encarregado' || r === 'aluno' || r === 'guardian' || r === 'student';
}

function schoolMatchesDemand(
  demand: DemandEditalItem,
  actorSchoolId?: string,
  actorSchoolName?: string
): boolean {
  const targetIds = Array.isArray(demand.targetSchoolIds) ? demand.targetSchoolIds.filter(Boolean) : [];
  const targetNames = Array.isArray(demand.targetSchoolNames) ? demand.targetSchoolNames.filter(Boolean) : [];
  if (targetIds.length === 0 && targetNames.length === 0) return true;

  const idNorm = normalizeText(actorSchoolId);
  const nameNorm = normalizeText(actorSchoolName);

  if (idNorm && targetIds.some((id) => normalizeText(id) === idNorm)) {
    return true;
  }
  if (
    nameNorm &&
    targetNames.some((n) => {
      const target = normalizeText(n);
      return target === nameNorm || target.includes(nameNorm) || nameNorm.includes(target);
    })
  ) {
    return true;
  }
  return false;
}

export function filterDemandsForRole(
  demands: DemandEditalItem[],
  actor: { role: string; schoolId?: string; schoolName?: string }
): DemandEditalItem[] {
  const list = Array.isArray(demands) ? demands : [];
  if (isMunicipalAdminRole(actor.role)) {
    return [...list];
  }

  return list.filter((item) => {
    const audiences = Array.isArray(item.targetAudiences) ? item.targetAudiences : [];
    const schoolOk = schoolMatchesDemand(item, actor.schoolId, actor.schoolName);
    if (!schoolOk) return false;

    if (isSchoolDirectorRole(actor.role)) {
      return audiences.length === 0 || audiences.includes('directores');
    }
    if (isTeacherRole(actor.role)) {
      return audiences.length === 0 || audiences.includes('professores');
    }
    if (isGuardianRole(actor.role)) {
      if (item.status === 'arquivado') return false;
      return audiences.includes('encarregados') || (audiences.length === 0 && item.kind === 'edital');
    }
    return false;
  });
}

function generateUniqueProtocol(prefix: string, existing: Array<{ protocolCode?: string; referenceCode?: string }>): string {
  const used = new Set(existing.map((i) => String(i.protocolCode || i.referenceCode || '').toUpperCase()));
  for (let i = 0; i < 40; i++) {
    const code = String(crypto.randomInt(1000, 10000));
    const candidate = `${prefix}-${code}`;
    if (!used.has(candidate.toUpperCase())) return candidate;
  }
  return `${prefix}-${Date.now().toString().slice(-5)}`;
}

function sanitizeTargetAudiences(raw: unknown): DemandAudience[] {
  if (!Array.isArray(raw)) return ['directores', 'professores'];
  const valid = raw
    .map((a) => String(a || '').trim().toLowerCase() as DemandAudience)
    .filter((a) => VALID_AUDIENCES.has(a));
  return valid.length > 0 ? Array.from(new Set(valid)) : ['directores', 'professores'];
}

function sanitizeStringArray(raw: unknown, maxItems = 120, maxLen = 180): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((x) => cleanText(x, maxLen))
        .filter(Boolean)
        .slice(0, maxItems)
    )
  );
}

export function registerDemandsAndPortalRoutes(
  app: express.Express,
  options: RegisterDemandsAndPortalOptions
) {
  const defaultIssuePlace = options.defaultIssuePlace || 'Quêssua, Malanje';
  const declarationPrefix = options.declarationPrefix || 'DECL-2026';

  const PORTAL_CONFIG_MEMO_TTL_MS = 30_000;
  let memoPortalConfig: {
    signature: string;
    expiresAt: number;
    config: PublicPortalConfig;
    etag: string;
  } | null = null;

  // --------------------------------------------------------------------------
  // 1. PUBLIC PORTAL CONFIG (NO LOGIN, NO SELO DIGITAL — CLOUDFLARE CACHEABLE)
  // --------------------------------------------------------------------------
  app.get('/api/public/portal-config', (req, res) => {
    const rawSchools = Array.isArray(options.getSchools()) ? options.getSchools() : [];
    const signature = `${rawSchools.length}:${rawSchools
      .slice(0, 5)
      .map((s) => `${s?.id || ''}:${s?.updatedAt || s?.name || ''}`)
      .join('|')}:${defaultIssuePlace}:${declarationPrefix}`;

    const now = Date.now();
    if (!memoPortalConfig || memoPortalConfig.signature !== signature || now >= memoPortalConfig.expiresAt) {
      const units = rawSchools
        .filter((s) => s && (s.name || s.nomeOficial))
        .map((s) => ({
          id: String(s.id || ''),
          name: String(s.name || s.nomeOficial || '').trim(),
          municipality: String(s.municipality || s.registrationData?.endereco?.municipio || 'Quêssua').trim(),
          province: String(s.province || s.registrationData?.endereco?.provincia || 'Malanje').trim(),
          directorName: String(s.directorName || s.registrationData?.director?.nome || '').trim() || undefined,
          location: String(s.location || '').trim() || undefined,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-AO'));

      const config: PublicPortalConfig = {
        allowPublicQuickServices: true,
        enableEfectividade: true,
        enableServico: true,
        defaultIssuePlace,
        declarationPrefix,
        units,
      };
      const etag = computeWeakEtag(JSON.stringify(config));
      memoPortalConfig = {
        signature,
        expiresAt: now + PORTAL_CONFIG_MEMO_TTL_MS,
        config,
        etag,
      };
    }

    res.setHeader('Cache-Control', CACHE_CONTROL.PUBLIC_PORTAL_CONFIG);
    res.setHeader('ETag', memoPortalConfig.etag);
    appendVaryHeader(res, 'Accept-Encoding');
    if (isIfNoneMatchFresh(req.headers['if-none-match'], memoPortalConfig.etag)) {
      return res.status(304).end();
    }
    return res.json(memoPortalConfig.config);
  });

  // Bounded idempotency registry for immediate official public declarations (5 min TTL)
  const PUBLIC_DECL_IDEMPOTENCY_TTL_MS = 5 * 60_000;
  const publicDeclIdempotencyMap = new Map<string, { item: PublicDeclarationItem; expiresAt: number }>();

  // --------------------------------------------------------------------------
  // 2. PUBLIC DECLARATIONS SUBMISSION (NO LOGIN, NO SELO DIGITAL / NO QR)
  // Immediate official act with idempotency key support
  // --------------------------------------------------------------------------
  app.post('/api/public/declarations', (req, res) => {
    const body = req.body || {};
    const rawIdemKey = String(req.headers['x-idempotency-key'] || body.idempotencyKey || '').trim().slice(0, 128);
    if (rawIdemKey) {
      const cached = publicDeclIdempotencyMap.get(rawIdemKey);
      if (cached && Date.now() < cached.expiresAt) {
        return res.status(200).json({
          success: true,
          idempotent: true,
          item: cached.item,
        });
      }
    }
    const rawType = String(body.serviceType || '').trim().toLowerCase();
    const serviceType: QuickDeclarationServiceType | null =
      rawType === 'efectividade' || rawType === 'servico' ? rawType : null;

    if (!serviceType) {
      return res.status(400).json({
        success: false,
        error: 'Tipo de declaração inválido. Utilize "efectividade" ou "servico".',
        fieldErrors: { serviceType: 'Selecione um tipo de declaração válido.' },
      });
    }

    const sanitized = {
      serviceType,
      fullName: cleanText(body.fullName, 160),
      genderTitle: (body.genderTitle === 'Senhora' ? 'Senhora' : 'Senhor') as 'Senhor' | 'Senhora',
      phone: cleanText(body.phone, 40),
      email: cleanText(body.email, 180),
      fatherName: cleanText(body.fatherName, 160),
      motherName: cleanText(body.motherName, 160),
      birthDate: cleanText(body.birthDate, 20),
      maritalStatus: cleanText(body.maritalStatus, 40),
      naturalidade: cleanText(body.naturalidade, 120),
      birthProvince: cleanText(body.birthProvince, 120),
      biNumber: cleanText(body.biNumber, 40).toUpperCase(),
      biIssueDate: cleanText(body.biIssueDate, 20),
      agentNumber: cleanText(body.agentNumber, 60),
      profession: cleanText(body.profession, 120),
      professionalCategory: cleanText(body.professionalCategory, 120),
      placementProvince: cleanText(body.placementProvince, 120) || 'Malanje',
      degree: cleanText(body.degree, 120),
      sector: cleanText(body.sector, 140),
      placementMunicipality: cleanText(body.placementMunicipality, 120) || 'Quêssua',
      placementSchool: cleanText(body.placementSchool, 200),
      bank: cleanText(body.bank, 120),
      bankAccount: cleanText(body.bankAccount, 60),
      netSalary: cleanText(body.netSalary, 40),
      purpose: cleanText(body.purpose, 220),
      issuePlace: cleanText(body.issuePlace, 120) || defaultIssuePlace,
      issueDate: cleanText(body.issueDate, 20) || new Date().toISOString().slice(0, 10),
      observations: cleanMultilineText(body.observations, 1000),
    };

    const fieldErrors = validateDeclarationForm(sanitized, serviceType);
    if (Object.keys(fieldErrors).length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Existem campos inválidos ou em falta. Verifique os avisos assinalados.',
        fieldErrors,
      });
    }

    const existing = Array.isArray(options.getDeclarations()) ? options.getDeclarations() : [];
    const nowIso = new Date().toISOString();
    const protocolCode = generateUniqueProtocol(declarationPrefix, existing);
    const id = `decl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    const item: PublicDeclarationItem = {
      id,
      protocolCode,
      ...sanitized,
      status: 'recebida',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    options.setDeclarations([item, ...existing]);
    options.persistStore(true);

    options.writeAuditLog({
      action: 'PUBLIC_DECLARATION_CREATED',
      severity: 'INFO',
      actorId: sanitized.email || sanitized.phone || 'cidadao-publico',
      actorRole: 'public',
      details: `Pedido público registado: ${protocolCode} (${serviceType}) — ${sanitized.placementSchool}`,
      ipAddress: options.getClientIp ? options.getClientIp(req) : undefined,
    });

    if (rawIdemKey) {
      if (publicDeclIdempotencyMap.size >= 1000) {
        const firstKey = publicDeclIdempotencyMap.keys().next().value;
        if (firstKey) publicDeclIdempotencyMap.delete(firstKey);
      }
      publicDeclIdempotencyMap.set(rawIdemKey, {
        item,
        expiresAt: Date.now() + PUBLIC_DECL_IDEMPOTENCY_TTL_MS,
      });
    }

    return res.status(201).json({
      success: true,
      item,
    });
  });

  // --------------------------------------------------------------------------
  // 3. DEMANDS & EDITAIS (ROLE-FILTERED READ + SERVER-AUTHORITATIVE RBAC)
  // --------------------------------------------------------------------------
  app.get('/api/demands', async (req, res) => {
    const actor = await options.resolveActor(req, res, {
      allowReadOnlyRoles: true,
      label: 'consultar anúncios e comunicados',
    });
    if (!actor || !actor.ok) return;

    const all = Array.isArray(options.getDemands()) ? options.getDemands() : [];
    const filtered = filterDemandsForRole(all, {
      role: actor.actorRole,
      schoolId: actor.actorSchoolId,
      schoolName: actor.actorSchoolName,
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.setHeader('Cache-Control', CACHE_CONTROL.PRIVATE_NO_STORE);
    return res.json({
      success: true,
      items: filtered,
      count: filtered.length,
    });
  });

  app.post('/api/admin/demands', async (req, res) => {
    const actor = await options.resolveActor(req, res, {
      allowReadOnlyRoles: false,
      label: 'publicar anúncios e comunicados',
    });
    if (!actor || !actor.ok) return;

    if (!isMunicipalAdminRole(actor.actorRole) || !canAdminSubRoleManageDemands(actor.actorAdminRole)) {
      return res.status(403).json({
        success: false,
        error: 'O seu cargo não tem permissão para publicar novos comunicados ou editais.',
      });
    }

    const body = req.body || {};
    const kind: DemandKind = VALID_KINDS.has(body.kind) ? body.kind : 'edital';
    const priority: DemandPriority = VALID_PRIORITIES.has(body.priority) ? body.priority : 'normal';
    const status: DemandStatus = VALID_STATUSES.has(body.status) ? body.status : 'aberto';
    const title = cleanText(body.title, 180);
    const description = cleanMultilineText(body.description, 4000);
    const dueDate = cleanText(body.dueDate, 20);

    const fieldErrors: Record<string, string> = {};
    if (!title || title.length < 3) fieldErrors.title = 'Informe um título com pelo menos 3 caracteres.';
    if (!description || description.length < 5) fieldErrors.description = 'Indique a descrição oficial do comunicado.';
    if (dueDate) {
      const dateErr = validateIsoDate(dueDate, { required: false, label: 'data limite', allowFuture: true, minYear: 2024 });
      if (dateErr) fieldErrors.dueDate = dateErr;
    }

    if (Object.keys(fieldErrors).length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Verifique os campos obrigatórios do anúncio.',
        fieldErrors,
      });
    }

    const existing = Array.isArray(options.getDemands()) ? options.getDemands() : [];
    const prefix = kind === 'edital' ? 'EDITAL-2026' : 'DEM-2026';
    const referenceCode = generateUniqueProtocol(prefix, existing);
    const nowIso = new Date().toISOString();

    const item: DemandEditalItem = {
      id: `dmd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      referenceCode,
      kind,
      title,
      description,
      status,
      priority,
      targetSchoolIds: sanitizeStringArray(body.targetSchoolIds, 120, 100),
      targetSchoolNames: sanitizeStringArray(body.targetSchoolNames, 120, 200),
      targetAudiences: sanitizeTargetAudiences(body.targetAudiences),
      dueDate: dueDate || undefined,
      issuedBy: cleanText(body.issuedBy, 140) || actor.actorEmail || 'Direcção Municipal da Educação',
      issuedByRole: actor.actorRole,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    options.setDemands([item, ...existing]);
    options.persistStore(true);

    options.writeAuditLog({
      action: 'DEMAND_CREATED',
      severity: 'INFO',
      actorId: actor.actorEmail,
      actorRole: actor.actorRole,
      details: `Publicado ${referenceCode} (${kind}, prioridade=${priority}): "${title}"`,
      ipAddress: options.getClientIp ? options.getClientIp(req) : undefined,
    });

    return res.status(201).json({
      success: true,
      item,
    });
  });

  app.patch('/api/admin/demands/:id', async (req, res) => {
    const actor = await options.resolveActor(req, res, {
      allowReadOnlyRoles: false,
      label: 'actualizar anúncios e comunicados',
    });
    if (!actor || !actor.ok) return;

    const id = cleanText(req.params.id, 100);
    const existing = Array.isArray(options.getDemands()) ? options.getDemands() : [];
    const index = existing.findIndex((item) => item.id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Comunicado ou demanda não encontrado.' });
    }

    const current = existing[index];
    const body = req.body || {};
    const isAdmin = isMunicipalAdminRole(actor.actorRole);
    const isDirector = isSchoolDirectorRole(actor.actorRole);

    if (isAdmin && !canAdminSubRoleManageDemands(actor.actorAdminRole)) {
      return res.status(403).json({
        success: false,
        error: 'O seu cargo não tem permissão para alterar comunicados ou editais.',
      });
    }

    if (isDirector && !isAdmin && normalizeText(actor.actorSchoolRole) === 'coordenador_pedagogico') {
      return res.status(403).json({
        success: false,
        error: 'O cargo de Coordenador Pedagógico é apenas de consulta.',
      });
    }

    if (!isAdmin && !isDirector) {
      return res.status(403).json({
        success: false,
        error: 'O seu perfil não tem permissão para alterar este comunicado.',
      });
    }

    if (isDirector && !isAdmin) {
      const restrictedKeys = [
        'title',
        'description',
        'kind',
        'priority',
        'dueDate',
        'targetSchoolIds',
        'targetSchoolNames',
        'targetAudiences',
      ];
      const triedRestricted = restrictedKeys.some((key) => Object.prototype.hasOwnProperty.call(body, key));
      if (triedRestricted) {
        return res.status(403).json({
          success: false,
          error: 'Directores escolares apenas podem actualizar o estado de cumprimento.',
        });
      }
      if (!schoolMatchesDemand(current, actor.actorSchoolId, actor.actorSchoolName)) {
        return res.status(403).json({
          success: false,
          error: 'Este comunicado não se destina à sua escola.',
        });
      }
      const audiences = Array.isArray(current.targetAudiences) ? current.targetAudiences : [];
      if (audiences.length > 0 && !audiences.includes('directores')) {
        return res.status(403).json({
          success: false,
          error: 'Este comunicado não se destina ao perfil de direcção escolar.',
        });
      }
    }

    const nextStatus: DemandStatus =
      body.status && VALID_STATUSES.has(body.status) ? body.status : current.status;

    if (!isAdmin && body.status && !VALID_STATUSES.has(body.status)) {
      return res.status(400).json({ success: false, error: 'Estado inválido.' });
    }

    let nextTitle = current.title;
    let nextDescription = current.description;
    let nextKind = current.kind;
    let nextPriority = current.priority;
    let nextDueDate = current.dueDate;
    let nextSchoolIds = current.targetSchoolIds;
    let nextSchoolNames = current.targetSchoolNames;
    let nextAudiences = current.targetAudiences;

    if (isAdmin) {
      if (body.title !== undefined) {
        const cleaned = cleanText(body.title, 180);
        if (cleaned.length < 3) {
          return res.status(400).json({ success: false, error: 'O título deve ter pelo menos 3 caracteres.' });
        }
        nextTitle = cleaned;
      }
      if (body.description !== undefined) {
        const cleaned = cleanMultilineText(body.description, 4000);
        if (cleaned.length < 5) {
          return res.status(400).json({ success: false, error: 'A descrição deve ter pelo menos 5 caracteres.' });
        }
        nextDescription = cleaned;
      }
      if (body.kind !== undefined && VALID_KINDS.has(body.kind)) nextKind = body.kind;
      if (body.priority !== undefined && VALID_PRIORITIES.has(body.priority)) nextPriority = body.priority;
      if (body.dueDate !== undefined) {
        const cleaned = cleanText(body.dueDate, 20);
        if (cleaned) {
          const dateErr = validateIsoDate(cleaned, { required: false, label: 'data limite', allowFuture: true, minYear: 2024 });
          if (dateErr) return res.status(400).json({ success: false, error: dateErr });
          nextDueDate = cleaned;
        } else {
          nextDueDate = undefined;
        }
      }
      if (body.targetSchoolIds !== undefined) nextSchoolIds = sanitizeStringArray(body.targetSchoolIds, 120, 100);
      if (body.targetSchoolNames !== undefined) nextSchoolNames = sanitizeStringArray(body.targetSchoolNames, 120, 200);
      if (body.targetAudiences !== undefined) nextAudiences = sanitizeTargetAudiences(body.targetAudiences);
    }

    const updated: DemandEditalItem = {
      ...current,
      title: nextTitle,
      description: nextDescription,
      kind: nextKind,
      status: nextStatus,
      priority: nextPriority,
      dueDate: nextDueDate,
      targetSchoolIds: nextSchoolIds,
      targetSchoolNames: nextSchoolNames,
      targetAudiences: nextAudiences,
      updatedAt: new Date().toISOString(),
    };

    const nextList = [...existing];
    nextList[index] = updated;
    options.setDemands(nextList);
    options.persistStore(true);

    options.writeAuditLog({
      action: isAdmin ? 'DEMAND_UPDATED' : 'DEMAND_STATUS_UPDATED',
      severity: 'INFO',
      actorId: actor.actorEmail,
      actorRole: actor.actorRole,
      details: `Actualizado ${updated.referenceCode} (${current.status} -> ${updated.status})`,
      ipAddress: options.getClientIp ? options.getClientIp(req) : undefined,
    });

    return res.json({
      success: true,
      item: updated,
    });
  });

  app.delete('/api/admin/demands/:id', async (req, res) => {
    const actor = await options.resolveActor(req, res, {
      allowReadOnlyRoles: false,
      label: 'eliminar anúncios e comunicados',
    });
    if (!actor || !actor.ok) return;

    if (!isMunicipalAdminRole(actor.actorRole) || !canAdminSubRoleManageDemands(actor.actorAdminRole)) {
      return res.status(403).json({
        success: false,
        error: 'O seu cargo não tem permissão para eliminar comunicados ou editais.',
      });
    }

    const id = cleanText(req.params.id, 100);
    const existing = Array.isArray(options.getDemands()) ? options.getDemands() : [];
    const target = existing.find((item) => item.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Comunicado não encontrado.' });
    }

    options.setDemands(existing.filter((item) => item.id !== id));
    options.persistStore(true);

    options.writeAuditLog({
      action: 'DEMAND_DELETED',
      severity: 'WARNING',
      actorId: actor.actorEmail,
      actorRole: actor.actorRole,
      details: `Eliminado ${target.referenceCode}: "${target.title}"`,
      ipAddress: options.getClientIp ? options.getClientIp(req) : undefined,
    });

    return res.json({
      success: true,
      id,
    });
  });
}
