import React, { useState, useMemo, useEffect } from 'react';
import { Search, Plus, Filter, Home, Layers, Calendar, Users, ChevronDown, CheckCircle2 } from 'lucide-react';
import { Hero } from '../../Hero';
import { directorRoomsData as initialRooms } from '../../../data/directorData';
import { DirectorRegistrationModal } from './DirectorRegistrationModal';
import type { DirectorRoom } from '../../../types';
import { StatCardItem } from '../../StatCardItem';
import { saveRoomToFirestore } from '../../../utils/firestoreSync';
import { areSameCanonicalSchool } from '../../../utils/schoolMatcher';

interface DirectorRoomsPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  schoolName?: string;
  schoolId?: string;
}

export const DirectorRoomsPage: React.FC<DirectorRoomsPageProps> = ({
  onOpenGetStarted,
  isLoggedIn,
  schoolName = '',
  schoolId = '',
}) => {
  const [rooms, setRooms] = useState<DirectorRoom[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_director_rooms');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return initialRooms;
  });
  const [selectedRoomId, setSelectedRoomId] = useState<string>(rooms[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    const handleSync = () => {
      try {
        const saved = localStorage.getItem('ucore_director_rooms');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setRooms(parsed);
        }
      } catch {}
    };
    window.addEventListener('sigre-data-synced', handleSync);
    return () => window.removeEventListener('sigre-data-synced', handleSync);
  }, []);

  // Filtered rooms (inclusive for legacy rooms without schoolName so valid records are never hidden)
  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      const rAny = r as any;
      if (schoolName && rAny?.schoolName) {
        const sameById = Boolean(schoolId && rAny?.schoolId && rAny.schoolId === schoolId);
        const sameByName = areSameCanonicalSchool({ name: rAny.schoolName }, { name: schoolName });
        if (!sameById && !sameByName) return false;
      }

      const matchesSearch =
        r.roomNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.classes.some((c) => c.toLowerCase().includes(searchQuery.toLowerCase())) ||
        r.teachers.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesType = typeFilter === 'all' || r.type === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [rooms, searchQuery, typeFilter, schoolName, schoolId]);

  const currentRoom =
    rooms.find((r) => r.id === selectedRoomId) || filteredRooms[0] || rooms[0] || null;

  const handleCreateSuccess = (newRoom: any) => {
    const resolvedRoomNum =
      newRoom.room ||
      (newRoom.name?.startsWith('Sala') ? newRoom.name : `Sala ${newRoom.name || '01'}`);
    const turmaLabel = newRoom.turma
      ? `${newRoom.gradeClass || ''} — ${newRoom.turma} (${newRoom.period || 'Manhã'})`.trim()
      : '';

    setRooms((prev) => {
      const existingIdx = prev.findIndex(
        (r) => r.roomNumber.trim().toLowerCase() === resolvedRoomNum.trim().toLowerCase()
      );
      let next: DirectorRoom[];
      if (existingIdx >= 0) {
        const existing = prev[existingIdx];
        const nextTurmas = turmaLabel && !existing.turmas.includes(turmaLabel)
          ? [...existing.turmas, turmaLabel]
          : existing.turmas;
        const nextClasses =
          newRoom.gradeClass && !existing.classes.includes(newRoom.gradeClass)
            ? [...existing.classes, newRoom.gradeClass]
            : existing.classes;
        const updatedRoom: DirectorRoom = {
          ...existing,
          ...(schoolName ? { schoolName } : {}),
          ...(schoolId ? { schoolId } : {}),
          name: newRoom.name || existing.name,
          turmas: nextTurmas,
          turmasCount: nextTurmas.length,
          classes: nextClasses,
          capacity: newRoom.studentCount || existing.capacity || 45,
          type: newRoom.type || existing.type,
        } as DirectorRoom;
        next = [...prev];
        next[existingIdx] = updatedRoom;
        setSelectedRoomId(updatedRoom.id);
      } else {
        const formatted: DirectorRoom = {
          id: newRoom.id || `room-${Date.now()}`,
          ...(schoolName ? { schoolName } : {}),
          ...(schoolId ? { schoolId } : {}),
          roomNumber: resolvedRoomNum,
          name: newRoom.name || `Sala de Aula ${newRoom.gradeClass || ''}`.trim(),
          turmasCount: turmaLabel ? 1 : 0,
          turmas: turmaLabel ? [turmaLabel] : [],
          period: newRoom.period === 'Tarde' ? 'Tarde' : newRoom.period === 'Noite' ? 'Noite' : 'Manhã / Tarde',
          classes: newRoom.gradeClass ? [newRoom.gradeClass] : [],
          teachers: [],
          capacity: newRoom.studentCount || 45,
          currentStudents: 0,
          status: 'Ativa',
          type: newRoom.type || 'Regular',
        } as DirectorRoom;
        next = [formatted, ...prev];
        setSelectedRoomId(formatted.id);
        saveRoomToFirestore(formatted).catch((err) =>
          console.error('[DirectorRoomsPage] Erro ao gravar sala no Supabase:', err)
        );
      }
      if (existingIdx >= 0 && next[existingIdx]) {
        saveRoomToFirestore(next[existingIdx]).catch((err) =>
          console.error('[DirectorRoomsPage] Erro ao atualizar sala no Supabase:', err)
        );
      }
      try {
        localStorage.setItem('ucore_director_rooms', JSON.stringify(next));
        localStorage.setItem('sigre_director_rooms', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <div id="director-rooms-page" className="w-full min-h-screen bg-[#F2F2F7]">
      {/* Hero: "Minhas Salas" matching 15.png */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Minhas Salas"
        customSubtitle=""
      />

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Filter Bar matching 15.png: Filtro: Salas v, Search, Cadastrar button */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-2xs">
          {/* Left: Filtro Dropdown */}
          <div className="relative">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="w-full md:w-auto min-h-[42px] inline-flex items-center justify-between md:justify-start gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Filter className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                <span className="truncate">
                  Filtro: {typeFilter === 'all' ? 'Salas' : typeFilter}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-full md:w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setTypeFilter('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Todas as Salas ({rooms.length})
                </button>
                <button
                  onClick={() => {
                    setTypeFilter('Regular');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Salas Regulares de Aula
                </button>
                <button
                  onClick={() => {
                    setTypeFilter('Laboratório');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Laboratórios
                </button>
                <button
                  onClick={() => {
                    setTypeFilter('Recursos Multifuncionais (AEE)');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Recursos Multifuncionais (AEE)
                </button>
                <button
                  onClick={() => {
                    setTypeFilter('Biblioteca');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Biblioteca & Informática
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 md:max-w-lg relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Pesquisar por número da sala, classe, turno ou professor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[42px] pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/20 outline-none text-xs text-slate-800 placeholder:text-slate-400 transition-all bg-white"
            />
          </div>

          {/* Right: Cadastrar Button */}
          <button
            id="btn-cadastrar-sala"
            onClick={() => setIsModalOpen(true)}
            className="w-full md:w-auto min-h-[42px] bg-[#f75142] hover:bg-[#f75142] text-white font-bold text-xs uppercase tracking-wider px-6 py-2.5 rounded-xl transition-all duration-200 cursor-pointer shadow-sm hover:shadow active:scale-95 flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>Cadastrar</span>
          </button>
        </div>

        {/* Room selector chips */}
        <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
            Salas Cadastradas:
          </span>
          {filteredRooms.map((r) => (
            <button
              key={r.id}
              onClick={() => setSelectedRoomId(r.id)}
              className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 border ${
                currentRoom?.id === r.id
                  ? 'bg-[#f75142] text-white border-[#232529]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>{r.roomNumber}</span>
              <span className="text-[10px] opacity-75 font-normal">({r.type.slice(0, 7)})</span>
            </button>
          ))}
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-5 mb-8 items-stretch">
          <StatCardItem
            id="dr-card-salas"
            size="sm"
            card={{
              id: 'salas',
              title: currentRoom?.roomNumber || 'Salas',
              value: String(rooms.length),
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dr-card-turmas"
            size="sm"
            card={{
              id: 'turmas',
              title: 'N.º Turmas',
              value: String(currentRoom?.turmasCount || 0),
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dr-card-capacidade"
            size="sm"
            card={{
              id: 'capacidade',
              title: 'Capacidade',
              value: String(currentRoom?.capacity || 0),
              isClickable: true,
              actionText: 'Ver',
            }}
            onSelect={() => {
              document.getElementById('room-specs-section')?.scrollIntoView({ behavior: 'smooth' });
            }}
          />
          <StatCardItem
            id="dr-card-periodo"
            size="sm"
            card={{
              id: 'periodo',
              title: 'Período',
              value: currentRoom ? currentRoom.period?.split(' ')[0] || '---' : '---',
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dr-card-professores"
            size="sm"
            card={{
              id: 'professores',
              title: 'Professores',
              value: String(currentRoom?.teachers?.length || 0),
              isClickable: false,
            }}
          />
        </div>

        {/* Detailed Room Specifications Panel */}
        <div id="room-specs-section" className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-6 shadow-2xs">
          {currentRoom ? (
            <>
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {currentRoom.roomNumber}, {currentRoom.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {currentRoom.type}, <span className="text-[#232529] font-semibold">{currentRoom.status || 'Ativa'}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 text-xs text-slate-600">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Turmas Atendidas</span>
                  {currentRoom.turmas?.length > 0 ? (
                    <ul className="space-y-1 font-semibold text-slate-800">
                      {currentRoom.turmas.map((t, idx) => (
                        <li key={idx} className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                          <span>{t}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-400">Nenhuma turma</p>
                  )}
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Ocupação</span>
                  <p className="font-semibold text-slate-800 tabular-nums">
                    {currentRoom.currentStudents}/{currentRoom.capacity} lugares ({currentRoom.capacity > 0 ? Math.round((currentRoom.currentStudents / currentRoom.capacity) * 100) : 0}%)
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="text-center py-8 text-slate-500">
              <Home className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="font-bold text-slate-700 text-sm">Nenhuma sala registada</p>
              <p className="text-xs text-slate-500 mt-1">
                Nenhuma sala adicionada.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Registration Modal */}
      <DirectorRegistrationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        entityType="salas"
        onSuccess={handleCreateSuccess}
      />
    </div>
  );
};
