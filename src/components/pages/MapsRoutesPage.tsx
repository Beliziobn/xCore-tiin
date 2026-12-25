import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Navigation,
  Route,
  Compass,
  Building2,
  Phone,
  Car,
  Bus,
  Footprints,
  ExternalLink,
  Search,
  Layers,
  Info
} from 'lucide-react';
import type { AdminSchool } from '../../types';
import { initialAdminSchools } from '../../data/adminData';

export interface SchoolLocation {
  id: string;
  name: string;
  code: string;
  province: string;
  municipality: string;
  neighborhood: string;
  address: string;
  coordinates: {
    lat: number;
    lng: number;
  };
  level: string;
  studentCount: number;
  teacherCount: number;
  contactPhone: string;
  contactEmail: string;
  directorName: string;
  courses: string[];
  status: 'active' | 'certified' | 'pilot';
}

export interface OriginPreset {
  id: string;
  name: string;
  coords: { lat: number; lng: number };
  description: string;
}

export const ORIGIN_PRESETS: OriginPreset[] = [
  {
    id: 'sede-dme-quessua',
    name: 'Direção Municipal da Educação de Quêssua (Sede)',
    coords: { lat: -9.47214, lng: 16.48391 },
    description: 'Sede da DME de Quêssua, Província de Malanje'
  },
  {
    id: 'centro-malanje',
    name: 'Centro da Cidade de Malanje (Largo da Liberdade)',
    coords: { lat: -9.5432, lng: 16.3456 },
    description: 'Praça Central de Malanje'
  },
  {
    id: 'aeroporto-malanje',
    name: 'Aeroporto de Malanje',
    coords: { lat: -9.5251, lng: 16.3124 },
    description: 'Estrada Nacional EN-230, Malanje'
  },
  {
    id: 'aeroporto-luanda',
    name: 'Aeroporto Internacional 4 de Fevereiro (Luanda)',
    coords: { lat: -8.8583, lng: 13.2312 },
    description: 'Avenida Deolinda Rodrigues, Luanda'
  }
];

export interface RouteCalculationResult {
  distanceKm: number;
  durationMinutes: number;
  durationFormatted: string;
  steps: {
    instruction: string;
    distance: string;
    road: string;
  }[];
  fuelEstimateLiters: number;
  googleMapsUrl: string;
  source: 'google-routes' | 'haversine-estimate';
}

const QUESSUA_DEFAULT_COORDS = { lat: -9.47214, lng: 16.48391 };

function parseCoordinate(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(',', '.');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed !== 0) return parsed;
  }
  return null;
}

