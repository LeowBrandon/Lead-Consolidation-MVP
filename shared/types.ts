/**
 * Shared domain model, controlled vocabularies, RBAC permissions, and API contracts
 * for the Lead Consolidation MVP.
 */

export const LEAD_STATUSES = [
  'New',
  'Validation Failed',
  'Duplicate Review',
  'Assigned',
  'In Progress',
  'Waiting for Customer',
  'Qualified',
  'Converted',
  'Closed',
  'Rejected',
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const ACTIVE_OPEN_STATUSES: readonly LeadStatus[] = [
  'New',
  'Validation Failed',
  'Duplicate Review',
  'Assigned',
  'In Progress',
  'Waiting for Customer',
  'Qualified',
];

export const TERMINAL_STATUSES: readonly LeadStatus[] = ['Converted', 'Closed', 'Rejected'];

export const SLA_STATUSES = ['On Track', 'Approaching SLA', 'Breached', 'Met', 'Paused'] as const;
export type SlaStatus = (typeof SLA_STATUSES)[number];

export const AGEING_CATEGORIES = ['< 1 day', '1–2 days', '3–5 days', '> 5 days'] as const;
export type AgeingCategory = (typeof AGEING_CATEGORIES)[number];

export const INTAKE_CHANNELS = ['Web Form', 'Email', 'API / CRM'] as const;
export type IntakeChannel = (typeof INTAKE_CHANNELS)[number];

export const APPROVED_COUNTRIES = [
  'Malaysia',
  'Singapore',
  'Indonesia',
  'Thailand',
  'Vietnam',
  'Philippines',
  'APAC Regional',
] as const;
export type CountryRegion = (typeof APPROVED_COUNTRIES)[number];

export const APPROVED_INDUSTRIES = [
  'Financial Services',
  'Healthcare',
  'Manufacturing',
  'Retail & E-Commerce',
  'Technology',
  'Energy & Utilities',
  'Logistics & Supply Chain',
  'Telecommunications',
  'Public Sector',
  'Professional Services',
] as const;
export type Industry = (typeof APPROVED_INDUSTRIES)[number];

export const APPROVED_PRODUCTS = [
  'Cloud',
  'Security',
  'Data',
  'AI & Analytics',
  'ERP / Enterprise Suite',
  'Managed Services',
] as const;
export type ProductInterest = (typeof APPROVED_PRODUCTS)[number];

export const APPROVED_LEAD_SOURCES = [
  'Web Form',
  'Microsoft Form',
  'Inbound Email',
  'CRM Sync',
  'API Integration',
  'Partner Referral',
  'Trade Event',
  'Structured File Import',
] as const;
export type LeadSource = (typeof APPROVED_LEAD_SOURCES)[number];

export const LEAD_TYPES = ['Enterprise', 'SME', 'Government'] as const;
export type LeadType = (typeof LEAD_TYPES)[number];

export const PRIORITY_LEVELS = ['Critical', 'High', 'Normal', 'Low'] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

export const DUPLICATE_CONFIDENCES = ['None', 'Low', 'Medium', 'High'] as const;
export type DuplicateConfidence = (typeof DUPLICATE_CONFIDENCES)[number];

export const DUPLICATE_ACTIONS = [
  'Merge / Link',
  'Keep as New',
  'Reject',
  'Mark as False Positive',
] as const;
export type DuplicateAction = (typeof DUPLICATE_ACTIONS)[number];

export const EXCEPTION_TYPES = [
  'Missing mandatory information',
  'Invalid data',
  'Possible duplicate',
  'No owner available',
  'Assignment failure',
  'SLA approaching',
  'SLA breach',
  'Integration failure',
] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export const EXCEPTION_SEVERITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export type ExceptionSeverity = (typeof EXCEPTION_SEVERITIES)[number];

export const EXCEPTION_STATUSES = ['Open', 'In Review', 'Escalated', 'Resolved'] as const;
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];

export const USER_ROLES = [
  'Lead User',
  'Lead Reviewer',
  'Team Lead',
  'Management',
  'Administrator',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export type Permission =
  | 'lead:create'
  | 'lead:view_assigned'
  | 'lead:view_team'
  | 'lead:view_all'
  | 'lead:update_assigned'
  | 'lead:update_any'
  | 'lead:reassign'
  | 'validation:review'
  | 'duplicate:review'
  | 'exception:view'
  | 'exception:resolve'
  | 'escalation:manage'
  | 'dashboard:operational'
  | 'dashboard:management'
  | 'audit:view'
  | 'admin:manage';

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  'Lead User': [
    'lead:create',
    'lead:view_assigned',
    'lead:update_assigned',
    'exception:view',
    'dashboard:operational',
  ],
  'Lead Reviewer': [
    'lead:create',
    'lead:view_all',
    'lead:update_any',
    'validation:review',
    'duplicate:review',
    'exception:view',
    'exception:resolve',
    'dashboard:operational',
    'audit:view',
  ],
  'Team Lead': [
    'lead:create',
    'lead:view_team',
    'lead:view_all',
    'lead:update_any',
    'lead:reassign',
    'validation:review',
    'duplicate:review',
    'exception:view',
    'exception:resolve',
    'escalation:manage',
    'dashboard:operational',
    'dashboard:management',
    'audit:view',
  ],
  Management: [
    'lead:view_all',
    'exception:view',
    'dashboard:operational',
    'dashboard:management',
    'audit:view',
  ],
  Administrator: [
    'lead:create',
    'lead:view_assigned',
    'lead:view_team',
    'lead:view_all',
    'lead:update_assigned',
    'lead:update_any',
    'lead:reassign',
    'validation:review',
    'duplicate:review',
    'exception:view',
    'exception:resolve',
    'escalation:manage',
    'dashboard:operational',
    'dashboard:management',
    'audit:view',
    'admin:manage',
  ],
};

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  team: string;
  region: string;
  specialty: string;
  is_available: boolean;
  max_capacity: number;
  active_leads?: number;
  last_assigned_at: string | null;
}

