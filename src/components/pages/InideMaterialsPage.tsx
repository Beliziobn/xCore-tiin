import React, { useCallback, useEffect, useState } from 'react';
import type { InideMaterialItem, UserAccount } from '../../types';
import { buildSigreAuthHeaders } from '../../utils/authHeaders';
import { buildSwrKey, getSwrCache, setSwrCache } from '../../utils/swrCache';
import {
  computeCollectionReceiptEtag,
  getTableSyncPolicy,
  invalidateSyncReceipt,
  isSyncReceiptFresh,
  recordSyncReceipt,
} from '../../utils/syncReceiptStore';
import { InideMaterialsPanel } from '../inide/InideMaterialsPanel';

interface InideMaterialsPageProps {
  currentUser: UserAccount | null;
}

const LEGACY_INIDE_LOCAL_PREFIX = 'sigre_inide_materials_v1::';

export const InideMaterialsPage: React.FC<InideMaterialsPageProps> = ({ currentUser }) => {
  const [materials, setMaterials] = useState<InideMaterialItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const roleRaw = String(currentUser?.role || 'professor').toLowerCase();
  const viewerRole: 'admin' | 'diretor' | 'professor' =
    roleRaw === 'admin' ? 'admin' : roleRaw === 'diretor' ? 'diretor' : 'professor';
  const schoolName = String(
    (currentUser as any)?.schoolName || (currentUser as any)?.school || ''
  ).trim();
  const scopeId = schoolName.toLowerCase() || 'global';
  const swrKey = buildSwrKey('inide_materials', { scope: scopeId });
  // Acervo Curricular INIDE fixo: apenas consulta, leitura e download dos documentos oficiais
  const canSupply = false;

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const incomingHeaders: Record<string, string> = {};
      if (init.headers) {
        new Headers(init.headers).forEach((val, key) => {
          incomingHeaders[key] = val;
        });
      }
      if (schoolName && !incomingHeaders['x-sigre-school-name']) {
        incomingHeaders['x-sigre-school-name'] = schoolName;
      }
      const headers = await buildSigreAuthHeaders(incomingHeaders);
      return fetch(url, { ...init, headers });
    },
    [schoolName]
  );

  const fetchMaterials = useCallback(
    async (forceRefresh: boolean = false) => {
      // Remove eventual array pesado legado do localStorage (Regra 1: apenas recibo leve no localStorage)
      try {
        localStorage.removeItem(`${LEGACY_INIDE_LOCAL_PREFIX}${scopeId}`);
      } catch {}

      const policyTtl = getTableSyncPolicy('inide_materials').ttlMs;

      // 1. Pinta imediatamente do IndexedDB/SWR (ZERO reset / ZERO tela vazia, mesmo em forceRefresh!)
      const cached = await getSwrCache<InideMaterialItem[]>(swrKey, policyTtl * 24);
      if (Array.isArray(cached) && cached.length > 0) {
        setMaterials(cached);
        setLoading(false);
        // Classe 1 (Catálogo): no F5 dentro do TTL (60 min) -> 0 requests!
        if (!forceRefresh && isSyncReceiptFresh('inide_materials', scopeId)) {
          return;
        }
      } else if (!forceRefresh) {
        setLoading(true);
      }

      try {
        const qs = schoolName ? `?schoolName=${encodeURIComponent(schoolName)}` : '';
        const resp = await fetch(`/api/inide-materials${qs}`);
        if (resp.ok) {
          const data = await resp.json();
          if (Array.isArray(data?.materials) && data.materials.length > 0) {
            const items = data.materials as InideMaterialItem[];
            setMaterials(items);
            void setSwrCache('inide_materials', swrKey, items);
            const nowIso = new Date().toISOString();
            recordSyncReceipt('inide_materials', {
              scopeId,
              cursorUpdatedAt: nowIso,
              etag: computeCollectionReceiptEtag(items as any[], nowIso),
              count: items.length,
            });
          }
        }
      } catch {
        // Mantém o catálogo oficial em IndexedDB/estático disponível mesmo offline
      } finally {
        setLoading(false);
      }
    },
    [schoolName, scopeId, swrKey]
  );

  useEffect(() => {
    void fetchMaterials(false);
  }, [fetchMaterials]);

  const handleManualRefresh = useCallback(async () => {
    invalidateSyncReceipt('inide_materials', scopeId);
    await fetchMaterials(true);
  }, [fetchMaterials, scopeId]);

  const handleDeleteMaterial = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const resp = await authFetch(`/api/admin/inide-materials/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data?.success) {
          return { ok: false, error: data?.error || 'Sem permissão para remover este documento.' };
        }
        setMaterials((prev) => {
          const next = prev.filter((m) => String(m.id) !== String(id));
          void setSwrCache('inide_materials', swrKey, next);
          const nowIso = new Date().toISOString();
          recordSyncReceipt('inide_materials', {
            scopeId,
            cursorUpdatedAt: nowIso,
            etag: computeCollectionReceiptEtag(next as any[], nowIso),
            count: next.length,
          });
          return next;
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Erro de comunicação ao remover o documento.' };
      }
    },
    [authFetch, scopeId, swrKey]
  );

  return (
    <div id="inide-materials-page" className="min-h-[calc(100dvh-64px)] bg-white w-full overflow-x-clip">
      <InideMaterialsPanel
        materials={materials}
        canSupply={canSupply}
        viewerRole={viewerRole}
        schoolName={schoolName}
        authFetch={authFetch}
        onRefreshMaterials={handleManualRefresh}
        onDeleteMaterial={handleDeleteMaterial}
        isLoading={loading}
      />
    </div>
  );
};

export default InideMaterialsPage;