function buildSchoolLocations(schools: AdminSchool[]): SchoolLocation[] {
  const sourceList = Array.isArray(schools) && schools.length > 0 ? schools : initialAdminSchools;
  const seenCoordKeys: Record<string, number> = {};

  return sourceList.map((school, index) => {
    const reg = school.registrationData;
    const rawLat = parseCoordinate(reg?.coordenadas?.latitude);
    const rawLng = parseCoordinate(reg?.coordenadas?.longitude);

    let lat = rawLat ?? QUESSUA_DEFAULT_COORDS.lat;
    let lng = rawLng ?? QUESSUA_DEFAULT_COORDS.lng;

    // If multiple registered schools share identical municipal center coordinates,
    // apply a small deterministic radial offset (~180m-900m) so every school pin is individually clickable.
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const collisionIndex = seenCoordKeys[key] || 0;
    seenCoordKeys[key] = collisionIndex + 1;
    if (collisionIndex > 0) {
      const angle = collisionIndex * 2.399963229728653; // Golden angle in radians
      const radius = 0.0018 * Math.sqrt(collisionIndex);
      lat = Number((lat + Math.cos(angle) * radius).toFixed(6));
      lng = Number((lng + Math.sin(angle) * radius).toFixed(6));
    }

    const province = reg?.endereco?.provincia || 'Malanje';
    const municipality = reg?.endereco?.municipio || 'Quêssua';
    const neighborhood = reg?.endereco?.bairro || reg?.endereco?.comuna || 'Quêssua Sede';
    const address =
      [reg?.endereco?.rua, reg?.endereco?.bairro, reg?.endereco?.comuna].filter(Boolean).join(', ') ||
      school.location ||
      `${neighborhood}, Município de ${municipality}, ${province}`;

    const studentCount = Math.max(
      0,
      Number(school.declaredStudentsCount ?? school.studentsCount ?? (school.studentsWithDocs || 0) + (school.studentsWithoutDocs || 0))
    );
    const teacherCount = Math.max(0, Number(school.teachersCount ?? 0));

    const courses: string[] = [];
    if (reg?.oferta) {
      const o = reg.oferta;
      if (o.preEscolar?.activo) courses.push('Pré-Escolar / Iniciação');
      if (o.primario?.activo) courses.push('Ensino Primário (1ª–6ª Classe)');
      if (o.secundario?.ciclo1Geral) courses.push('Iº Ciclo do Secundário (7ª–9ª Classe)');
      if (o.secundario?.ciclo2Geral) courses.push('IIº Ciclo / Puniv (10ª–12ª Classe)');
      if (o.secundario?.ciclo1TecnicoProfissional || o.secundario?.ciclo2TecnicoProfissional) {
        courses.push('Ensino Técnico-Profissional');
      }
      if (o.secundario?.ciclo1AdultosEJA || o.primario?.adultosModulos) {
        courses.push('Alfabetização e EJA');
      }
      if (o.ensinoEspecial?.activo) courses.push('Ensino Especial');
    }
    if (courses.length === 0) {
      courses.push(school.category || 'Ensino Geral');
    }

    return {
      id: school.id || `school-${index + 1}`,
      name: school.name,
      code: school.codigoSIGE || reg?.codigoSIGE || `MLJ-QSS-${String(index + 1).padStart(3, '0')}`,
      province,
      municipality,
      neighborhood,
      address,
      coordinates: { lat, lng },
      level: school.category || courses[0] || 'Ensino Geral',
      studentCount,
      teacherCount,
      contactPhone: school.phone || reg?.contactoTelefonico || reg?.director?.contacto || 'Não registado',
      contactEmail: school.email || reg?.emailDireccao || reg?.director?.email || 'dmedoquessua@gmail.com',
      directorName: school.directorName || reg?.director?.nome || 'Direção em exercício',
      courses,
      status: reg?.situacao?.emPlenoFuncionamento === false ? 'active' : 'certified'
    };
  });
}

export const ANGOLA_SCHOOLS: SchoolLocation[] = buildSchoolLocations(initialAdminSchools);

function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 1.25 * 10) / 10;
}

