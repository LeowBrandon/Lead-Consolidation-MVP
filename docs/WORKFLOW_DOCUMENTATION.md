# Workflow Documentation — Lead Consolidation MVP

> **Phase 5 Handover Deliverable** — Complete Specification of Automated Rules, Lifecycle Transitions, Duplicate Matching, Assignment & SLA Logic

---

## 1. Common Intake Flow (9 Stages)

Every lead — regardless of whether it arrives from **Channel 1 (Web / Microsoft Form)**, **Channel 2 (Email Parser)**, or **Channel 3 (Existing System / CRM API / CSV Batch)** — executes the exact same atomic pipeline (`server/src/engine/pipeline.ts`):

1. **Create Intake Record**: Generates `INT-YYYY-NNNN` and archives the verbatim raw payload + channel + idempotency key in `intake_records`.
2. **Normalize Data** (`server/src/engine/normalizer.ts`):
   - Trims whitespace and standardizes casing.
   - Normalizes company names by stripping punctuation and regional/global corporate suffixes (`Sdn Bhd`, `Sdn. Bhd.`, `Berhad`, `Bhd`, `Pte Ltd`, `Pte. Ltd.`, `Ltd`, `LLC`, `Inc`, `Corp`, `Tbk`, `Co.`, etc.) — e.g. `"ABC Sdn Bhd"` and `"ABC SDN. BHD."` both normalize to `"abc"`.
   - Extracts lowercase `normalized_email` and `email_domain`.
   - Extracts digit-only `normalized_phone`.
   - Canonicalizes vocabulary aliases (`my` → `Malaysia`, `sg` → `Singapore`, `azure` → `Cloud`).
3. **Validate Mandatory Fields** (`server/src/engine/validator.ts`):
   - **Completeness**: `Lead Name`, `Company`, `Contact Name`, `Email`, `Lead Source`, `Product / Service Interest`.
   - **Format**: RFC email regex; Phone 7–15 digits using valid characters.
   - **Data Consistency**: Approved Country/Region, standardized Product Categories, controlled Lead Sources, approved Industry list.
   - **Business Rules**:
     - `Enterprise` and `Government` leads must specify `Country / Region`.
     - `Government` leads cannot use free public email domains (`@gmail.com`, `@yahoo.com`, etc.).
     - `Critical` priority leads must provide a direct `Phone` number.
     - Disposable email domains (`mailinator.com`, `tempmail.com`, etc.) are blocked.
   - **Failure Path**: Lead is stored with status `Validation Failed`, `SLA Status = Paused`, exception created (`Missing mandatory information` or `Invalid data`), and **Lead Reviewer** notified.
4. **Duplicate Detection** (`server/src/engine/deduplicator.ts`):
   - **Rule 1 (High Confidence)**: Exact `normalized_email` match against existing active/master lead.
   - **Rule 2 (High Confidence — Additional Match)**: `normalized_company` + `normalized_phone` match.
   - **Rule 3 (Medium Confidence)**: `normalized_company` + case-insensitive `contact_name` match.
   - **Rule 4 (Medium Confidence — Additional Comparison)**: `normalized_company` + corporate `email_domain` (automatically ignores public domains like `gmail.com` to avoid false positives).
   - **Flagged Path**: High/Medium matches enter `Duplicate Review`, `duplicate_flag = 1`, `Possible duplicate` exception opened, and **Lead Reviewer** notified.
5. **Create Lead Register Record**: Writes normalized master record `LD-YYYY-NNNN` into `leads`.
6. **Rule-Based Assignment & Load Balancing** (`server/src/engine/assigner.ts`):
   - Evaluates active `assignment_rules` in `priority_order`:
     - Product (`Cloud → Cloud Specialist`, `Security → Security Specialist`, `Data → Data Specialist`)
     - Region (`Malaysia → Malaysia Sales Team`, `Singapore → Singapore Sales Team`)
     - Lead Type (`Enterprise → Enterprise Sales`, `SME → SME Sales`)
   - Filters candidates with `is_available = 1` AND `active_leads < max_capacity`.
   - Selects owner via configured strategy (`Current Workload + Round-Robin`, `Strict Round-Robin`, or `Priority-Weighted Utilization`) and assigns a **Backup Owner**.
   - **Failure Path**: If no eligible owner exists, creates `No owner available` exception and alerts **Team Lead**.
7. **Start Business-Hours SLA Clock** (`server/src/engine/sla.ts`):
   - Default `8 business hours` (Mon–Fri, `09:00–17:00 UTC`; `Critical` priority halves SLA target to `4 business hours`).
   - Example: Created **Monday 09:00** + 8 business hours = **Monday 17:00**. Created **Friday 14:00** + 8 business hours = **Monday 14:00**.
8. **Notify Owner**: Creates `New Lead` notification containing lead details, SLA due date, and direct link (in-app record with email and Teams channel labels).
9. **Audit Logging**: Appends structured events for every executed flow into `audit_logs`.

---

## 2. Lead Lifecycle & Exception Paths

```text
Happy Path:
  New -> Validation -> Duplicate Check -> Assigned -> In Progress
      -> Waiting for Customer -> Qualified -> Converted / Closed

Exception Path A (Validation Failed):
  Validation Failed -> Inline Field Correction -> Revalidate -> Duplicate Check -> Assignment -> SLA Start

Exception Path B (Possible Duplicate):
  Duplicate Review -> Side-by-Side Review ->
     ├── Merge / Link            -> Enrich Existing Master Lead + Close Duplicate
     ├── Keep as New             -> Clear Hold + Auto-Assign + Start SLA
     ├── Reject                  -> Status = Rejected + Close Exception
     └── Mark as False Positive  -> Flag False Positive + Auto-Assign + Start SLA

Exception Path C (SLA Breach & Escalation):
  On Track (Green) -> ≤ 4h Left: Approaching SLA (Amber, Remind Owner)
                   -> Past Due:  Breached (Red, Alert Owner & Team Lead, Open Exception, L1)
                   -> ≥ 4h Over: Escalated (Critical Exception, Alert Dept. Manager, L2)
```

---

## 3. Automated SLA Sweep Schedule

- Runs automatically every **60 seconds** in background (`server/src/index.ts`) and on demand via `POST /api/sla/sweep` or the **Run SLA Check** button.
- Deduplicates alerts so owners/team leads/managers are not spammed on consecutive sweeps.
- Automatically computes live **Ageing Categories**: `< 1 day`, `1–2 days`, `3–5 days`, `> 5 days`.
