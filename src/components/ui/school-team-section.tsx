"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { SigreIcon } from "./SigreIcon";
import { acquireModalBodyScrollLock } from "./SigrePrimitives";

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

  const activeMembers = useMemo(() => {
    return members !== undefined ? members : defaultSchoolMembers;
  }, [members]);

  const rows = useMemo(() => {
    const first = activeMembers.filter((_, i) => i % 3 === 0);
    const second = activeMembers.filter((_, i) => i % 3 === 1);
    const third = activeMembers.filter((_, i) => i % 3 === 2);
    return [first, second, third].filter((row) => row.length > 0);
  }, [activeMembers]);

  useEffect(() => {
    if (!selected) return;
    const releaseLock = acquireModalBodyScrollLock();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      releaseLock();
      window.removeEventListener("keydown", handleKey);
    };
  }, [selected]);

  const handleSelect = (member: SchoolMember) => {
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
        >
          <motion.button
            type="button"
            aria-label="Fechar perfil"
            className="absolute inset-0 cursor-default bg-[#232529]/35 backdrop-blur-xs border-0"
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
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="profile-modal relative z-10 w-full max-w-[400px] max-h-[90dvh] overflow-y-auto bg-white rounded-[28px] p-7 text-left shadow-[0_20px_48px_rgba(35,37,41,0.16)] border-0"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="close-btn absolute top-4 right-4 w-9 h-9 rounded-full border-0 bg-[#F2F2F7] text-[#6E6E73] hover:bg-[#E8E8ED] hover:text-[#232529] flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Fechar"
            >
              <SigreIcon name="close" size={18} />
            </button>

            <div className="flex items-center gap-4 mb-5 pr-8">
              <div className="w-16 h-16 rounded-full overflow-hidden border-0 bg-[#F2F2F7] shrink-0">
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
              <span className="inline-flex items-center text-xs font-medium py-1 px-3 rounded-full bg-[#F2F2F7] text-[#232529]">
                {selected.schoolName || "Rede Municipal de Quêssua"}
              </span>
              {(selected.subject || selected.department) && (
                <span className="inline-flex items-center text-xs font-medium py-1 px-3 rounded-full bg-[#f75142]/10 text-[#f75142]">
                  {selected.subject || selected.department}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-[#F2F2F7] rounded-[20px] p-4 mb-5 border-0">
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

            {(selected.email || selected.phone) && (
              <div className="space-y-2 mb-5 text-xs text-[#383B42]">
                {selected.email && (
                  <a
                    href={`mailto:${selected.email}`}
                    className="block hover:text-[#232529] transition-colors truncate"
                  >
                    {selected.email}
                  </a>
                )}
                {selected.phone && (
                  <a
                    href={`tel:${selected.phone.replace(/\s+/g, "")}`}
                    className="block hover:text-[#232529] transition-colors tabular-nums"
                  >
                    {selected.phone}
                  </a>
                )}
              </div>
            )}

            {selected.email && (
              <button
                type="button"
                onClick={() => {
                  window.location.href = `mailto:${selected.email}`;
                }}
                className="w-full bg-[#f75142] hover:brightness-95 text-white border-0 rounded-full py-3 text-sm font-semibold cursor-pointer transition-all active:scale-[0.97]"
              >
                Contactar Docente
              </button>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return (
    <section
      id="equipa"
      className="relative w-full overflow-x-clip overflow-y-visible bg-transparent py-10 pb-14 text-[#232529]"
    >
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="mx-auto mb-6 max-w-7xl px-4 sm:px-6 lg:px-8 text-left flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#232529] sm:text-2xl m-0">
            {title}
          </h2>
        </div>

        <span className="inline-flex items-center rounded-full bg-white shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] px-3.5 py-1 text-xs font-medium text-[#6E6E73] tabular-nums">
          {activeMembers.length} {activeMembers.length === 1 ? "docente" : "docentes"}
        </span>
      </motion.div>

      <div className="relative w-full">
        {rows.length === 0 ? (
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2 text-left">
            <div className="rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] bg-white p-8 flex items-center gap-4">
              <div className="w-11 h-11 rounded-full bg-[#F2F2F7] text-[#6E6E73] flex items-center justify-center shrink-0">
                <SigreIcon name="groups" size={22} />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#232529] m-0">
                  Nenhum professor registado no momento
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative z-10 overflow-hidden py-3 rounded-[24px]">
              <div
                className="pointer-events-none absolute inset-y-0 left-0 w-8 sm:w-14 z-20"
                style={{ background: "linear-gradient(to right, #F2F2F7 0%, rgba(242,242,247,0) 100%)" }}
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute inset-y-0 right-0 w-8 sm:w-14 z-20"
                style={{ background: "linear-gradient(to left, #F2F2F7 0%, rgba(242,242,247,0) 100%)" }}
                aria-hidden="true"
              />
              <div className="flex flex-col gap-4">
              {rows.map((row, rowIndex) => (
                <motion.div
                  key={rowIndex}
                  className="flex min-w-max items-center gap-3.5 py-1 sm:gap-4"
                  animate={{
                    x: rowIndex % 2 === 0 ? ["0%", "-50%"] : ["-50%", "0%"],
                  }}
                  transition={{
                    duration: 40 + rowIndex * 4,
                    repeat: Infinity,
                    ease: "linear",
                  }}
                >
                  {[...row, ...row].map((member, index) => {
                    const colIndex = index % row.length;
                    const staggerOrder = colIndex * 3 + rowIndex;
                    const cardDelay = Math.min(staggerOrder * 0.05 + 0.08, 0.7);

                    return (
                      <MemberCapsule
                        key={`${member.id}-${rowIndex}-${index}`}
                        id={`member-capsule-${member.id}-${rowIndex}-${index}`}
                        member={member}
                        delay={cardDelay}
                        onClick={() => handleSelect(member)}
                      />
                    );
                  })}
                </motion.div>
              ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Modal View (Portaled) */}
      {typeof document !== "undefined" && document.body
        ? createPortal(memberModalNode, document.body)
        : memberModalNode}
    </section>
  );
}

interface MemberCapsuleProps {
  member: SchoolMember;
  onClick: () => void;
  id?: string;
  delay?: number;
  key?: React.Key;
}

function MemberCapsule({
  member,
  onClick,
  id,
  delay = 0,
}: MemberCapsuleProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.button
      id={id}
      type="button"
      onClick={onClick}
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
      whileInView={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.05 }}
      transition={{
        duration: shouldReduceMotion ? 0.2 : 0.4,
        delay: shouldReduceMotion ? 0 : delay,
        ease: [0.22, 1, 0.36, 1],
      }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      className="group flex shrink-0 items-center gap-3 rounded-full border-0 bg-white p-2 pr-6 text-left shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] transition-all duration-200 hover:shadow-[var(--shadow-soft-hover)] sm:gap-3.5 sm:pr-7 cursor-pointer"
    >
      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border-0 bg-[#F2F2F7] sm:h-14 sm:w-14">
        <MemberImage
          src={member.photo}
          alt={member.name}
          name={member.name}
          className="h-full w-full object-cover object-top"
        />
      </div>

      <span className="flex min-w-0 flex-col leading-tight">
        <span className="max-w-[210px] truncate text-sm font-semibold text-[#232529] group-hover:text-[#f75142] transition-colors">
          {member.name}
        </span>
        <span className="mt-0.5 max-w-[210px] truncate text-xs font-medium text-[#f75142]">
          {member.subject || member.role}
        </span>
        {member.schoolName && (
          <span className="mt-0.5 max-w-[210px] truncate text-[11px] text-[#6E6E73]">
            {member.schoolName}
          </span>
        )}
      </span>
    </motion.button>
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
  const [imgSrc] = useState<string>(src || "");
  const [hasError, setHasError] = useState(false);

  const initials = useMemo(() => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return (name.slice(0, 2) || "EQ").toUpperCase();
  }, [name]);

  const handleError = () => {
    setHasError(true);
  };

  if (hasError || !imgSrc) {
    return (
      <div className={`flex items-center justify-center bg-[#f75142]/10 text-[#f75142] font-semibold text-sm ${className}`}>
        <span>{initials}</span>
      </div>
    );
  }

  return (
    <img
      src={imgSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={handleError}
      className={className}
    />
  );
}