function formatDurationMinutes(totalMinutes: number): string {
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)} min`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

interface LiveRouteMetrics {
  distanceKm: number;
  durationMinutes: number;
}

/**
 * Handles smooth camera panning to the selected school and modern Routes API (Route.computeRoutes)
 * polyline rendering inside <GoogleMap> with strict loop & Demo Key quota guards.
 */
const MapCameraAndRoutesController: React.FC<{
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode: 'driving' | 'transit' | 'walking';
  onLiveRouteComputed: (metrics: LiveRouteMetrics | null) => void;
}> = ({ originLat, originLng, destLat, destLng, travelMode, onLiveRouteComputed }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<any> } | null>(null);

  // Smoothly pan to destination whenever user picks a different school without locking manual drag
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: destLat, lng: destLng });
  }, [map, destLat, destLng]);

  useEffect(() => {
    if (!map || !routesLib) return;
    const RouteClass = (routesLib as any).Route;
    if (!RouteClass || typeof RouteClass.computeRoutes !== 'function') return;

    const apiTravelMode =
      travelMode === 'walking' ? 'WALKING' : travelMode === 'transit' ? 'TRANSIT' : 'DRIVING';
    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destLat.toFixed(5)},${destLng.toFixed(5)}:${apiTravelMode}`;

    // Skip if same coordinates or already computed/failed for this exact key
    if (
      (Math.abs(originLat - destLat) < 0.0001 && Math.abs(originLng - destLng) < 0.0001) ||
      lastFetchedKeyRef.current === requestKey
    ) {
      return;
    }

    let cancelled = false;

    const clearPolylines = () => {
      polylinesRef.current.forEach((p) => {
        try {
          p.setMap(null);
        } catch {
          // ignore
        }
      });
      polylinesRef.current = [];
    };

    const run = async () => {
      try {
        let promise: Promise<any>;
        if (inFlightRef.current?.key === requestKey) {
          promise = inFlightRef.current.promise;
        } else {
          // Modern Maps JS SDK Routes API (never uses deprecated DirectionsService or blocked CORS fetch)
          promise = RouteClass.computeRoutes({
            origin: { lat: originLat, lng: originLng },
            destination: { lat: destLat, lng: destLng },
            travelMode: apiTravelMode,
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport']
          });
          inFlightRef.current = { key: requestKey, promise };
        }

        const result = await promise;
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;

        const route = result?.routes?.[0];
        clearPolylines();

        if (!route) {
          onLiveRouteComputed(null);
          return;
        }

        if (typeof route.createPolylines === 'function') {
          const created: google.maps.Polyline[] = route.createPolylines({
            polylineOptions: {
              strokeColor: '#f75142',
              strokeOpacity: 0.9,
              strokeWeight: 5
            }
          });
          created.forEach((poly) => poly.setMap(map));
          polylinesRef.current = created;
        }

        if (typeof route.distanceMeters === 'number' && typeof route.durationMillis === 'number') {
          onLiveRouteComputed({
            distanceKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
            durationMinutes: Math.max(1, Math.round(route.durationMillis / 60000))
          });
        } else {
          onLiveRouteComputed(null);
        }
      } catch (err: any) {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        clearPolylines();
        onLiveRouteComputed(null);

        const msg = String(err?.message || err || '');
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('QuotaExceeded') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    };

    run();

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originLat, originLng, destLat, destLng, travelMode, onLiveRouteComputed]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => {
        try {
          p.setMap(null);
        } catch {
          // ignore
        }
      });
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface MapsRoutesPageProps {
  onNavigateHome: () => void;
  onNavigateFAQ?: () => void;
  onNavigateCases?: () => void;
  onNavigateMeetings?: () => void;
  onOpenDemoRequest?: () => void;
  schools?: AdminSchool[];
}

