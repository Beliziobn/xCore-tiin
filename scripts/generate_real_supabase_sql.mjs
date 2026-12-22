import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const STORE_PATH = path.join(ROOT_DIR, 'data', 'sigre-network-store.json');
const SCHEMA_PATH = path.join(ROOT_DIR, 'supabase_migration.sql');
const OUT_DIR = path.join(ROOT_DIR, 'supabase', 'migrations_sql');
const COMBINED_OUT_PATH = path.join(ROOT_DIR, 'supabase_dados_reais_completo.sql');

const SAFE_ID_RE = /^[a-z_][a-z0-9_]*$/;
const VALID_APP_STATUSES = new Set(['pendente', 'em_analise', 'aprovado', 'rejeitado']);

function parseSchemaColumns(schemaSql) {
  const tableCols = new Map();
  const re = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\);/gi;
  let match;
  while ((match = re.exec(schemaSql)) !== null) {
    const table = match[1];
    const body = match[2];
    const cols = new Set();
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim().replace(/,$/, '');
      if (!line || line.startsWith('--')) continue;
      if (/^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)\b/i.test(line)) continue;
      const colMatch = line.match(/^([a-z_][a-z0-9_]*)\s+/i);
      if (colMatch) cols.add(colMatch[1].toLowerCase());
    }
    tableCols.set(table, cols);
  }
  return tableCols;
}

function toIsoSafe(val, fallbackIso) {
  if (typeof val === 'string' && !Number.isNaN(Date.parse(val))) {
    return new Date(val).toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 1_000_000_000_000) {
    return new Date(val).toISOString();
  }
  return fallbackIso;
}

function toMsSafe(val, fallbackMs) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 1_000_000_000_000) {
    return Math.round(val);
  }
  if (typeof val === 'string' && !Number.isNaN(Date.parse(val))) {
    return Date.parse(val);
  }
  return fallbackMs;
}

function sanitizeJsonValue(val) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (typeof val === 'string') return val.replace(/\u0000/g, '');
  if (typeof val === 'boolean' || typeof val === 'number') {
    if (typeof val === 'number' && !Number.isFinite(val)) return null;
    return val;
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.filter((v) => v !== undefined).map(sanitizeJsonValue);
  }
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k.replace(/\u0000/g, '')] = sanitizeJsonValue(v);
      }
    }
    return out;
  }
  return String(val).replace(/\u0000/g, '');
}

function cleanText(val, maxLen) {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/\u0000/g, '');
  if (s === '') return null;
  return maxLen ? s.slice(0, maxLen) : s;
}

function cleanEmail(val, maxLen = 180) {
  if (typeof val !== 'string') return null;
  const s = val.replace(/\u0000/g, '').trim().toLowerCase();
  if (!s) return null;
  return maxLen ? s.slice(0, maxLen) : s;
}

function escapeSqlString(raw) {
  return `'${String(raw).replace(/\u0000/g, '').replace(/'/g, "''")}'`;
}

function formatSqlValue(value, isJsonbColumn = false) {
  if (isJsonbColumn) {
    const normalized = sanitizeJsonValue(value ?? {});
    const jsonStr = JSON.stringify(normalized);
    // Double-check JSON round-trip validity before emitting
    JSON.parse(jsonStr);
    return `${escapeSqlString(jsonStr)}::jsonb`;
  }
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'string') return escapeSqlString(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'NULL' : escapeSqlString(value.toISOString());
  const normalized = sanitizeJsonValue(value);
  const jsonStr = JSON.stringify(normalized);
  JSON.parse(jsonStr);
  return `${escapeSqlString(jsonStr)}::jsonb`;
}

function validateIdForRls(id) {
  if (!id || typeof id !== 'string') throw new Error('ID vazio ou inválido');
  if (id.length === 0 || id.length > 128) throw new Error(`ID fora do limite (1..128): len=${id.length}`);
  if (/(\/|\.\.)/.test(id)) throw new Error(`ID contém sequência proibida (/ ou ..): ${id}`);
}

