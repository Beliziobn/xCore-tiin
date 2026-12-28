"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Phone } from "lucide-react";
import { SigreIcon } from "./SigreIcon";
import { acquireModalBodyScrollLock } from "./SigrePrimitives";
import { useModalStackEntry } from "../../utils/modalStack";
import { ContactActionSheet } from "../mobile-native";

export interface SchoolMember {
  id: string;
  name: string;
  role: string;
  photo: string;
  department?: string;
  subject?: string;
  bio?: string;
  profileUrl?: string;
  email?: string;
  phone?: string;
  secondaryPhone?: string;
  schoolName?: string;
  room?: string;
  gradeClass?: string;
  turma?: string;
  presenceRate?: number;
  location?: string;
}

export interface SchoolTeamSectionProps {
  members?: SchoolMember[];
  title?: string;
  subtitle?: string;
  onSelectMember?: (member: SchoolMember) => void;
}

export const TEAM_IMAGE_FALLBACKS: Record<string, string> = {};

export const defaultSchoolMembers: SchoolMember[] = [];

export default function SchoolTeamSection({
  members = defaultSchoolMembers,
  title = "Professores Registados na Rede",
  onSelectMember,
}: SchoolTeamSectionProps) {
  const [selected, setSelected] = useState<SchoolMember | null>(null);
  const [contactMember, setContactMember] = useState<SchoolMember | null>(null);

  const activeMembers = useMemo(() => {
    return members !== undefined ? members : defaultSchoolMembers;
  }, [members]);

  // Keep selected member synchronized when live members data updates (e.g. new photo or contact info)
  useEffect(() => {
    if (!selected) return;
    const latest = activeMembers.find((m) => m.id === selected.id);
    if (latest && latest !== selected) {
      setSelected(latest);
    }
  }, [activeMembers, selected]);

  // Showcase up to 24 cards in the marquee so mobile devices don't animate 150+ duplicated nodes,
  // while keeping the real total count badge intact above.
  const rows = useMemo(() => {
    const showcase = activeMembers.slice(0, 24);
    const first = showcase.filter((_, i) => i % 3 === 0);
    const second = showcase.filter((_, i) => i % 3 === 1);
    const third = showcase.filter((_, i) => i % 3 === 2);
    return [first, second, third].filter((row) => row.length > 0);
  }, [activeMembers]);

  const { zIndex: modalStackZ } = useModalStackEntry({
    isOpen: Boolean(selected),
    onClose: () => {
      setContactMember(null);
      setSelected(null);
    },
    baseZIndex: 110,
  });

  useEffect(() => {
    if (!selected) return;
    const releaseLock = acquireModalBodyScrollLock();
    return () => {
      releaseLock();
    };
  }, [selected]);

  const handleSelect = (member: SchoolMember) => {
    setContactMember(null);
    setSelected(member);
    if (onSelectMember) {
      onSelectMember(member);
    }
  };

  const memberModalNode = (
    <AnimatePresence>
      {selected && (
        <div
          data-modal-shell="true"
          data-no-sheet="true"
          className="fixed inset-0 z-[110] flex items-center justify-center p-4"
          style={{ zIndex: modalStackZ }}
        >
          <motion.button
            type="button"
            aria-label="Fechar perfil"
            className="absolute inset-0 cursor-default bg-[#232529]/35 border-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelected(null)}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Perfil de ${selected.name}`}
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="profile-modal relative z-10 w-full max-w-[400px] max-h-[90dvh] overflow-y-auto bg-white rounded-[28px] p-7 text-left shadow-[0_20px_48px_rgba(35,37,41,0.16)] border-0"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="close-btn absolute top-4 right-4 w-9 h-9 rounded-full border-0 bg-[#F3F5F8] text-[#6E6E73] hover:bg-[#E8E8ED] hover:text-[#232529] flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Fechar"
            >
              <SigreIcon name="close" size={18} />
            </button>

            <div className="flex items-center gap-4 mb-5 pr-8">
              <div className="w-16 h-16 rounded-full overflow-hidden border border-[#E1E3E8] bg-[#F3F5F8] shrink-0">
                <MemberImage
                  src={selected.photo}
                  alt={selected.name}
                  name={selected.name}
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-[#232529] leading-snug truncate">
                  {selected.name}
                </h2>
                <p className="text-xs text-[#6E6E73] mt-0.5 truncate">
                  {selected.role}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-5">
              <span className="inline-flex items-center text-xs font-medium py-1 px-3 rounded-full bg-[#F3F5F8] text-[#232529]">
                {selected.schoolName || "Rede Municipal de Quêssua"}
              </span>
              {(selected.subject || selected.department) && (
                <span className="inline-flex items-center text-xs font-medium py-1 px-3 rounded-full bg-[#E05A4F]/10 text-[#E05A4F]">
                  {selected.subject || selected.department}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-[#F3F5F8] rounded-[20px] p-4 mb-5 border-0">
              <div>
                <span className="text-[11px] text-[#6E6E73] block">Assiduidade</span>
                <span className="text-sm font-semibold text-[#232529] tabular-nums">
                  {selected.presenceRate !== undefined ? `${selected.presenceRate}%` : "Sem registo"}
                </span>
              </div>
              {selected.gradeClass && (
                <div>
                  <span className="text-[11px] text-[#6E6E73] block">Classe</span>
                  <span className="text-sm font-semibold text-[#232529]">
                    {selected.gradeClass}
                  </span>
                </div>
              )}
              {selected.turma && (
                <div>
                  <span className="text-[11px] text-[#6E6E73] block">Turma</span>
                  <span className="text-sm font-semibold text-[#232529]">
                    {selected.turma}
                  </span>
                </div>
              )}
            </div>

            {selected.bio && (
              <p className="text-xs text-[#383B42] leading-relaxed mb-5">
                {selected.bio}
              </p>
            )}

            {(selected.email || selected.phone || selected.secondaryPhone) && (
              <div className="space-y-2 mb-5 text-xs text-[#383B42]">
                {selected.phone && (
                  <button
                    type="button"
                    onClick={() => setContactMember(selected)}
                    className="block w-full text-left hover:text-[#232529] transition-colors tabular-nums cursor-pointer"
                  >
                    {selected.phone}
                  </button>
                )}
                {selected.secondaryPhone && (
                  <button
                    type="button"
                    onClick={() => setContactMember(selected)}
                    className="block w-full text-left hover:text-[#232529] transition-colors tabular-nums cursor-pointer"
                  >
                    {selected.secondaryPhone}
                  </button>
                )}
                {selected.email && (
                  <button
                    type="button"
                    onClick={() => setContactMember(selected)}
                    className="block w-full text-left hover:text-[#232529] transition-colors truncate cursor-pointer"
                  >
                    {selected.email}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              id="school-team-contact-teacher-btn"
              onClick={() => setContactMember(selected)}
              className="w-full bg-[#E05A4F] hover:brightness-95 text-white border-0 rounded-full py-3 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.97]"
            >
              <Phone className="w-4 h-4" strokeWidth={2.2} />
              <span>Contactar Docente</span>
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return (
    <section
      id="equipa"
      className="relative w-full overflow-x-clip overflow-y-visible bg-[#FFFFFF] py-6 md:py-10 pb-24 md:pb-14 text-[#1F1F1F]"
    >
      <div className="mx-auto mb-4 md:mb-6 max-w-7xl px-4 sm:px-6 lg:px-8 text-left flex items-center justify-between gap-3">
        <h2 className="text-[17px] md:text-xl font-semibold tracking-[-0.015em] text-[#1F1F1F] sm:text-2xl m-0 truncate">
          {title}
        </h2>

        <span className="inline-flex items-center rounded-full bg-[#F3F5F8] border border-[#E1E3E8] px-3 py-1 text-[12px] font-medium text-[#5F6368] tabular-nums shrink-0">
          {activeMembers.length} {activeMembers.length === 1 ? "docente" : "docentes"}
        </span>
      </div>

      <div className="relative w-full">
        {rows.length === 0 ? (
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2 text-left">
            <div className="rounded-[20px] border border-[#E1E3E8] bg-[#F3F5F8] p-5 md:p-7 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-[#FFFFFF] text-[#5F6368] flex items-center justify-center shrink-0">
                <SigreIcon name="groups" size={22} />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1F1F1F] m-0">
                  Nenhum professor registado no momento
                </p>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile (< 768px): compact horizontal peek carousel */}
            <div className="md:hidden flex overflow-x-auto snap-x snap-mandatory gap-3 px-4 pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {activeMembers.slice(0, 24).map((member, index) => (
                <button
                  key={`mobile-peek-${member.id}-${index}`}
                  type="button"
                  onClick={() => handleSelect(member)}
                  className="snap-start shrink-0 w-[68vw] max-w-[236px] rounded-[16px] bg-[#F3F5F8] border border-[#E1E3E8] p-3.5 text-left flex items-center gap-3 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <div className="relative w-12 h-12 shrink-0 overflow-hidden rounded-full bg-[#FFFFFF]">
                    <MemberImage
                      src={member.photo}
                      alt={member.name}
                      name={member.name}
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-[14px] font-semibold text-[#1F1F1F]">
                      {member.name}
                    </span>
                    <span className="mt-0.5 truncate text-[12px] font-medium text-[#E05A4F]">
                      {member.subject || member.role}
                    </span>
                    {member.schoolName && (
                      <span className="mt-0.5 truncate text-[12px] text-[#5F6368]">
                        {member.schoolName}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>

            {/* Desktop (>= 768px): smooth marquee showcase */}
            <div className="hidden md:block mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="relative z-10 overflow-hidden py-3 rounded-[24px]">
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 w-14 z-20"
                  style={{ background: "linear-gradient(to right, #FFFFFF 0%, rgba(255,255,255,0) 100%)" }}
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-14 z-20"
                  style={{ background: "linear-gradient(to left, #FFFFFF 0%, rgba(255,255,255,0) 100%)" }}
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-4">
                  {rows.map((row, rowIndex) => (
                    <React.Fragment key={rowIndex}>
                      <MarqueeRow
                        row={row}
                        rowIndex={rowIndex}
                        onSelect={handleSelect}
                      />
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Interactive Modal View (Portaled) */}
      {typeof document !== "undefined" && document.body
        ? createPortal(memberModalNode, document.body)
        : memberModalNode}

      <ContactActionSheet
        isOpen={Boolean(contactMember)}
        onClose={() => setContactMember(null)}
        name={contactMember?.name || "Docente"}
        subtitle={
          contactMember
            ? [contactMember.subject || contactMember.role, contactMember.schoolName]
                .filter(Boolean)
                .join(" · ") || undefined
            : undefined
        }
        phone={contactMember?.phone}
        secondaryPhone={contactMember?.secondaryPhone}
        email={contactMember?.email}
        zIndexClass="z-[150]"
      />
    </section>
  );
}

function MarqueeRow({
  row,
  rowIndex,
  onSelect,
}: {
  row: SchoolMember[];
  rowIndex: number;
  onSelect: (member: SchoolMember) => void;
}) {
  const shouldReduceMotion = useReducedMotion();
  const displayItems = shouldReduceMotion ? row : [...row, ...row];

  if (shouldReduceMotion) {
    return (
      <div className="flex min-w-max items-center gap-3.5 py-1 sm:gap-4">
        {displayItems.map((member, index) => (
          <MemberCapsule
            key={`${member.id}-${rowIndex}-${index}`}
            id={`member-capsule-${member.id}-${rowIndex}-${index}`}
            member={member}
            onClick={() => onSelect(member)}
          />
        ))}
      </div>
    );
  }

  return (
    <motion.div
      className="flex min-w-max items-center gap-3.5 py-1 sm:gap-4 will-change-transform"
      animate={{
        x: rowIndex % 2 === 0 ? ["0%", "-50%"] : ["-50%", "0%"],
      }}
      transition={{
        duration: 40 + rowIndex * 4,
        repeat: Infinity,
        ease: "linear",
      }}
    >
      {displayItems.map((member, index) => (
        <MemberCapsule
          key={`${member.id}-${rowIndex}-${index}`}
          id={`member-capsule-${member.id}-${rowIndex}-${index}`}
          member={member}
          onClick={() => onSelect(member)}
        />
      ))}
    </motion.div>
  );
}

interface MemberCapsuleProps {
  member: SchoolMember;
  onClick: () => void;
  id?: string;
  key?: React.Key;
}

function MemberCapsule({
  member,
  onClick,
  id,
}: MemberCapsuleProps) {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className="group flex shrink-0 items-center gap-3 rounded-full border border-[#E1E3E8] bg-[#F3F5F8] hover:bg-[#EAECEF] p-2 pr-6 text-left transition-colors duration-150 active:scale-[0.98] sm:gap-3.5 sm:pr-7 cursor-pointer"
    >
      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#FFFFFF] sm:h-14 sm:w-14">
        <MemberImage
          src={member.photo}
          alt={member.name}
          name={member.name}
          className="h-full w-full object-cover object-top"
        />
      </div>

      <span className="flex min-w-0 flex-col leading-tight">
        <span className="max-w-[210px] truncate text-sm font-semibold text-[#1F1F1F] group-hover:text-[#E05A4F] transition-colors">
          {member.name}
        </span>
        <span className="mt-0.5 max-w-[210px] truncate text-xs font-medium text-[#E05A4F]">
          {member.subject || member.role}
        </span>
        {member.schoolName && (
          <span className="mt-0.5 max-w-[210px] truncate text-[12px] text-[#5F6368]">
            {member.schoolName}
          </span>
        )}
      </span>
    </button>
  );
}

function MemberImage({
  src,
  alt,
  name,
  className,
}: {
  src: string;
  alt: string;
  name: string;
  className?: string;
}) {
  const normalizedSrc = typeof src === "string" ? src.trim() : "";
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [normalizedSrc]);

  const initials = useMemo(() => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return (name.slice(0, 2) || "EQ").toUpperCase();
  }, [name]);

  const handleError = () => {
    setHasError(true);
  };

  if (hasError || !normalizedSrc) {
    return (
      <div className={`flex items-center justify-center bg-[#E05A4F]/10 text-[#E05A4F] font-semibold text-sm ${className || ""}`}>
        <span>{initials}</span>
      </div>
    );
  }

  const isExternalHttp = /^https?:\/\//i.test(normalizedSrc);

  return (
    <img
      src={normalizedSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy={isExternalHttp ? "no-referrer" : undefined}
      onError={handleError}
      className={className}
    />
  );
}
