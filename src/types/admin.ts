export type DemandKind = 'demanda' | 'edital';

export type DemandStatus = 'aberto' | 'em_curso' | 'concluido' | 'arquivado';

export type DemandPriority = 'normal' | 'alta' | 'urgente';

export type DemandAudience = 'directores' | 'professores' | 'encarregados';

export interface DemandEditalItem {
  id: string;
  referenceCode: string; // ex: EDITAL-2026-4812 ou DEM-2026-1093
  kind: DemandKind;
  title: string;
  description: string;
  status: DemandStatus;
  priority: DemandPriority;
  targetSchoolIds: string[]; // vazio = todas as escolas
  targetSchoolNames: string[]; // vazio = todas as escolas
  targetAudiences: DemandAudience[]; // default: ['directores', 'professores']
  dueDate?: string; // ISO YYYY-MM-DD
  issuedBy: string;
  issuedByRole?: string;
  createdAt: string;
  updatedAt: string;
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