function buildRow(table, id, rawData, fallbackIso, fallbackMs) {
  const cleanId = String(id).replace(/\u0000/g, '').trim();
  validateIdForRls(cleanId);

  const cleanData = sanitizeJsonValue({ ...rawData, id: rawData?.id || cleanId });
  if (cleanData.registrationData && typeof cleanData.registrationData === 'object' && 'registrationData' in cleanData.registrationData) {
    delete cleanData.registrationData.registrationData;
  }

  const dataBytes = Buffer.byteLength(JSON.stringify(cleanData), 'utf8');
  if (dataBytes > 1048576) {
    throw new Error(`Payload JSONB excede 1MB em ${table}/${cleanId}: ${dataBytes} bytes`);
  }

  const updatedAtIso = toIsoSafe(cleanData.updatedAt || cleanData._updatedAt, fallbackIso);
  const updatedAtMs = toMsSafe(cleanData._updatedAt || updatedAtIso, fallbackMs);

  const row = {
    id: cleanId,
    data: cleanData,
    sync_source: 'firestore',
    pending_firestore_sync: false,
    updated_at: updatedAtIso,
  };

  if (table === 'schools') {
    const safeName = cleanText(cleanData.name, 200);
    row.name = safeName;
    if (safeName !== null) cleanData.name = safeName;
    row.codigo_sige = cleanText(cleanData.codigoSIGE || cleanData.codigoSige);
    row.municipality = cleanText(cleanData.municipality || cleanData.municipio || cleanData.registrationData?.endereco?.municipio);
    row.location = cleanText(cleanData.location);
    row.level = cleanText(cleanData.level || cleanData.category || cleanData.nivelEnsino);
    row.director_name = cleanText(cleanData.directorName || cleanData.registrationData?.director?.nome);
    row.student_count = Number.isFinite(Number(cleanData.declaredStudentsCount))
      ? Math.max(0, Math.round(Number(cleanData.declaredStudentsCount)))
      : 0;
    row.teacher_count = Number.isFinite(Number(cleanData.teachersCount))
      ? Math.max(0, Math.round(Number(cleanData.teachersCount)))
      : 0;
    row.status = cleanText(cleanData.status) || 'Ativa';
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'directors') {
    row.email = cleanEmail(cleanData.email, 180);
    row.email_pessoal = cleanEmail(cleanData.emailPessoal, 180);
    row.school_id = cleanText(cleanData.schoolId);
    row.school_name = cleanText(cleanData.schoolName);
    row.status = cleanText(cleanData.status) || 'Ativo';
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'dme_staff') {
    row.email = cleanEmail(cleanData.email, 180);
    row.role = cleanText(cleanData.role);
    row.status = cleanText(cleanData.status) || 'Ativo';
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'staff') {
    row.email = cleanEmail(cleanData.email, 180);
    row.school_id = cleanText(cleanData.schoolId);
    row.school_name = cleanText(cleanData.schoolName);
    row.bi_nif = cleanText(cleanData.biNif || cleanData.bi);
    row.funcao = cleanText(cleanData.funcao || cleanData.category);
    row.municipio = cleanText(cleanData.municipio);
    row.status = cleanText(cleanData.status) || 'Ativo';
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'teachers') {
    row.email = cleanEmail(cleanData.email, 180);
    row.school_id = cleanText(cleanData.schoolId || cleanData.escolaId);
    row.escola_id = cleanText(cleanData.escolaId || cleanData.schoolId);
    row.school_name = cleanText(cleanData.schoolName || cleanData.nomeEscola);
    row.nome_escola = cleanText(cleanData.nomeEscola || cleanData.schoolName);
    row.bi_nif = cleanText(cleanData.biNif) ? String(cleanData.biNif).trim().toUpperCase() : null;
    row.bi = cleanText(cleanData.bi) ? String(cleanData.bi).trim().toUpperCase() : null;
    row.subject = cleanText(cleanData.subject);
    row.status = cleanText(cleanData.status) || 'Ativo';
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'users') {
    row.user_id = cleanText(cleanData.userId || cleanData.id || cleanId);
    row.email = cleanEmail(cleanData.email, 180);
    row.role = cleanText(cleanData.role);
    row.scope = cleanText(cleanData.scope);
    row.status = cleanText(cleanData.status) || 'pendente';
    row.school_id = cleanText(cleanData.schoolId);
    row.bi_number = cleanText(cleanData.biNumber);
    row.account_validated = Boolean(cleanData.accountValidated);
    row.email_verified = Boolean(cleanData.emailVerified);
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'applications') {
    row.user_id = cleanText(cleanData.userId);
    const safeEmail = cleanEmail(cleanData.email, 180);
    row.email = safeEmail;
    if (safeEmail !== null) cleanData.email = safeEmail;
    row.bi_number = cleanText(cleanData.biNumber);
    row.app_type = cleanText(cleanData.type);
    row.school_id = cleanText(cleanData.schoolId);
    row.school_name = cleanText(cleanData.schoolName);
    const rawStatus = cleanText(cleanData.status) || 'pendente';
    const safeStatus = VALID_APP_STATUSES.has(rawStatus) ? rawStatus : 'pendente';
    row.status = safeStatus;
    cleanData.status = safeStatus;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'efectividade' || table === 'declaracao_servico' || table === 'guias_ferias') {
    row.school_id = cleanText(cleanData.schoolId);
    row.school_name = cleanText(cleanData.schoolName || cleanData.escola);
    row.teacher_id = cleanText(cleanData.teacherId);
    row.bi = cleanText(cleanData.bi || cleanData.biNif);
    row.status = cleanText(cleanData.status);
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'cadastro_docente') {
    row.school_id = cleanText(cleanData.schoolId);
    row.school_name = cleanText(cleanData.schoolName || cleanData.escola);
    row.bi = cleanText(cleanData.bi || cleanData.biNif);
    row.status = cleanText(cleanData.status);
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'chat_messages') {
    row.room_id = cleanText(cleanData.roomId || cleanData.channelId);
    row.sender_id = cleanText(cleanData.senderId);
    row.school_id = cleanText(cleanData.schoolId);
    row.status = cleanText(cleanData.status);
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'tombstones') {
    row.key = cleanText(cleanData.key || cleanId);
    row.col = cleanText(cleanData.col);
    row.entity_id = cleanText(cleanData.entityId || cleanData.id || cleanId);
    row.deleted_at = toIsoSafe(cleanData.deletedAt || updatedAtIso, fallbackIso);
    row.updated_at_ms = updatedAtMs;
  }

  return row;
}

