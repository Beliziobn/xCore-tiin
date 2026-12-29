import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { DemandEditalItem, DemandStatus } from '../../types/admin';
import { SchoolAnnouncementsReadingRoom } from '../admin/SchoolAnnouncementsReadingRoom';
import { buildDemandsAuthHeaders } from '../admin/adminUi';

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
  const [demands, setDemands] = useState<DemandEditalItem[]>([]);
  const [loading, setLoading] = useState(true);

  const getHeaders = useCallback(async () => {
    let token: string | undefined;
    try {
      const { auth } = await import('../../firebase');
      if (auth?.currentUser) {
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

  const fetchDemands = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getHeaders();
      const resp = await fetch('/api/demands', { headers });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data?.items)) {
        setDemands(data.items);
      }
    } catch {
      // keep existing state offline
    } finally {
      setLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    void fetchDemands();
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
      setDemands((prev) => prev.map((item) => (item.id === id ? data.item : item)));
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
