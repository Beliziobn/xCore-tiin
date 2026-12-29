import React, { useCallback, useEffect, useState } from 'react';
import type { InideMaterialItem, UserAccount } from '../../types';
import { buildSigreAuthHeaders } from '../../utils/authHeaders';
import { InideMaterialsPanel } from '../inide/InideMaterialsPanel';

interface InideMaterialsPageProps {
  currentUser: UserAccount | null;
}

export const InideMaterialsPage: React.FC<InideMaterialsPageProps> = ({ currentUser }) => {
  const [materials, setMaterials] = useState<InideMaterialItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const roleRaw = String(currentUser?.role || 'professor').toLowerCase();
  const viewerRole: 'admin' | 'diretor' | 'professor' =
    roleRaw === 'admin' ? 'admin' : roleRaw === 'diretor' ? 'diretor' : 'professor';
  const schoolName = String(
    (currentUser as any)?.schoolName || (currentUser as any)?.school || ''
  ).trim();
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

  const fetchMaterials = useCallback(async () => {
    try {
      const qs = schoolName ? `?schoolName=${encodeURIComponent(schoolName)}` : '';
      const resp = await fetch(`/api/inide-materials${qs}`, {
        headers: schoolName ? { 'x-sigre-school-name': schoolName } : undefined,
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.materials) && data.materials.length > 0) {
          setMaterials(data.materials);
        }
      }
    } catch {
      // Mantém o catálogo oficial estático disponível mesmo offline
    } finally {
      setLoading(false);
    }
  }, [schoolName]);

  useEffect(() => {
    void fetchMaterials();
  }, [fetchMaterials]);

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
        return { ok: true };
      } catch {
        return { ok: false, error: 'Erro de comunicação ao remover o documento.' };
      }
    },
    [authFetch]
  );

  return (
    <div id="inide-materials-page" className="min-h-[calc(100dvh-64px)] bg-white w-full overflow-x-clip">
      <InideMaterialsPanel
        materials={materials}
        canSupply={canSupply}
        viewerRole={viewerRole}
        schoolName={schoolName}
        authFetch={authFetch}
        onRefreshMaterials={fetchMaterials}
        onDeleteMaterial={handleDeleteMaterial}
        isLoading={loading}
      />
    </div>
  );
};

export default InideMaterialsPage;
