import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DemandAudience, DemandEditalItem, DemandKind, DemandPriority, DemandStatus } from '../../../types/admin';
import { AdminDemandsTab } from '../../admin/AdminPeopleAndDemandsTabs';
import { buildDemandsAuthHeaders } from '../../admin/adminUi';

interface AdminAnnouncementsPageProps {
  onOpenGetStarted?: () => void;
  isLoggedIn?: boolean;
  onNavigateToGrades?: () => void;
  onNavigateToMatriculas?: () => void;
  showToast?: (message: string) => void;
  availableSchools?: Array<{ id: string; name: string }>;
  currentUserEmail?: string;
  currentUserName?: string;
  currentUserRole?: string;
}

export const AdminAnnouncementsPage: React.FC<AdminAnnouncementsPageProps> = ({
  showToast,
  availableSchools,
  currentUserEmail,
  currentUserName,
  currentUserRole = 'admin',
}) => {
  const [demands, setDemands] = useState<DemandEditalItem[]>([]);
  const [fallbackSchools, setFallbackSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (Array.isArray(availableSchools) && availableSchools.length > 0) return;
    fetch('/api/public/portal-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.units)) {
          setFallbackSchools(data.units.map((u: any) => ({ id: String(u.id), name: String(u.name) })));
        }
      })
      .catch(() => {});
  }, [availableSchools]);

  const schools = useMemo(() => {
    const source =
      Array.isArray(availableSchools) && availableSchools.length > 0
        ? availableSchools
        : fallbackSchools;
    return source
      .filter((s) => s && s.name)
      .map((s) => ({ id: String(s.id || s.name), name: String(s.name).trim() }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-AO'));
  }, [availableSchools, fallbackSchools]);

  const getHeaders = useCallback(async () => {
    let token: string | undefined;
    try {
      const { auth } = await import('../../../firebase');
      if (auth?.currentUser) {
        token = await auth.currentUser.getIdToken();
      }
    } catch {
      // fallback dev headers when auth is unavailable
    }
    return buildDemandsAuthHeaders({
      email: currentUserEmail,
      role: currentUserRole,
      token,
    });
  }, [currentUserEmail, currentUserRole]);

  const fetchDemands = useCallback(async () => {
    setIsLoading(true);
    try {
      const headers = await getHeaders();
      const resp = await fetch('/api/demands', { headers });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data?.items)) {
        setDemands(data.items);
      }
    } catch {
      // keep existing state on transient offline error
    } finally {
      setIsLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    void fetchDemands();
  }, [fetchDemands]);

  const handleCreateDemand = async (payload: {
    kind: DemandKind;
    title: string;
    description: string;
    priority: DemandPriority;
    targetSchoolIds: string[];
    targetSchoolNames: string[];
    targetAudiences: DemandAudience[];
    dueDate?: string;
    issuedBy?: string;
  }) => {
    try {
      const headers = await getHeaders();
      const resp = await fetch('/api/admin/demands', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.item) {
        return { ok: false, error: data?.error || 'Não foi possível publicar o anúncio.' };
      }
      setDemands((prev) => [data.item, ...prev]);
      showToast?.(`Publicado ${data.item.referenceCode}`);
      return { ok: true, item: data.item };
    } catch {
      return { ok: false, error: 'Erro de comunicação ao publicar o anúncio.' };
    }
  };

  const handleUpdateDemandStatus = async (id: string, status: DemandStatus) => {
    try {
      const headers = await getHeaders();
      const resp = await fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.item) {
        return { ok: false, error: data?.error || 'Não foi possível actualizar o estado.' };
      }
      setDemands((prev) => prev.map((item) => (item.id === id ? data.item : item)));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Erro de comunicação ao actualizar o estado.' };
    }
  };

  const handleDeleteDemand = async (id: string) => {
    try {
      const headers = await getHeaders();
      const resp = await fetch(`/api/admin/demands/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return { ok: false, error: data?.error || 'Não foi possível eliminar o anúncio.' };
      }
      setDemands((prev) => prev.filter((item) => item.id !== id));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Erro de comunicação ao eliminar o anúncio.' };
    }
  };

  return (
    <div id="admin-announcements-page" className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
      <AdminDemandsTab
        demands={demands}
        schools={schools}
        isLoading={isLoading}
        issuedBy={currentUserName || currentUserEmail || 'Dr. Manuel Augusto Quissanga'}
        onCreateDemand={handleCreateDemand}
        onUpdateDemandStatus={handleUpdateDemandStatus}
        onDeleteDemand={handleDeleteDemand}
      />
    </div>
  );
};