export const MapsRoutesPage: React.FC<MapsRoutesPageProps> = ({
  onNavigateHome,
  onNavigateFAQ,
  onNavigateCases,
  onOpenDemoRequest,
  schools
}) => {
  const schoolLocations = useMemo(
    () => buildSchoolLocations(schools && schools.length > 0 ? schools : initialAdminSchools),
    [schools]
  );

  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(() => schoolLocations[0]?.id || '');
  const [selectedOriginId, setSelectedOriginId] = useState<string>('sede-dme-quessua');
  const [travelMode, setTravelMode] = useState<'driving' | 'transit' | 'walking'>('driving');
  const [selectedNeighborhoodFilter, setSelectedNeighborhoodFilter] = useState<string>('all');
  const [searchSchoolQuery, setSearchSchoolQuery] = useState('');
  const [infoWindowOpen, setInfoWindowOpen] = useState(false);
  const [customOriginCoords, setCustomOriginCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [customOriginLabel, setCustomOriginLabel] = useState<string | null>(null);
  const [isLocatingUser, setIsLocatingUser] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [liveRouteMetrics, setLiveRouteMetrics] = useState<LiveRouteMetrics | null>(null);

  const mapsApiKey = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY || '';

  const selectedSchool = useMemo<SchoolLocation>(() => {
    return (
      schoolLocations.find((s) => s.id === selectedSchoolId) ||
      schoolLocations[0] || {
        id: 'dme-quessua',
        name: 'Direção Municipal da Educação de Quêssua',
        code: 'MLJ-QSS-000',
        province: 'Malanje',
        municipality: 'Quêssua',
        neighborhood: 'Quêssua Sede',
        address: 'Sede Municipal de Quêssua, Malanje',
        coordinates: QUESSUA_DEFAULT_COORDS,
        level: 'Administração Municipal',
        studentCount: 0,
        teacherCount: 0,
        contactPhone: 'Não registado',
        contactEmail: 'dmedoquessua@gmail.com',
        directorName: 'Direção Municipal da Educação',
        courses: ['Rede Escolar de Quêssua'],
        status: 'certified'
      }
    );
  }, [schoolLocations, selectedSchoolId]);

  const neighborhoodOptions = useMemo(() => {
    const unique: Record<string, true> = {};
    schoolLocations.forEach((s) => {
      if (s.neighborhood) unique[s.neighborhood] = true;
    });
    return Object.keys(unique).sort((a, b) => a.localeCompare(b));
  }, [schoolLocations]);

  const filteredSchools = useMemo(() => {
    const q = searchSchoolQuery.trim().toLowerCase();
    return schoolLocations.filter((school) => {
      const matchNeighborhood =
        selectedNeighborhoodFilter === 'all' ||
        school.neighborhood.toLowerCase() === selectedNeighborhoodFilter.toLowerCase();
      const matchSearch =
        !q ||
        school.name.toLowerCase().includes(q) ||
        school.neighborhood.toLowerCase().includes(q) ||
        school.municipality.toLowerCase().includes(q) ||
        school.code.toLowerCase().includes(q) ||
        school.directorName.toLowerCase().includes(q);
      return matchNeighborhood && matchSearch;
    });
  }, [schoolLocations, selectedNeighborhoodFilter, searchSchoolQuery]);

  const currentOrigin = useMemo(() => {
    if (customOriginCoords && customOriginLabel) {
      return {
        name: customOriginLabel,
        coords: customOriginCoords,
        description: 'Coordenadas obtidas via GPS do dispositivo'
      };
    }
    return ORIGIN_PRESETS.find((p) => p.id === selectedOriginId) || ORIGIN_PRESETS[0];
  }, [selectedOriginId, customOriginCoords, customOriginLabel]);

  // Reset live route metrics whenever origin/destination/mode changes
  useEffect(() => {
    setLiveRouteMetrics(null);
  }, [currentOrigin.coords.lat, currentOrigin.coords.lng, selectedSchool.coordinates.lat, selectedSchool.coordinates.lng, travelMode]);

  const calculatedRoute = useMemo<RouteCalculationResult>(() => {
    const originCoords = currentOrigin.coords;
    const destCoords = selectedSchool.coordinates;

    const fallbackKm = calculateDistanceKm(
      originCoords.lat,
      originCoords.lng,
      destCoords.lat,
      destCoords.lng
    );

    const km = liveRouteMetrics ? liveRouteMetrics.distanceKm : fallbackKm;
    const speedKmh = travelMode === 'transit' ? 45 : travelMode === 'walking' ? 4.8 : 65;
    const totalMinutes = liveRouteMetrics
      ? liveRouteMetrics.durationMinutes
      : Math.max(1, Math.round((km / speedKmh) * 60));

    const durationFormatted = formatDurationMinutes(totalMinutes);

    const steps =
      km < 25
        ? [
            {
              instruction: `Partir de ${currentOrigin.name} em direção ao eixo municipal de Quêssua`,
              distance: `${Math.round(km * 0.25 * 10) / 10} km`,
              road: 'Via Municipal de Acesso'
            },
            {
              instruction: `Seguir em direção a ${selectedSchool.neighborhood}`,
              distance: `${Math.round(km * 0.55 * 10) / 10} km`,
              road: 'Estrada Local / Ligação Escolar'
            },
            {
              instruction: `Chegada à instituição ${selectedSchool.name}`,
              distance: `${Math.round(km * 0.2 * 10) / 10} km`,
              road: selectedSchool.address
            }
          ]
        : [
            {
              instruction: `Partida de ${currentOrigin.name} em direção ao corredor rodoviário`,
              distance: '8.5 km',
              road: 'Saída Rodoviária'
            },
            {
              instruction: `Seguir pela Estrada Nacional EN-230 em direção ao Município de ${selectedSchool.municipality}`,
              distance: `${Math.max(5, Math.round((km - 15) * 10) / 10)} km`,
              road: 'Estrada Nacional EN-230'
            },
            {
              instruction: `Aproximação a ${selectedSchool.neighborhood} e acesso à escola ${selectedSchool.name}`,
              distance: '6.5 km',
              road: selectedSchool.address
            }
          ];

    const fuelLiters =
      travelMode === 'walking' ? 0 : Math.round(km * (travelMode === 'transit' ? 0.22 : 0.09) * 10) / 10;
    const modeParam = travelMode === 'transit' ? 'transit' : travelMode === 'walking' ? 'walking' : 'driving';
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${originCoords.lat},${originCoords.lng}&destination=${destCoords.lat},${destCoords.lng}&travelmode=${modeParam}`;

    return {
      distanceKm: km,
      durationMinutes: totalMinutes,
      durationFormatted,
      steps,
      fuelEstimateLiters: fuelLiters,
      googleMapsUrl,
      source: liveRouteMetrics ? 'google-routes' : 'haversine-estimate'
    };
  }, [currentOrigin, selectedSchool, travelMode, liveRouteMetrics]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocalização não suportada no seu navegador.');
      return;
    }
    setIsLocatingUser(true);
    setLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocatingUser(false);
        const { latitude, longitude } = position.coords;
        setCustomOriginCoords({ lat: latitude, lng: longitude });
        setCustomOriginLabel('A Minha Localização GPS Actual');
      },
      () => {
        setIsLocatingUser(false);
        setLocationError('Não foi possível obter o sinal de GPS. A usar os pontos de partida de referência.');
      },
      { timeout: 8000 }
    );
  };

  const handleSelectPresetOrigin = (originId: string) => {
    setSelectedOriginId(originId);
    setCustomOriginCoords(null);
    setCustomOriginLabel(null);
    setLocationError(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 pb-20 pt-24 sm:pt-28">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <button
              onClick={onNavigateHome}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#f75142] transition-colors cursor-pointer mb-2"
            >
              <span>&larr; Voltar à Página Inicial</span>
            </button>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-[#f75142] text-[11px] font-bold uppercase tracking-wider">
                <MapPin className="w-3 h-3" />
                Rede Escolar de Quêssua
              </span>
              <span className="text-xs text-slate-500">
                Mapeamento oficial da Direção Municipal da Educação, Malanje
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight mt-1">
              Mapa de Escolas & Planeador de Rotas
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-50 text-[#232529] border border-slate-200 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-[#f75142]"></span>
              <span>{schoolLocations.length} Escolas Oficiais</span>
            </span>
            {onOpenDemoRequest && (
              <button
                onClick={onOpenDemoRequest}
                className="px-3.5 py-1.5 rounded-lg bg-[#f75142] text-white text-xs font-bold hover:bg-[#f75142] transition-colors cursor-pointer"
              >
                Solicitar Integração
              </button>
            )}
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column */}
          <div className="lg:col-span-5 space-y-6">
            {/* Route Planner */}
            <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-red-50 text-[#f75142] flex items-center justify-center">
                    <Navigation className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Planeador de Rota Pedagógica</h2>
                    <p className="text-[11px] text-slate-500">
                      {calculatedRoute.source === 'google-routes'
                        ? 'Rota calculada via Google Maps Routes API'
                        : 'Estimativa rodoviária até à escola selecionada'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setTravelMode('driving')}
                    title="Viatura / Carro"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      travelMode === 'driving' ? 'bg-white text-[#f75142] shadow-xs font-bold' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Car className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTravelMode('transit')}
                    title="Transporte escolar"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      travelMode === 'transit' ? 'bg-white text-[#f75142] shadow-xs font-bold' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Bus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTravelMode('walking')}
                    title="A Pé"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      travelMode === 'walking' ? 'bg-white text-[#f75142] shadow-xs font-bold' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Footprints className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Origin */}
              <div className="space-y-2 mb-4">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-slate-800 text-white text-[10px] flex items-center justify-center font-bold">
                      A
                    </span>
                    <span>Ponto de Partida (Origem):</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleUseMyLocation}
                    disabled={isLocatingUser}
                    className="text-[11px] font-bold text-[#f75142] hover:text-[#d4382a] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Compass className="w-3 h-3" />
                    <span>{isLocatingUser ? 'A detetar...' : 'Usar GPS Actual'}</span>
                  </button>
                </div>

                {customOriginLabel ? (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-red-50/70 border border-red-200 text-xs">
                    <span className="font-semibold text-slate-800 flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[#f75142]" />
                      {customOriginLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSelectPresetOrigin('sede-dme-quessua')}
                      className="text-[11px] text-[#f75142] font-bold hover:underline cursor-pointer"
                    >
                      Alterar
                    </button>
                  </div>
                ) : (
                  <select
                    value={selectedOriginId}
                    onChange={(e) => handleSelectPresetOrigin(e.target.value)}
                    className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                  >
                    {ORIGIN_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                )}
                {locationError && (
                  <p className="text-[11px] text-[#f75142] font-medium">{locationError}</p>
                )}
              </div>

              {/* Destination */}
              <div className="space-y-2 mb-4">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-full bg-[#f75142] text-white text-[10px] flex items-center justify-center font-bold">
                    B
                  </span>
                  <span>Escola de Destino:</span>
                </label>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs font-bold text-slate-900">{selectedSchool.name}</div>
                  <div className="text-[11px] text-slate-500">{selectedSchool.address}</div>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-600 font-semibold">
                    <span className="px-1.5 py-0.5 rounded bg-slate-200">{selectedSchool.municipality}</span>
                    <span>Código SIGE: {selectedSchool.code}</span>
                  </div>
                </div>
              </div>

              {/* Metrics */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2 bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-xl p-2.5 sm:p-3 mb-4">
                <div className="text-center border-r border-slate-700/60 pr-1 min-w-0">
                  <div className="text-[9px] sm:text-[10px] uppercase font-semibold text-slate-400 truncate">Distância</div>
                  <div className="text-sm sm:text-lg font-bold text-white tabular-nums">{calculatedRoute.distanceKm} km</div>
                </div>
                <div className="text-center border-r border-slate-700/60 px-1 min-w-0">
                  <div className="text-[9px] sm:text-[10px] uppercase font-semibold text-slate-400 truncate">Tempo Est.</div>
                  <div className="text-sm sm:text-lg font-bold text-[#f75142] tabular-nums">
                    {calculatedRoute.durationFormatted}
                  </div>
                </div>
                <div className="text-center pl-1 min-w-0">
                  <div className="text-[9px] sm:text-[10px] uppercase font-semibold text-slate-400 truncate">
                    {travelMode === 'walking' ? 'Passos' : 'Combustível'}
                  </div>
                  <div className="text-sm sm:text-lg font-bold text-slate-300 tabular-nums">
                    {travelMode === 'walking'
                      ? `${Math.round(calculatedRoute.distanceKm * 1320).toLocaleString()} p`
                      : `${calculatedRoute.fuelEstimateLiters} L`}
                  </div>
                </div>
              </div>

              {/* Steps */}
              <div className="space-y-2 mb-4">
                <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Route className="w-3.5 h-3.5 text-[#f75142]" />
                  <span>Itinerário de Acesso</span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-xs text-slate-600 divide-y divide-slate-100">
                  {calculatedRoute.steps.map((step, sIdx) => (
                    <div key={sIdx} className="pt-2 pb-1 flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0 flex items-center justify-center mt-0.5">
                        {sIdx + 1}
                      </span>
                      <div className="flex-1">
                        <p className="font-semibold text-slate-800">{step.instruction}</p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5">
                          <span>Via: {step.road}</span> <span className="font-medium text-slate-600">{step.distance}</span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <a
                href={calculatedRoute.googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-[#f75142] hover:bg-[#d4382a] text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
              >
                <span>Navegar no Google Maps GPS</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Directory List */}
            <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#f75142]" />
                  <span>Escolas Oficiais ({filteredSchools.length})</span>
                </h3>

                <select
                  value={selectedNeighborhoodFilter}
                  onChange={(e) => setSelectedNeighborhoodFilter(e.target.value)}
                  className="text-xs bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 font-semibold focus:outline-none max-w-[160px]"
                >
                  <option value="all">Todas as Localidades</option>
                  {neighborhoodOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative mb-3">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchSchoolQuery}
                  onChange={(e) => setSearchSchoolQuery(e.target.value)}
                  placeholder="Filtrar por escola, código SIGE ou diretor..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-slate-50 focus:outline-none focus:ring-1 focus:ring-[#f75142]"
                />
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {filteredSchools.map((school) => {
                  const isSelected = selectedSchool.id === school.id;
                  return (
                    <div
                      key={school.id}
                      onClick={() => {
                        setSelectedSchoolId(school.id);
                        setInfoWindowOpen(true);
                      }}
                      className={`p-2.5 rounded-xl border text-xs transition-all cursor-pointer flex items-start justify-between gap-2 ${
                        isSelected
                          ? 'border-[#f75142] bg-red-50/50 ring-1 ring-[#f75142]/20'
                          : 'border-slate-100 hover:border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{school.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {school.neighborhood}, {school.municipality}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1.5">
                          <span className="font-mono bg-slate-100 px-1 py-0.5 rounded font-semibold text-slate-600">
                            {school.code}
                          </span> <span className="truncate">{school.directorName}</span>
                        </div>
                      </div>

                      <div className="shrink-0 flex flex-col items-end">
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-50 text-[#232529]">
                          {school.studentCount > 0 ? `${school.studentCount.toLocaleString()} Alunos` : `${school.teacherCount} Doc.`}
                        </span>
                        {isSelected && (
                          <span className="text-[10px] font-bold text-[#f75142] mt-2">
                            Destino Ativo &rarr;
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Real Google Maps Display */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden shadow-sm">
              <div className="p-4 bg-[#F2F2F7] text-[#232529] border-b border-[#232529]/[0.06] flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#f75142] flex items-center justify-center text-white">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold leading-tight">Visualização Geográfica Escolar</h2>
                    <p className="text-[11px] text-slate-300">
                      Município de Quêssua, Província de Malanje, Google Maps Platform
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (schoolLocations[0]) {
                        setSelectedSchoolId(schoolLocations[0].id);
                        setInfoWindowOpen(true);
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-semibold transition-colors cursor-pointer text-slate-200"
                  >
                    Focar Quêssua Sede
                  </button>
                </div>
              </div>

              {/* Map Viewport (Explicit height prevents 0x0 collapse per CF2) */}
              <div className="relative w-full h-[520px] bg-slate-100 overflow-hidden">
                {mapsApiKey ? (
                  <APIProvider apiKey={mapsApiKey} libraries={['routes', 'places']} language="pt" region="AO">
                    <GoogleMap
                      mapId="DEMO_MAP_ID"
                      className="w-full h-full"
                      defaultCenter={selectedSchool.coordinates}
                      defaultZoom={13}
                      gestureHandling="greedy"
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    >
                      <MapCameraAndRoutesController
                        originLat={currentOrigin.coords.lat}
                        originLng={currentOrigin.coords.lng}
                        destLat={selectedSchool.coordinates.lat}
                        destLng={selectedSchool.coordinates.lng}
                        travelMode={travelMode}
                        onLiveRouteComputed={setLiveRouteMetrics}
                      />

                      {/* Origin Marker */}
                      <AdvancedMarker
                        position={currentOrigin.coords}
                        title={`Origem: ${currentOrigin.name}`}
                      >
                        <Pin background="#232529" borderColor="#ffffff" glyphColor="#ffffff" />
                      </AdvancedMarker>

                      {/* Official Quêssua School Markers */}
                      {filteredSchools.map((school) => {
                        const isSelected = selectedSchool.id === school.id;
                        return (
                          <AdvancedMarker
                            key={school.id}
                            position={school.coordinates}
                            title={school.name}
                            onClick={() => {
                              setSelectedSchoolId(school.id);
                              setInfoWindowOpen(true);
                            }}
                          >
                            <Pin
                              background={isSelected ? '#f75142' : '#232529'}
                              borderColor="#ffffff"
                              glyphColor="#ffffff"
                              scale={isSelected ? 1.2 : 0.95}
                            />
                          </AdvancedMarker>
                        );
                      })}

                      {infoWindowOpen && (
                        <InfoWindow
                          position={selectedSchool.coordinates}
                          onCloseClick={() => setInfoWindowOpen(false)}
                        >
                          <div className="p-2 max-w-xs text-slate-800">
                            <h4 className="font-bold text-xs text-slate-900">{selectedSchool.name}</h4>
                            <p className="text-[11px] text-slate-600">{selectedSchool.address}</p>
                            <div className="mt-1 text-[10px] text-slate-500 font-medium">
                              Director(a): {selectedSchool.directorName}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold text-[#232529]">
                                {selectedSchool.studentCount.toLocaleString()} alunos, {selectedSchool.teacherCount} doc.
                              </span>
                              <a
                                href={calculatedRoute.googleMapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-bold text-[#f75142] underline"
                              >
                                Como Chegar &rarr;
                              </a>
                            </div>
                          </div>
                        </InfoWindow>
                      )}
                    </GoogleMap>
                  </APIProvider>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#F2F2F7] text-[#232529]">
                    <MapPin className="w-10 h-10 text-[#f75142] mb-3" />
                    <h3 className="text-base font-bold mb-1">Chave Google Maps não configurada neste ambiente</h3>
                    <p className="text-xs text-slate-300 max-w-md mb-4">
                      Defina a variável <code className="bg-white/10 px-1.5 py-0.5 rounded">VITE_GOOGLE_MAPS_API_KEY</code> nas configurações do projeto (Cloudflare Workers / ambiente local) para ativar o mapa interativo ao vivo.
                    </p>
                    <a
                      href={calculatedRoute.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f75142] text-white font-bold text-xs hover:bg-[#d4382a] transition-colors"
                    >
                      <span>Abrir Rota no Google Maps</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>

              {/* School Details Drawer */}
              <div className="p-5 border-t border-slate-200 bg-white">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-bold font-mono">
                        {selectedSchool.code}
                      </span>
                      <span className="text-xs font-semibold text-[#232529] bg-slate-50 px-2 py-0.5 rounded-full border border-slate-200">
                        Escola Oficial Homologada
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-[#232529] mt-1">{selectedSchool.name}</h3>
                    <p className="text-xs text-slate-500">
                      {selectedSchool.address}, Coordenadas: {selectedSchool.coordinates.lat.toFixed(5)},{' '}
                      {selectedSchool.coordinates.lng.toFixed(5)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    {selectedSchool.contactPhone && selectedSchool.contactPhone !== 'Não registado' && (
                      <a
                        href={`tel:${selectedSchool.contactPhone.replace(/\s+/g, '')}`}
                        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#f75142]" />
                        <span>{selectedSchool.contactPhone}</span>
                      </a>
                    )}
                    <a
                      href={calculatedRoute.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5 text-[#f75142]" />
                      <span>Ver Rota GPS</span>
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <span className="text-slate-400 text-[11px] block">Director(a) Geral:</span>
                    <span className="font-bold text-slate-800">{selectedSchool.directorName}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px] block">Corpo Docente:</span>
                    <span className="font-bold text-slate-800">{selectedSchool.teacherCount} Professores</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px] block">Alunos Matriculados:</span>
                    <span className="font-bold text-slate-800">{selectedSchool.studentCount.toLocaleString()} Alunos</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px] block">Nível de Ensino:</span>
                    <span className="font-bold text-slate-800">{selectedSchool.level}</span>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block mb-1.5">
                    Oferta Educativa & Níveis:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSchool.courses.map((course, cIdx) => (
                      <span
                        key={cIdx}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium"
                      >
                        {course}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                <Info className="w-4 h-4 text-[#f75142]" />
                <span>Dados geográficos sincronizados diretamente com o registo oficial da rede escolar SIGRE.</span>
              </div>
              <div className="flex items-center gap-2">
                {onNavigateFAQ && (
                  <button
                    type="button"
                    onClick={onNavigateFAQ}
                    className="font-bold text-slate-700 hover:text-[#f75142] underline cursor-pointer"
                  >
                    Consultar FAQ
                  </button>
                )}
                {onNavigateCases && (
                  <button
                    type="button"
                    onClick={onNavigateCases}
                    className="font-bold text-slate-700 hover:text-[#f75142] underline cursor-pointer"
                  >
                    Ver Casos de Sucesso
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
