# Technical Architecture — Lead Consolidation MVP

> **Phase 5 Handover Deliverable** — System Design, Performance Engineering & Microsoft Power Platform Alignment

---

## 1. Architectural Philosophy

The Lead Consolidation MVP delivers a **single controlled lead lifecycle** built for maximum quality, speed, and operational efficiency:

```text
APPROVED INTAKE CHANNELS
   ├── Channel 1: Web / Microsoft Form       (POST /api/intake/form)
   ├── Channel 2: Automated Email Parser     (POST /api/intake/email)
   └── Channel 3: Existing CRM API / CSV     (POST /api/intake/api | /batch)
                       │
                       ▼
        9-STEP ACID WORKFLOW PIPELINE (server/src/engine/pipeline.ts)
        ┌──────────────────────────────────────────────────────────┐
        │ 1. Create Intake Record (Idempotency + Raw Payload Log)  │
        │ 2. Data Normalization (Company Suffixes, Email, Phone)   │
        │ 3. 4-Layer Validation (Complete/Format/Vocab/Biz Rules)  │
        │ 4. Indexed Duplicate Detection (4 Rule Tiers, O(log N))  │
        └──────────────┬───────────────────────────┬───────────────┘
                       │                           │
         Validation Failed / Duplicate        Valid & Unique
                       │                           │
                       ▼                           ▼
         Exception & Review Queue        Central Lead Register (SQLite WAL)
                       │                           │
                       └───────────┬───────────────┘
                                   ▼
                 Rule-Based Assignment + Load Balancing
                 (Region / Product / Lead Type + Backup Owner)
                                   │
                                   ▼
                Business-Hours SLA Monitoring & Escalation
                 (Green On Track -> Amber 4h -> Red Breach)
                 (L0 Owner -> L1 Team Lead -> L2 Manager)
                       │                           │
                       ▼                           ▼
            Multi-Channel Notifications     Management BI & Audit Trail
            (In-App, Email, Teams logs)     (8 KPIs + 6 Visuals + CSV)
```

---

## 2. Zero-Dependency High-Performance Stack

| Layer | Implementation | Engineering Benefit |
| :--- | :--- | :--- |
| **Runtime** | Node.js ≥ 22.13 Native TypeScript (`strip-types`) | Native type stripping at startup |
| **HTTP Server** | Custom `HttpApp` (`server/src/http/router.ts`) over `node:http` + `node:zlib` | Route dispatch, automatic Brotli/Gzip compression, ETag caching, in-process `.inject()` test harness |
| **Persistence** | Built-in `node:sqlite` (`DatabaseSync`) in **WAL Mode** | Zero native C++ compilation issues, ACID savepoint transactions, cached prepared statements (256 slots) |
| **Frontend** | Modular ES2022 + Bespoke Vanilla CSS + Inline Retina SVGs (`public/`) | Static ES modules and CSS served directly by Node |
| **Testing** | Built-in `node:test` + `node:assert` + Playwright E2E | 21 automated engine and API tests, plus a Chromium UI smoke check |

---

## 3. Performance & Efficiency Benchmarks

The in-memory benchmark covers 1,000 synthetic submissions through the intake pipeline, including successful assignments, validation failures, and duplicate holds.

- **Throughput**: **~2,389 leads/sec** at the updated median in-memory sample
- **Median elapsed time**: **418.6 ms** across five samples
- **External npm dependencies**: **0**

### Key Database Performance Optimizations
1. **WAL Journal Mode + Memory Temp Store**: Readers can continue during writes in the normal WAL workload.
2. **Prepared Statement Cache**: Reuses prepared SQLite statements.
3. **Partial Composite Functional Indexes**:
   - `idx_leads_norm_email` on `leads(normalized_email)`
   - `idx_leads_comp_phone` on `leads(normalized_company, normalized_phone)`
   - `idx_leads_comp_contact` on `leads(normalized_company, contact_name)`
   - `idx_leads_comp_domain` on `leads(normalized_company, email_domain)`
   - `idx_leads_status_sla`, `idx_leads_owner_status`, `idx_leads_created_at`, `idx_exceptions_lead`, `idx_audit_lead`

---

## 4. Microsoft Power Platform Architecture Alignment

The proposal specifies five Microsoft Power Platform components. Every component is cleanly realized with direct 1:1 migration compatibility when deploying into a corporate Microsoft 365 / Dataverse tenant:

| Proposal Component | Microsoft Target Technology | MVP Realization & Migration Path |
| :--- | :--- | :--- |
| **Lead Intake** | Power Apps / Power Automate / Approved APIs | 3 dedicated endpoints (`/api/intake/form`, `/email`, `/api`, `/batch`) with Power Automate-compatible JSON contracts & `Idempotency-Key` support |
| **Central Lead Register** | Microsoft Dataverse (preferred) / SharePoint | Normalized SQLite relational schema mirroring Dataverse tables, lookup foreign keys, and controlled choice columns (see [DATA_DICTIONARY.md](./DATA_DICTIONARY.md)) |
| **Workflow & Automation** | Power Automate Flows | Deterministic, pure-function TypeScript engine modules (`normalizer`, `validator`, `deduplicator`, `assigner`, `sla`, `pipeline`) cleanly portable to Azure Functions / Power Automate custom connectors |
| **Operational User Interface** | Power Apps (Canvas / Model-Driven) | Responsive Operational Workspace, Lead 360° Detail, Inline Correction, Side-by-Side Duplicate Review, Exception Manager, and Admin Config views |
| **Management Dashboard** | Power BI | Live Executive BI view delivering all 8 KPI cards, all 6 recommended visuals, interactive cross-slicers, and CSV exports for direct Power BI ingestion |

---

## 5. Security & Access Control Architecture

- **5-Role RBAC Middleware** (`server/src/middleware/rbac.ts`): Every mutating and sensitive GET endpoint validates permissions (`lead:create`, `validation:review`, `duplicate:review`, `lead:reassign`, `escalation:manage`, `dashboard:management`, `audit:view`, `admin:manage`), returning strict HTTP `403 Forbidden` on unauthorized attempts.
- **Row-Level Scoping**: `Lead User` queries are scoped at SQL level to leads assigned to them, backed up by them, or created by them.
- **Field-Level PII Masking**: `Management` receives masked email (`na•••@meridianbank.com.my`) and phone (`•••• ••9912`) values while retaining full analytical visibility.
- **Immutable Audit Trail**: Every pipeline action, decision, escalation, and admin configuration change writes an append-only row into `audit_logs`.
