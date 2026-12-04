# Data Dictionary — Lead Consolidation MVP

> **Phase 5 Handover Deliverable** — Relational Schema Specification & Microsoft Dataverse Mapping

---

## 1. Entity: `leads` (Dataverse Equivalent: `cr_leadregister`)

Master **Central Lead Register** serving as the single source of truth.

| Column | Type | Dataverse Equivalent | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER PK` | Internal GUID | Surrogate primary key |
| `lead_id` | `TEXT UNIQUE` | `cr_leadid` (AutoNumber) | Business identifier (`LD-2026-0001`) |
| `lead_name` | `TEXT` | `cr_leadname` | Opportunity / Lead title (**Mandatory**) |
| `company` | `TEXT` | `cr_company` | Company / Organization name (**Mandatory**) |
| `normalized_company` | `TEXT (Indexed)` | `cr_normalizedcompany` | Lowercased, suffix-stripped key (`"ABC SDN. BHD."` → `"abc"`) |
| `contact_name` | `TEXT` | `cr_contactname` | Primary contact person (**Mandatory**) |
| `email` | `TEXT` | `cr_email` | Contact email address (**Mandatory**) |
| `normalized_email` | `TEXT (Indexed)` | `cr_normalizedemail` | Lowercased trimmed email for High-confidence dedup |
| `email_domain` | `TEXT (Indexed)` | `cr_emaildomain` | Corporate email domain for Medium-confidence dedup |
| `phone` | `TEXT` | `cr_phone` | Formatted telephone number |
| `normalized_phone` | `TEXT (Indexed)` | `cr_normalizedphone` | Digits-only phone for Company + Phone dedup |
| `country_region` | `TEXT` | `cr_countryregion` (Choice) | Approved Country / Region |
| `industry` | `TEXT` | `cr_industry` (Choice) | Standardized industry classification |
| `product_interest` | `TEXT` | `cr_productinterest` (Choice) | Product / Service Interest (**Mandatory**) |
| `lead_type` | `TEXT` | `cr_leadtype` (Choice) | `Enterprise`, `SME`, or `Government` |
| `priority` | `TEXT` | `cr_priority` (Choice) | `Critical`, `High`, `Normal`, `Low` |
| `lead_source` | `TEXT` | `cr_leadsource` (Choice) | Controlled lead source (**Mandatory**) |
| `intake_channel` | `TEXT` | `cr_intakechannel` (Choice) | `Web Form`, `Email`, or `API / CRM` |
| `lead_description` | `TEXT` | `cr_description` | Detailed scope, notes, and merged context |
| `assigned_owner_id` | `TEXT FK -> users.id` | `ownerid` (Lookup) | Assigned primary owner ID |
| `assigned_owner_name` | `TEXT` | Denormalized Owner Name | Display name of assigned owner |
| `team` | `TEXT` | `cr_team` | Assigned specialist or regional team |
| `assignment_date` | `TEXT (ISO-8601)` | `cr_assignmentdate` | Timestamp when lead was assigned |
| `assigned_by` | `TEXT` | `cr_assignedby` | Automated rule name or manual assigner |
| `backup_owner_id` | `TEXT FK -> users.id` | `cr_backupowner` (Lookup) | Designated backup owner |
| `backup_owner_name` | `TEXT` | Denormalized Backup Name | Display name of backup owner |
| `status` | `TEXT` | `statuscode` (Choice) | 10 values: `New`, `Validation Failed`, `Duplicate Review`, `Assigned`, `In Progress`, `Waiting for Customer`, `Qualified`, `Converted`, `Closed`, `Rejected` |
| `created_at` | `TEXT (ISO-8601)` | `createdon` | Intake creation timestamp |
| `sla_target_hours` | `INTEGER` | `cr_slatargethours` | Target business hours (default `8`) |
| `sla_due_at` | `TEXT (ISO-8601)` | `cr_sladuedate` | Computed business-hours SLA deadline |
| `first_response_at` | `TEXT (ISO-8601)` | `cr_firstresponsedate` | Auto-stamped on first active progression |
| `completion_at` | `TEXT (ISO-8601)` | `cr_completiondate` | Auto-stamped on `Converted`/`Closed`/`Rejected` |
| `sla_status` | `TEXT` | `cr_slastatus` (Choice) | `On Track`, `Approaching SLA`, `Breached`, `Met`, `Paused` |
| `escalation_level` | `INTEGER` | `cr_escalationlevel` | `0` (Owner), `1` (Team Lead), `2` (Department Manager) |
| `duplicate_flag` | `INTEGER (0/1)` | `cr_duplicateflag` (Yes/No) | Whether lead is flagged as a possible/confirmed duplicate |
| `duplicate_confidence` | `TEXT` | `cr_duplicateconfidence` | `High`, `Medium`, `Low`, `None` |
| `duplicate_of_lead_id` | `TEXT` | `cr_duplicateof` (Lookup) | Linked master lead ID |
| `duplicate_match_reason` | `TEXT` | `cr_duplicatereason` | Explanation of matched deduplication rule |
| `false_positive_flag` | `INTEGER (0/1)` | `cr_falsepositive` (Yes/No) | True if reviewer marked duplicate as False Positive |
| `exception_flag` | `INTEGER (0/1)` | `cr_exceptionflag` (Yes/No) | True while one or more open exceptions exist |
| `validation_status` | `TEXT` | `cr_validationstatus` | `Passed`, `Failed`, `Revalidated` |
| `validation_errors` | `TEXT (JSON)` | `cr_validationerrors` | Structured array of `{ field, category, message }` |
| `updated_at` | `TEXT (ISO-8601)` | `modifiedon` | Last modified timestamp |
| `created_by` | `TEXT` | `createdby` | Creator user or intake system |
| `modified_by` | `TEXT` | `modifiedby` | Last modifying user or automated flow |

---

## 2. Entity: `exceptions` (Dataverse Equivalent: `cr_leadexception`)

| Column | Type | Description |
| :--- | :--- | :--- |
| `exception_id` | `TEXT UNIQUE` | Business ID (`EXC-2026-0001`) |
| `lead_id` | `TEXT FK -> leads.lead_id` | Associated lead |
| `exception_type` | `TEXT` | `Missing mandatory information`, `Invalid data`, `Possible duplicate`, `No owner available`, `Assignment failure`, `SLA approaching`, `SLA breach`, `Integration failure` |
| `severity` | `TEXT` | `Critical`, `High`, `Medium`, `Low` |
| `owner_id` / `owner_name` | `TEXT` | Exception handler |
| `created_at` | `TEXT (ISO-8601)` | Exception open timestamp |
| `status` | `TEXT` | `Open`, `In Review`, `Escalated`, `Resolved` |
| `resolution` | `TEXT` | Resolution summary recorded on closure |
| `resolved_at` | `TEXT (ISO-8601)` | Closure timestamp |
| `details` | `TEXT` | Diagnostic details explaining root cause |

---

## 3. Supporting Governance Entities

- **`intake_records`** (`intake_id`, `lead_id`, `channel`, `idempotency_key`, `raw_payload`, `status`, `processing_ms`, `created_at`) — Raw immutable capture record for every inbound channel payload.
- **`audit_logs`** (`id`, `lead_id`, `actor`, `actor_role`, `action`, `details`, `created_at`) — Append-only audit history for operational review & compliance audits.
- **`notifications`** (`id`, `lead_id`, `recipient_id`, `recipient_name`, `recipient_role`, `type`, `title`, `message`, `sla_due_at`, `channels`, `is_read`, `created_at`) — Lifecycle alert inbox & multi-channel dispatch log.
- **`users`** (`id`, `name`, `email`, `role`, `team`, `region`, `specialty`, `is_available`, `max_capacity`, `last_assigned_at`) — Role directory, team assignments, and load-balancing state.
- **`assignment_rules`** (`id`, `rule_name`, `rule_type`, `match_value`, `target_team`, `priority_order`, `is_active`) — Priority-ordered routing definitions.
- **`system_config`** (`key`, `value`) — Configurable SLA hours, warning/escalation thresholds, business hours, and load-balancing strategy.