function buildInsertSql(table, row, schemaCols) {
  if (!SAFE_ID_RE.test(table)) throw new Error(`Tabela inválida: ${table}`);
  const allowedCols = schemaCols.get(table);
  if (!allowedCols) throw new Error(`Tabela ${table} não encontrada em supabase_migration.sql`);

  const syncTail = ['sync_source', 'pending_firestore_sync', 'updated_at'];
  const middleCols = Object.keys(row).filter((col) => {
    if (col === 'id' || syncTail.includes(col)) return false;
    if (!SAFE_ID_RE.test(col)) throw new Error(`Coluna inválida: ${col}`);
    if (!allowedCols.has(col)) {
      throw new Error(`Coluna public.${table}.${col} não existe em supabase_migration.sql`);
    }
    return true;
  });

  const finalCols = ['id', ...middleCols, ...syncTail.filter((c) => c in row)];
  for (const c of finalCols) {
    if (!allowedCols.has(c)) {
      throw new Error(`Coluna obrigatória public.${table}.${c} não existe em supabase_migration.sql`);
    }
  }

  const valuesSql = finalCols.map((col) => formatSqlValue(row[col], col === 'data')).join(', ');
  const updateSql = finalCols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(', ');

  return `INSERT INTO public.${table} (${finalCols.join(', ')}) VALUES (${valuesSql}) ON CONFLICT (id) DO UPDATE SET ${updateSql};`;
}

