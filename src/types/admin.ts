export type DemandKind = 'demanda' | 'edital';

export type DemandStatus = 'aberto' | 'em_curso' | 'concluido' | 'arquivado';

export type DemandPriority = 'normal' | 'alta' | 'urgente';

export type DemandAudience = 'directores' | 'professores' | 'encarregados';

export interface AnnouncementSchoolReceipt {
  schoolKey: string;
  schoolId?: string;
  schoolName: string;
  status: 'em_curso' | 'concluido';
  updatedByEmail?: string;
  updatedByName?: string;
  updatedAt: string;
}

export interface DemandEditalItem {
  id: string;
  referenceCode: string; // ex: EDITAL-2026-4812 ou DEM-2026-1093
  kind: DemandKind;
  demandType?: 'geral' | 'notas' | 'matriculas';
  title: string;
  description: string;
  headline?: string;
  status: DemandStatus;
  priority: DemandPriority;
  targetSchoolIds: string[]; // vazio = todas as escolas
  targetSchoolNames: string[]; // vazio = todas as escolas
  targetAudiences: DemandAudience[]; // default: ['directores', 'professores']
  dueDate?: string; // ISO YYYY-MM-DD
  expirationDate?: string; // ISO date-time string para bloqueio automático de prazos
  publishToBroadcast?: boolean;
  schoolReceipts?: Record<string, AnnouncementSchoolReceipt>;
  ctaText?: string;
  badgeText?: string;
  issuedBy: string;
  issuedByRole?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  _updatedAt?: number;
}

export interface PublicPortalSchoolUnit {
  id: string;
  name: string;
  municipality: string;
  province: string;
  directorName?: string;
  location?: string;
}

export interface PublicPortalConfig {
  allowPublicQuickServices: boolean;
  enableEfectividade: boolean;
  enableServico: boolean;
  defaultIssuePlace: string;
  declarationPrefix: string;
  units: PublicPortalSchoolUnit[];
}

export type QuickDeclarationServiceType = 'efectividade' | 'servico';

export interface PublicDeclarationPayload {
  serviceType: QuickDeclarationServiceType;
  fullName: string;
  genderTitle: 'Senhor' | 'Senhora';
  phone: string;
  email?: string;
  fatherName?: string;
  motherName?: string;
  birthDate?: string;
  maritalStatus?: string;
  naturalidade?: string;
  birthProvince?: string;
  biNumber: string;
  biIssueDate?: string;
  agentNumber?: string;
  profession?: string;
  professionalCategory?: string;
  placementProvince?: string;
  degree?: string;
  sector?: string;
  placementMunicipality?: string;
  placementSchool: string;
  bank?: string;
  bankAccount?: string;
  netSalary?: string;
  purpose: string;
  issuePlace: string;
  issueDate: string;
  observations?: string;
}

export interface PublicDeclarationItem extends PublicDeclarationPayload {
  id: string;
  protocolCode: string;
  status: 'recebida' | 'em_analise' | 'emitida' | 'rejeitada';
  createdAt: string;
  updatedAt: string;
}
