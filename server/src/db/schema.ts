/**
 * Normalized relational database schema aligned with Microsoft Dataverse entities.
 * Optimized with composite & functional indexes for sub-millisecond duplicate detection,
 * operational queue filtering, SLA monitoring, and single-pass BI aggregations.
 */

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  team TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'Malaysia',
  specialty TEXT NOT NULL DEFAULT 'General',
  is_available INTEGER NOT NULL DEFAULT 1,
  max_capacity INTEGER NOT NULL DEFAULT 15,
  last_assigned_at TEXT
);

CREATE TABLE IF NOT EXISTS system_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assignment_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_name TEXT NOT NULL,
  rule_type TEXT NOT NULL CHECK(rule_type IN ('Region', 'Product', 'Lead Type')),
  match_value TEXT NOT NULL,
  target_team TEXT NOT NULL,
  priority_order INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL UNIQUE,
  lead_name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  normalized_company TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  normalized_email TEXT NOT NULL DEFAULT '',
  email_domain TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  normalized_phone TEXT NOT NULL DEFAULT '',
  country_region TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  product_interest TEXT NOT NULL DEFAULT '',
  lead_type TEXT NOT NULL DEFAULT 'Enterprise',
  priority TEXT NOT NULL DEFAULT 'Normal',
  lead_source TEXT NOT NULL DEFAULT '',
  intake_channel TEXT NOT NULL DEFAULT 'Web Form',
  lead_description TEXT NOT NULL DEFAULT '',

  -- Ownership
  assigned_owner_id TEXT,
  assigned_owner_name TEXT,
  team TEXT,
  assignment_date TEXT,
  assigned_by TEXT,
  backup_owner_id TEXT,
  backup_owner_name TEXT,

  -- Lifecycle Status
  status TEXT NOT NULL DEFAULT 'New',

  -- SLA Fields
  created_at TEXT NOT NULL,
  sla_target_hours INTEGER NOT NULL DEFAULT 8,
  sla_due_at TEXT,
  first_response_at TEXT,
  completion_at TEXT,
  sla_status TEXT NOT NULL DEFAULT 'On Track',
  escalation_level INTEGER NOT NULL DEFAULT 0,

  -- Control Fields
  duplicate_flag INTEGER NOT NULL DEFAULT 0,
  duplicate_confidence TEXT NOT NULL DEFAULT 'None',
  duplicate_of_lead_id TEXT,
  duplicate_match_reason TEXT,
  false_positive_flag INTEGER NOT NULL DEFAULT 0,
  exception_flag INTEGER NOT NULL DEFAULT 0,
  validation_status TEXT NOT NULL DEFAULT 'Passed',
  validation_errors TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'System',
  modified_by TEXT NOT NULL DEFAULT 'System',

  FOREIGN KEY (assigned_owner_id) REFERENCES users(id),
  FOREIGN KEY (backup_owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS intake_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  intake_id TEXT NOT NULL UNIQUE,
  lead_id TEXT,
  channel TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  raw_payload TEXT NOT NULL,
  status TEXT NOT NULL,
  processing_ms REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exceptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exception_id TEXT NOT NULL UNIQUE,
  lead_id TEXT NOT NULL,
  exception_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  owner_id TEXT,
  owner_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open',
  resolution TEXT,
  resolved_at TEXT,
  details TEXT,
  FOREIGN KEY (lead_id) REFERENCES leads(lead_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT,
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT,
  recipient_id TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_role TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  sla_due_at TEXT,
  channels TEXT NOT NULL DEFAULT '["In-App","Email"]',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS id_sequences (
  prefix TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0
);

-- Performance indexes for O(log N) duplicate detection
CREATE INDEX IF NOT EXISTS idx_leads_norm_email ON leads(normalized_email) WHERE normalized_email != '';
CREATE INDEX IF NOT EXISTS idx_leads_comp_phone ON leads(normalized_company, normalized_phone) WHERE normalized_company != '' AND normalized_phone != '';
CREATE INDEX IF NOT EXISTS idx_leads_comp_contact ON leads(normalized_company, contact_name) WHERE normalized_company != '';
CREATE INDEX IF NOT EXISTS idx_leads_comp_domain ON leads(normalized_company, email_domain) WHERE normalized_company != '' AND email_domain != '';

-- Operational queue & Management BI indexes
CREATE INDEX IF NOT EXISTS idx_leads_status_sla ON leads(status, sla_status);
CREATE INDEX IF NOT EXISTS idx_leads_owner_status ON leads(assigned_owner_id, status);
CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_channel_source ON leads(intake_channel, lead_source);
CREATE INDEX IF NOT EXISTS idx_leads_region_product ON leads(country_region, product_interest);

-- Exceptions, Audit, Notifications indexes
CREATE INDEX IF NOT EXISTS idx_exceptions_lead ON exceptions(lead_id, status);
CREATE INDEX IF NOT EXISTS idx_exceptions_status_type ON exceptions(status, exception_type);
CREATE INDEX IF NOT EXISTS idx_audit_lead ON audit_logs(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_recipient ON notifications(recipient_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intake_lead ON intake_records(lead_id);
`;
