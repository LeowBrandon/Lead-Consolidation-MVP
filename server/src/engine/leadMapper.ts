import type {
  DuplicateConfidence,
  ExceptionRecord,
  IntakeChannel,
  LeadRecord,
  LeadStatus,
  LeadType,
  NotificationRecord,
  PriorityLevel,
  SystemConfig,
  ValidationIssue,
} from '../../../shared/types.ts';
import { computeAgeing, computeLiveSla } from './sla.ts';

export interface LeadDbRow {
  id: number;
  lead_id: string;
  lead_name: string;
  company: string;
  normalized_company: string;
  contact_name: string;
  email: string;
  normalized_email: string;
  email_domain: string;
  phone: string;
  normalized_phone: string;
  country_region: string;
  industry: string;
  product_interest: string;
  lead_type: string;
  priority: string;
  lead_source: string;
  intake_channel: string;
  lead_description: string;
  assigned_owner_id: string | null;
  assigned_owner_name: string | null;
  team: string | null;
  assignment_date: string | null;
  assigned_by: string | null;
  backup_owner_id: string | null;
  backup_owner_name: string | null;
  status: string;
  created_at: string;
  sla_target_hours: number;
  sla_due_at: string | null;
  first_response_at: string | null;
  completion_at: string | null;
  sla_status: string;
  escalation_level: number;
  duplicate_flag: number;
  duplicate_confidence: string;
  duplicate_of_lead_id: string | null;
  duplicate_match_reason: string | null;
  false_positive_flag: number;
  exception_flag: number;
  validation_status: string;
  validation_errors: string;
  updated_at: string;
  created_by: string;
  modified_by: string;
}

export function hydrateLead(row: LeadDbRow, config: SystemConfig, now = new Date()): LeadRecord {
  const { ageing_hours, ageing_category } = computeAgeing(row.created_at, now);
  const status = row.status as LeadStatus;
  const { sla_status, sla_remaining_business_hours } = computeLiveSla(
    {
      status,
      sla_due_at: row.sla_due_at,
      first_response_at: row.first_response_at,
      completion_at: row.completion_at,
      created_at: row.created_at,
    },
    config,
    now,
  );

  let parsedErrors: ValidationIssue[] = [];
  try {
    parsedErrors = JSON.parse(row.validation_errors || '[]');
  } catch {
    parsedErrors = [];
  }

  return {
    id: row.id,
    lead_id: row.lead_id,
    lead_name: row.lead_name,
    company: row.company,
    normalized_company: row.normalized_company,
    contact_name: row.contact_name,
    email: row.email,
    normalized_email: row.normalized_email,
    email_domain: row.email_domain,
    phone: row.phone,
    normalized_phone: row.normalized_phone,
    country_region: row.country_region,
    industry: row.industry,
    product_interest: row.product_interest,
    lead_type: row.lead_type as LeadType,
    priority: row.priority as PriorityLevel,
    lead_source: row.lead_source,
    intake_channel: row.intake_channel as IntakeChannel,
    lead_description: row.lead_description,
    assigned_owner_id: row.assigned_owner_id,
    assigned_owner_name: row.assigned_owner_name,
    team: row.team,
    assignment_date: row.assignment_date,
    assigned_by: row.assigned_by,
    backup_owner_id: row.backup_owner_id,
    backup_owner_name: row.backup_owner_name,
    status,
    created_at: row.created_at,
    sla_target_hours: row.sla_target_hours,
    sla_due_at: row.sla_due_at,
    first_response_at: row.first_response_at,
    completion_at: row.completion_at,
    ageing_hours,
    ageing_category,
    sla_status,
    sla_remaining_business_hours,
    escalation_level: row.escalation_level,
    duplicate_flag: Boolean(row.duplicate_flag),
    duplicate_confidence: row.duplicate_confidence as DuplicateConfidence,
    duplicate_of_lead_id: row.duplicate_of_lead_id,
    duplicate_match_reason: row.duplicate_match_reason,
    false_positive_flag: Boolean(row.false_positive_flag),
    exception_flag: Boolean(row.exception_flag),
    validation_status: row.validation_status as LeadRecord['validation_status'],
    validation_errors: parsedErrors,
    updated_at: row.updated_at,
    created_by: row.created_by,
    modified_by: row.modified_by,
  };
}

export function hydrateNotification(row: Record<string, unknown>): NotificationRecord {
  let channels: string[] = ['In-App'];
  try {
    channels = JSON.parse(String(row.channels ?? '["In-App"]'));
  } catch {
    channels = ['In-App'];
  }
  return {
    id: Number(row.id),
    lead_id: (row.lead_id as string | null) ?? null,
    recipient_id: String(row.recipient_id),
    recipient_name: String(row.recipient_name),
    recipient_role: String(row.recipient_role),
    type: row.type as NotificationRecord['type'],
    title: String(row.title),
    message: String(row.message),
    sla_due_at: (row.sla_due_at as string | null) ?? null,
    channels,
    is_read: Boolean(row.is_read),
    created_at: String(row.created_at),
  };
}

export function hydrateException(row: Record<string, unknown>): ExceptionRecord {
  return {
    id: Number(row.id),
    exception_id: String(row.exception_id),
    lead_id: String(row.lead_id),
    lead_name: row.lead_name ? String(row.lead_name) : undefined,
    company: row.company ? String(row.company) : undefined,
    exception_type: row.exception_type as ExceptionRecord['exception_type'],
    severity: row.severity as ExceptionRecord['severity'],
    owner_id: (row.owner_id as string | null) ?? null,
    owner_name: String(row.owner_name),
    created_at: String(row.created_at),
    status: row.status as ExceptionRecord['status'],
    resolution: (row.resolution as string | null) ?? null,
    resolved_at: (row.resolved_at as string | null) ?? null,
    details: (row.details as string | null) ?? null,
  };
}