export interface ValidationIssue {
  field: string;
  category: 'Completeness' | 'Format' | 'Data Consistency' | 'Business Rule';
  message: string;
}

export interface LeadRecord {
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
  lead_type: LeadType;
  priority: PriorityLevel;
  lead_source: string;
  intake_channel: IntakeChannel;
  lead_description: string;

  // Ownership
  assigned_owner_id: string | null;
  assigned_owner_name: string | null;
  team: string | null;
  assignment_date: string | null;
  assigned_by: string | null;
  backup_owner_id: string | null;
  backup_owner_name: string | null;

  // Status
  status: LeadStatus;

  // SLA
  created_at: string;
  sla_target_hours: number;
  sla_due_at: string | null;
  first_response_at: string | null;
  completion_at: string | null;
  ageing_hours: number;
  ageing_category: AgeingCategory;
  sla_status: SlaStatus;
  sla_remaining_business_hours: number;
  escalation_level: number;

  // Control Fields
  duplicate_flag: boolean;
  duplicate_confidence: DuplicateConfidence;
  duplicate_of_lead_id: string | null;
  duplicate_match_reason: string | null;
  false_positive_flag: boolean;
  exception_flag: boolean;
  validation_status: 'Passed' | 'Failed' | 'Revalidated';
  validation_errors: ValidationIssue[];
  updated_at: string;
  created_by: string;
  modified_by: string;
}

export interface ExceptionRecord {
  id: number;
  exception_id: string;
  lead_id: string;
  lead_name?: string;
  company?: string;
  exception_type: ExceptionType;
  severity: ExceptionSeverity;
  owner_id: string | null;
  owner_name: string;
  created_at: string;
  status: ExceptionStatus;
  resolution: string | null;
  resolved_at: string | null;
  details: string | null;
}

export interface AuditLogRecord {
  id: number;
  lead_id: string | null;
  actor: string;
  actor_role: string;
  action: string;
  details: string;
  created_at: string;
}

export interface NotificationRecord {
  id: number;
  lead_id: string | null;
  recipient_id: string;
  recipient_name: string;
  recipient_role: string;
  type:
    | 'New Lead'
    | 'Approaching SLA'
    | 'SLA Breached'
    | 'Escalation'
    | 'Validation Failed'
    | 'Duplicate Review'
    | 'Assignment Failure';
  title: string;
  message: string;
  sla_due_at: string | null;
  channels: string[];
  is_read: boolean;
  created_at: string;
}

export interface IntakeRecord {
  id: number;
  intake_id: string;
  lead_id: string | null;
  channel: IntakeChannel;
  idempotency_key: string | null;
  raw_payload: string;
  status: string;
  processing_ms: number;
  created_at: string;
}

export interface AssignmentRule {
  id: number;
  rule_name: string;
  rule_type: 'Region' | 'Product' | 'Lead Type';
  match_value: string;
  target_team: string;
  priority_order: number;
  is_active: boolean;
}

export interface SystemConfig {
  sla_default_business_hours: number;
  sla_approaching_threshold_hours: number;
  sla_escalation_overdue_hours: number;
  business_hour_start: number;
  business_hour_end: number;
  load_balancing_strategy: 'workload_round_robin' | 'round_robin' | 'priority_weighted';
}

export interface PipelineStepTrace {
  step: string;
  status: 'passed' | 'flagged' | 'failed' | 'skipped';
  detail: string;
  durationMs: number;
}

export interface IntakeResult {
  intake_id: string;
  lead: LeadRecord;
  pipeline: PipelineStepTrace[];
  total_ms: number;
  exceptions_created: ExceptionRecord[];
  notifications_sent: NotificationRecord[];
  matched_lead?: LeadRecord | null;
}

export interface OperationalSummary {
  myNewLeads: number;
  myOverdueLeads: number;
  approachingSla: number;
  duplicateReviews: number;
  openExceptions: number;
  completedLeads: number;
  totalVisible: number;
}

export interface ManagementAnalytics {
  kpis: {
    totalLeads: number;
    newLeads: number;
    assignedLeads: number;
    openLeads: number;
    convertedLeads: number;
    slaCompliancePct: number;
    overdueLeads: number;
    duplicateRatePct: number;
  };
  volumeBySource: Array<{ label: string; channel: string; count: number; pct: number }>;
  volumeByOwner: Array<{
    ownerId: string;
    ownerName: string;
    team: string;
    active: number;
    converted: number;
    overdue: number;
    total: number;
    capacity: number;
  }>;
  leadAgeing: Array<{ category: AgeingCategory; count: number }>;
  slaPerformance: Array<{ status: 'On Track' | 'Approaching SLA' | 'Breached'; count: number; pct: number }>;
  statusFunnel: Array<{ stage: string; count: number; conversionPct: number }>;
  exceptionAnalysis: Array<{ type: string; open: number; resolved: number; total: number }>;
}

export interface DuplicatePair {
  newLead: LeadRecord;
  existingLead: LeadRecord | null;
  exception: ExceptionRecord | null;
}