function normalizeTombstoneEntry(raw, fallbackIso) {
  const key = String(raw || '').replace(/\u0000/g, '').trim();
  let col = null;
  let entityId = key;
  if (key.includes('::')) {
    const idx = key.indexOf('::');
    col = key.slice(0, idx) || null;
    entityId = key.slice(idx + 2) || key;
  } else if (key.includes(':')) {
    const idx = key.indexOf(':');
    col = key.slice(0, idx) || null;
    entityId = key.slice(idx + 1) || key;
  }
  return {
    id: key,
    data: {
      id: entityId,
      key,
      col,
      entityId,
      deletedAt: fallbackIso,
      updatedAt: fallbackIso,
    },
  };
}

function validateGeneratedSql(sqlText, expectedInsertCount, filename) {
  if (sqlText.includes('\u0000')) {
    throw new Error(`${filename}: contém byte NUL (\\u0000)`);
  }
  const lines = sqlText.split('\n');
  let insertCount = 0;
  let jsonbChecked = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('INSERT INTO public.')) continue;
    insertCount += 1;
    // Verify SQL single-quote balance outside JSON text properly
    let inQuote = false;
    for (let j = 0; j < line.length; j++) {
      if (line[j] === "'") {
        if (inQuote && line[j + 1] === "'") {
          j += 1; // escaped single quote
        } else {
          inQuote = !inQuote;
        }
      }
    }
    if (inQuote) {
      throw new Error(`${filename}:${i + 1}: aspas simples desbalanceadas`);
    }
    // Extract and parse every '...'::jsonb literal in the INSERT line
    const jsonbRe = /'((?:''|[^'])*)'::jsonb/g;
    let jm;
    while ((jm = jsonbRe.exec(line)) !== null) {
      const unescaped = jm[1].replace(/''/g, "'");
      JSON.parse(unescaped);
      jsonbChecked += 1;
    }
  }
  if (insertCount !== expectedInsertCount) {
    throw new Error(`${filename}: esperados ${expectedInsertCount} INSERTs, encontrados ${insertCount}`);
  }
  return { insertCount, jsonbChecked };
}

