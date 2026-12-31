import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { DemandEditalItem, DemandStatus } from '../../types/admin';
import { SchoolAnnouncementsReadingRoom } from '../admin/SchoolAnnouncementsReadingRoom';
import { buildDemandsAuthHeaders } from '../admin/adminUi';
import {
  fetchDemandsWithShield,
  getCachedDemandsList,
  invalidateDemandsCache,
  setCachedDemandsList,
} from '../../utils/dbCommunicationShield';

export interface SchoolAnnouncementsPageProps {
  viewerRole: 'diretor' | 'professor';
  schoolId?: string;
  schoolName?: string;
  userEmail?: string;
  teacherId?: string;
  showToast?: (message: string) => void;
}

export const SchoolAnnouncementsPage: React.FC<SchoolAnnouncementsPageProps> = ({
  viewerRole,
  schoolId,
  schoolName,
  userEmail,
  teacherId,
  showToast,
}) => {
  const scopeKey = useMemo(
    () => `school:${viewerRole}:${schoolId || schoolName || 'all'}:${(userEmail || '').toLowerCase()}`,
    [viewerRole, schoolId, schoolName, userEmail]
  );
  const initialCache = useMemo(() => getCachedDemandsList<DemandEditalItem>(scopeKey), [scopeKey]);
  const [demands, setDemands] = useState<DemandEditalItem[]>(() =>
    initialCache.hit ? initialCache.items : []
  );
  const [loading, setLoading] = useState(() => !initialCache.hit);

  const getHeaders = useCallback(async () => {
    let token: string | undefined;
    try {
      const { auth } = await import('../../firebase');
      if (auth?.currentUser && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        token = await auth.currentUser.getIdToken();
      }
    } catch {
      // dev fallback headers
    }
    return buildDemandsAuthHeaders({
      email: userEmail,
      role: viewerRole,
      schoolId,
      schoolName,
      token,
    });
  }, [userEmail, viewerRole, schoolId, schoolName]);

  const fetchDemands = useCallback(async (force: boolean = false) => {
    const cached = getCachedDemandsList<DemandEditalItem>(scopeKey);
    if (cached.hit && cached.items.length > 0) {
      setDemands(cached.items);
      setLoading(false);
      if (!force && cached.fresh) return;
    } else {
      setLoading(true);
    }
    try {
      const items = await fetchDemandsWithShield<DemandEditalItem>(
        scopeKey,
        async () => {
          const headers = await getHeaders();
          const resp = await fetch('/api/demands', { headers });
          if (!resp.ok) return null;
          const data = await resp.json();
          return Array.isArray(data?.items) ? data.items : null;
        },
        { force }
      );
      if (Array.isArray(items)) {
        setDemands(items);
      }
    } catch {
      // keep existing state offline
    } finally {
      setLoading(false);
    }
  }, [scopeKey, getHeaders]);

  useEffect(() => {
    void fetchDemands(false);
  }, [fetchDemands]);

  const handleUpdateStatus = async (id: string, status: DemandStatus) => {
    try {
      const headers = await getHeaders();
      const resp = await fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.item) {
        showToast?.(data?.error || 'Não foi possível actualizar o estado.');
        return { ok: false, error: data?.error };
      }
      setDemands((prev) => {
        const next = prev.map((item) => (item.id === id ? data.item : item));
        invalidateDemandsCache();
        setCachedDemandsList(scopeKey, next);
        return next;
      });
      showToast?.('Estado de cumprimento actualizado.');
      return { ok: true };
    } catch {
      showToast?.('Erro de comunicação ao actualizar estado.');
      return { ok: false, error: 'Erro de comunicação.' };
    }
  };

  if (loading && demands.length === 0) {
    return (
      <div className="w-full min-h-[60vh] flex items-center justify-center gap-2 text-sm text-[#6E6E73]">
        <Loader2 className="w-4 h-4 animate-spin text-[#f75142]" />
        <span>A carregar comunicados...</span>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
      <SchoolAnnouncementsReadingRoom
        demands={demands}
        viewerRole={viewerRole}
        schoolName={schoolName}
        teacherId={teacherId}
        onUpdateStatus={viewerRole === 'diretor' ? handleUpdateStatus : undefined}
      />
    </div>
  );
};