function main() {
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  const schemaCols = parseSchemaColumns(schemaSql);
  const store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));

  const generatedAt = typeof store.updatedAt === 'string' && !Number.isNaN(Date.parse(store.updatedAt))
    ? new Date(store.updatedAt).toISOString()
    : new Date().toISOString();
  const generatedMs = Date.parse(generatedAt);

  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 00: Schema & RLS
  const schemaOut = path.join(OUT_DIR, '00_schema_e_rls.sql');
  fs.writeFileSync(schemaOut, schemaSql, 'utf8');

  const specs = [
    { file: '01_schools.sql', sourceKey: 'schools', table: 'schools', title: 'Escolas' },
    { file: '02_directors.sql', sourceKey: 'directors', table: 'directors', title: 'Directores' },
    { file: '03_dme_staff.sql', sourceKey: 'dmeStaff', table: 'dme_staff', title: 'Quadro Técnico DME' },
    { file: '04_staff.sql', sourceKey: 'staff', table: 'staff', title: 'Funcionários Não-Docentes' },
    { file: '05_teachers.sql', sourceKey: 'teachers', table: 'teachers', title: 'Professores / Docentes' },
    { file: '06_users.sql', sourceKey: 'users', table: 'users', title: 'Contas de Utilizadores' },
    { file: '07_applications.sql', sourceKey: 'applications', table: 'applications', title: 'Candidaturas e Homologações' },
    { file: '08_efectividade.sql', sourceKey: 'efectividade', table: 'efectividade', title: 'Declarações de Efectividade' },
    { file: '09_declaracao_servico.sql', sourceKey: 'declaracaoServico', table: 'declaracao_servico', title: 'Declarações de Serviço' },
    { file: '10_guias_ferias.sql', sourceKey: 'guiasFerias', table: 'guias_ferias', title: 'Guias de Férias' },
    { file: '11_cadastro_docente.sql', sourceKey: 'cadastroDocente', table: 'cadastro_docente', title: 'Cadastro Docente' },
    { file: '12_chat_messages.sql', sourceKey: 'chatMessages', table: 'chat_messages', title: 'Mensagens de Chat' },
    { file: '13_tombstones.sql', sourceKey: 'tombstones', table: 'tombstones', title: 'Marcadores de Exclusão (Tombstones)' },
  ];

  const manifestFiles = [
    {
      filename: '00_schema_e_rls.sql',
      table: 'schema_e_rls',
      title: 'Estrutura de 32 tabelas + RLS',
      rows: 0,
      bytes: fs.statSync(schemaOut).size,
      kind: 'schema',
    },
  ];

  const combinedBodySections = [];
  const countsByTable = {};
  let totalDomainRows = 0;

  for (const spec of specs) {
    const rawItems = Array.isArray(store[spec.sourceKey]) ? store[spec.sourceKey] : [];
    const seenIds = new Set();
    const insertLines = [];

    for (const rawItem of rawItems) {
      let id;
      let dataObj;
      if (spec.sourceKey === 'tombstones') {
        const norm = normalizeTombstoneEntry(rawItem, generatedAt);
        id = norm.id;
        dataObj = norm.data;
      } else {
        id = String(rawItem?.id || '').replace(/\u0000/g, '').trim();
        dataObj = rawItem;
      }
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const row = buildRow(spec.table, id, dataObj, generatedAt, generatedMs);
      insertLines.push(buildInsertSql(spec.table, row, schemaCols));
    }

    const header = [
      '-- ============================================================================',
      `-- SIGRE Angola — Migração Real: public.${spec.table} (${spec.title})`,
      `-- Origem: data/sigre-network-store.json (${spec.sourceKey})`,
      `-- Registos reais: ${insertLines.length}`,
      `-- Snapshot atualizado em: ${generatedAt}`,
      '-- Idempotente: INSERT ... ON CONFLICT (id) DO UPDATE',
      '-- ============================================================================',
      '',
    ].join('\n');

    const fileSql = `${header}BEGIN;\n\n${insertLines.join('\n')}\n\nCOMMIT;\n`;
    const filePath = path.join(OUT_DIR, spec.file);
    fs.writeFileSync(filePath, fileSql, 'utf8');

    const validation = validateGeneratedSql(fileSql, insertLines.length, spec.file);
    countsByTable[spec.table] = insertLines.length;
    totalDomainRows += insertLines.length;

    const bytes = fs.statSync(filePath).size;
    const MAX_EDITOR_CHUNK_BYTES = 220 * 1024;
    if (bytes > MAX_EDITOR_CHUNK_BYTES && insertLines.length > 1) {
      const baseName = spec.file.replace(/\.sql$/i, '');
      const chunks = [];
      let current = [];
      let currentBytes = 0;
      for (const line of insertLines) {
        const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
        if (current.length > 0 && currentBytes + lineBytes > MAX_EDITOR_CHUNK_BYTES) {
          chunks.push(current);
          current = [];
          currentBytes = 0;
        }
        current.push(line);
        currentBytes += lineBytes;
      }
      if (current.length > 0) chunks.push(current);

      let chunkRowsTotal = 0;
      for (let ci = 0; ci < chunks.length; ci++) {
        const partNum = ci + 1;
        const partFilename = `${baseName}_parte${partNum}.sql`;
        const partLines = chunks[ci];
        const partHeader = [
          '-- ============================================================================',
          `-- SIGRE Angola — ${spec.title} (Parte ${partNum}/${chunks.length})`,
          `-- Tabela: public.${spec.table} | Registos nesta parte: ${partLines.length}`,
          '-- Idempotente: INSERT ... ON CONFLICT (id) DO UPDATE',
          '-- ============================================================================',
          '',
        ].join('\n');
        const partSql = `${partHeader}BEGIN;\n\n${partLines.join('\n')}\n\nCOMMIT;\n`;
        const partPath = path.join(OUT_DIR, partFilename);
        fs.writeFileSync(partPath, partSql, 'utf8');
        const partVal = validateGeneratedSql(partSql, partLines.length, partFilename);
        chunkRowsTotal += partLines.length;
        manifestFiles.push({
          filename: partFilename,
          table: spec.table,
          title: `${spec.title} (Parte ${partNum}/${chunks.length})`,
          rows: partLines.length,
          bytes: fs.statSync(partPath).size,
          jsonbChecked: partVal.jsonbChecked,
          kind: 'data',
        });
      }
      if (chunkRowsTotal !== insertLines.length) {
        throw new Error(`Chunk mismatch em ${spec.table}: ${chunkRowsTotal} vs ${insertLines.length}`);
      }
    } else {
      manifestFiles.push({
        filename: spec.file,
        table: spec.table,
        title: spec.title,
        rows: insertLines.length,
        bytes,
        jsonbChecked: validation.jsonbChecked,
        kind: 'data',
      });
    }

    combinedBodySections.push(
      `-- ----------------------------------------------------------------------------\n` +
      `-- Tabela: public.${spec.table} (${spec.title}) — ${insertLines.length} registo(s)\n` +
      `-- ----------------------------------------------------------------------------\n` +
      insertLines.join('\n')
    );
  }

  // 14: stats/dashboard + system_health failover rows
  const statsData = {
    id: 'dashboard',
    totalSchools: countsByTable.schools || 0,
    totalDirectors: countsByTable.directors || 0,
    totalDmeStaff: countsByTable.dme_staff || 0,
    totalStaff: countsByTable.staff || 0,
    totalTeachers: countsByTable.teachers || 0,
    totalStudents: 0,
    totalUsers: countsByTable.users || 0,
    totalApplications: countsByTable.applications || 0,
    totalQuickRequests: 0,
    totalEfectividade: countsByTable.efectividade || 0,
    totalDeclaracaoServico: countsByTable.declaracao_servico || 0,
    totalGuiasFerias: countsByTable.guias_ferias || 0,
    totalCadastroDocente: countsByTable.cadastro_docente || 0,
    totalChatMessages: countsByTable.chat_messages || 0,
    totalTombstones: countsByTable.tombstones || 0,
    sourceSnapshotUpdatedAt: generatedAt,
    updatedAt: generatedAt,
  };

  const healthPrimaryData = {
    id: 'primary',
    activeBackend: 'supabase',
    firestoreStatus: 'quota_exceeded',
    supabaseStatus: 'online',
    failoverActive: true,
    firestoreQuotaExceeded: true,
    firestore_quota_exceeded: true,
    lastError: 'Cota diária de leituras do servidor Firestore esgotada; migração manual SQL concluída com dados reais do servidor.',
    lastFailoverAt: generatedAt,
    lastMigrationSource: 'server_store_sql_export',
    totalMigratedRecords: totalDomainRows,
    updatedAt: generatedAt,
  };

  const healthPrimaryDbData = {
    ...healthPrimaryData,
    id: 'primary_db',
  };

  const statsInsert = buildInsertSql(
    'stats',
    {
      id: 'dashboard',
      data: statsData,
      sync_source: 'server',
      pending_firestore_sync: false,
      updated_at: generatedAt,
    },
    schemaCols
  );

  const healthPrimaryInsert = buildInsertSql(
    'system_health',
    {
      id: 'primary',
      active_backend: 'supabase',
      firestore_status: 'quota_exceeded',
      supabase_status: 'online',
      failover_active: true,
      firestore_quota_exceeded: true,
      last_error: healthPrimaryData.lastError,
      last_failover_at: generatedAt,
      last_supabase_check: generatedAt,
      pending_sync_count: 0,
      data: healthPrimaryData,
      sync_source: 'supabase',
      pending_firestore_sync: false,
      updated_at: generatedAt,
    },
    schemaCols
  );

  const healthPrimaryDbInsert = buildInsertSql(
    'system_health',
    {
      id: 'primary_db',
      active_backend: 'supabase',
      firestore_status: 'quota_exceeded',
      supabase_status: 'online',
      failover_active: true,
      firestore_quota_exceeded: true,
      last_error: healthPrimaryDbData.lastError,
      last_failover_at: generatedAt,
      last_supabase_check: generatedAt,
      pending_sync_count: 0,
      data: healthPrimaryDbData,
      sync_source: 'supabase',
      pending_firestore_sync: false,
      updated_at: generatedAt,
    },
    schemaCols
  );

  const metaBlockLines = [
    'ALTER TABLE public.system_health ADD COLUMN IF NOT EXISTS firestore_quota_exceeded boolean NOT NULL DEFAULT false;',
    statsInsert,
    healthPrimaryInsert,
    healthPrimaryDbInsert,
  ];

  const metaFileSql = [
    '-- ============================================================================',
    '-- SIGRE Angola — Contadores Reais (stats/dashboard) e Failover (system_health)',
    `-- Total de registos de domínio migrados: ${totalDomainRows}`,
    `-- Snapshot atualizado em: ${generatedAt}`,
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
    ...metaBlockLines,
    '',
    'COMMIT;',
    '',
  ].join('\n');

  const metaPath = path.join(OUT_DIR, '14_stats_e_system_health.sql');
  fs.writeFileSync(metaPath, metaFileSql, 'utf8');
  const metaValidation = validateGeneratedSql(metaFileSql, 3, '14_stats_e_system_health.sql');

  manifestFiles.push({
    filename: '14_stats_e_system_health.sql',
    table: 'stats_e_system_health',
    title: 'Contadores dashboard e failover system_health',
    rows: 3,
    bytes: fs.statSync(metaPath).size,
    jsonbChecked: metaValidation.jsonbChecked,
    kind: 'meta',
  });

  combinedBodySections.push(
    '-- ----------------------------------------------------------------------------\n' +
    '-- Contadores reais (stats/dashboard) e ativação do failover (system_health)\n' +
    '-- ----------------------------------------------------------------------------\n' +
    metaBlockLines.join('\n')
  );

  const combinedSql = [
    '-- ============================================================================',
    '-- SIGRE Angola — MIGRAÇÃO COMPLETA DE DADOS REAIS PARA SUPABASE (PostgreSQL)',
    `-- Origem: data/sigre-network-store.json (snapshot ${generatedAt})`,
    `-- Total de registos reais de domínio: ${totalDomainRows} (+ stats/dashboard + 2 system_health)`,
    '-- Ordem obrigatória:',
    '--   1. Execute primeiro supabase_migration.sql (ou supabase/migrations_sql/00_schema_e_rls.sql)',
    '--   2. Depois execute este ficheiro (ou os ficheiros 01_*.sql até 14_*.sql por ordem)',
    '-- Idempotente: seguro para executar múltiplas vezes sem duplicar registos.',
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
    combinedBodySections.join('\n\n'),
    '',
    'COMMIT;',
    `-- Total confirmado: ${totalDomainRows} registos reais + 1 stats/dashboard + 2 system_health`,
    '',
  ].join('\n');

  fs.writeFileSync(COMBINED_OUT_PATH, combinedSql, 'utf8');
  const combinedValidation = validateGeneratedSql(
    combinedSql,
    totalDomainRows + 3,
    'supabase_dados_reais_completo.sql'
  );

  const manifest = {
    generatedAt,
    totalDomainRows,
    totalStatements: totalDomainRows + 3,
    combinedFile: {
      filename: 'supabase_dados_reais_completo.sql',
      rows: totalDomainRows + 3,
      bytes: fs.statSync(COMBINED_OUT_PATH).size,
      jsonbChecked: combinedValidation.jsonbChecked,
    },
    countsByTable,
    files: manifestFiles,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log('SQL REAL MIGRATION GENERATED & VALIDATED');
  console.log(`Snapshot: ${generatedAt}`);
  console.log(`Total real domain records: ${totalDomainRows}`);
  console.log(`Combined file: supabase_dados_reais_completo.sql (${manifest.combinedFile.bytes} bytes, ${combinedValidation.insertCount} INSERTs, ${combinedValidation.jsonbChecked} JSONB validated)`);
  console.log('Per-file breakdown:');
  for (const f of manifestFiles) {
    console.log(`  ${f.filename}: ${f.rows} rows, ${f.bytes} bytes`);
  }
}

main();
