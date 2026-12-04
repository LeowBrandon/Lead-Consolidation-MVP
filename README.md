# LeadFlow — Lead Consolidation MVP

> **One Controlled Workflow for Lead Capture, Validation, Duplicate Detection, Assignment, SLA Monitoring, Exception Handling, and Executive Management Analytics.**
>
> Built from the specification in [`pdf-1789187450588.pdf`](./pdf-1789187450588.pdf) (*Lead Consolidation MVP* by Leow Jin Tao).

![Zero Dependencies](https://img.shields.io/badge/External_Dependencies-0-059669?style=flat-square)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13_(Native_TS_%2B_SQLite)-1D4ED8?style=flat-square)
![Tests](https://img.shields.io/badge/Automated_Tests-17%2F17_Passing-059669?style=flat-square)
![Throughput](https://img.shields.io/badge/Pipeline_Throughput-948_leads%2Fsec-0284C7?style=flat-square)
![RBAC](https://img.shields.io/badge/RBAC-5_Roles_%2B_PII_Masking-0F172A?style=flat-square)

---

## Table of Contents

1. [Executive Overview & Key Differentiator](#1-executive-overview--key-differentiator)
2. [System Architecture & Microsoft Power Platform Alignment](#2-system-architecture--microsoft-power-platform-alignment)
3. [Visual Walkthrough & Screenshots of the MVP](#3-visual-walkthrough--screenshots-of-the-mvp)
4. [Deep Feature Breakdown (Sections 1–18 Compliance)](#4-deep-feature-breakdown-sections-118-compliance)
5. [Performance, Efficiency & Quality Benchmarks](#5-performance-efficiency--quality-benchmarks)
6. [Quick Start (Zero-Install Native Execution)](#6-quick-start-zero-install-native-execution)
7. [REST API Reference](#7-rest-api-reference)
8. [Role-Based Access Control (5-Role Security Model)](#8-role-based-access-control-5-role-security-model)
9. [Automated Testing & Verification Evidence](#9-automated-testing--verification-evidence)
10. [Project Structure & Phase 5 Handover Documentation](#10-project-structure--phase-5-handover-documentation)
11. [Future Enhancements Roadmap](#11-future-enhancements-roadmap)

---

## 1. Executive Overview & Key Differentiator

Organizations capturing leads across forms, shared mailboxes, and legacy CRMs routinely suffer from fragmented spreadsheets, incomplete data, silent duplicates, ambiguous ownership, missed SLAs, and poor executive visibility.

**LeadFlow** replaces manual spreadsheet coordination with a **single controlled lead lifecycle**:

- **Before:** `Multiple Channels → Spreadsheets → Manual Checking → Emails → Manual Follow-up`
- **With LeadFlow MVP:** `Multiple Channels → One Controlled Workflow → One Central Lead Register → Automated Rules → Accountable Ownership → SLA Monitoring → Management Visibility`

### Direct Mapping to the Six Core Pain Points

| Pain Point | Controlled MVP Solution |
| :--- | :--- |
| **Fragmentation** | Unified **Central Lead Register** consolidating **3 approved intake channels** (Web/Microsoft Form, Email Parser, CRM API & CSV Batch) into one master source of truth |
| **Poor Data Quality** | **4-Layer Mandatory-Field Validation** (Completeness, Format, Data Consistency, Business Rules) with inline reviewer correction and automated revalidation |
| **Duplicates** | **Indexed 4-Rule Duplicate Detection** (Exact Email, Company + Phone, Company + Contact, Normalized Company + Corporate Domain) with side-by-side review (`Merge / Link`, `Keep as New`, `Reject`, `Mark as False Positive`) |
| **Unclear Ownership** | Priority-ordered **Rule-Based Assignment** (Product, Region, Lead Type) with workload-balanced routing, capacity enforcement, and automatic **Backup Owner** assignment |
| **Ageing / SLA Risk** | Deterministic **Business-Hours SLA Calculator** (Mon–Fri 09:00–17:00), traffic-light monitoring (**Green / Amber / Red**), 4 ageing buckets, and automated **L0 Owner → L1 Team Lead → L2 Department Manager** escalations |
| **Limited Visibility** | Real-time **Management BI Dashboard** (8 KPI Cards + 6 interactive SVG visuals + cross-slicers), first-class **Exception Management**, and an immutable **Audit History** |

---

## 2. System Architecture & Microsoft Power Platform Alignment

### End-to-End Controlled Workflow Architecture

```mermaid
flowchart TD
    subgraph Intake["Approved Intake Channels (3 Methods)"]
        C1["Channel 1: Web / Microsoft Form<br/>POST /api/intake/form"]
        C2["Channel 2: Inbound Email Parser<br/>POST /api/intake/email"]
        C3["Channel 3: CRM API & CSV Batch<br/>POST /api/intake/api | /batch"]
    end

    C1 --> P1
    C2 --> P1
    C3 --> P1

    subgraph Engine["9-Step ACID Workflow Pipeline (server/src/engine/)"]
        P1["1. Create Intake Record<br/>(Raw Payload + Idempotency)"]
        P2["2. Data Normalization<br/>(Company Suffixes, Email, Phone, Vocab)"]
        P3["3. Mandatory-Field Validation<br/>(Completeness, Format, Consistency, Business Rules)"]
        P4["4. Indexed Duplicate Detection<br/>(Email | Co+Phone | Co+Contact | NormCo+Domain)"]
        P1 --> P2 --> P3 --> P4
    end

    P3 -- "Validation Failed" --> VQ["Validation Exception &<br/>Inline Reviewer Correction"]
    VQ -- "Revalidate" --> P4

    P4 -- "High / Medium Match" --> DQ["Duplicate Review Queue<br/>(Merge / Keep / Reject / False Positive)"]
    P4 -- "Low (Unique)" --> REG["5. Central Lead Register<br/>(SQLite WAL · Dataverse-Aligned)"]
    DQ -- "Keep New / False Positive" --> REG

    REG --> A1["6. Rule-Based Assignment & Load Balancing<br/>(Product / Region / Segment + Backup Owner)"]
    A1 -- "No Available Owner" --> EX["First-Class Exception Register"]
    A1 -- "Assigned" --> SLA["7. Business-Hours SLA Clock<br/>(Green On Track · Amber ≤4h · Red Breached)"]

    SLA --> NOTIF["8. Multi-Channel Notifications & Escalations<br/>(Owner -> Team Lead -> Department Manager)"]
    SLA --> EX
    NOTIF --> BI["Management BI Dashboard (8 KPIs + 6 Visuals)<br/>& Immutable Global Audit History"]
    EX --> BI
```

### Alignment with the Microsoft Power Platform Proposal

Every component proposed in Section 2 & Section 17 of the specification is fully implemented as an immediately runnable, zero-dependency enterprise application with clean 1:1 migration mapping to a corporate Microsoft 365 / Dataverse tenant:

| Proposal Component | Microsoft Target Stack | MVP Realization |
| :--- | :--- | :--- |
| **Lead Intake** | Power Apps / Power Automate / Approved APIs | 3 unified intake channels with idempotent REST webhooks, email extraction parser, and structured CSV/JSON batch ingestion |
| **Central Lead Register** | Dataverse *(preferred)* / SharePoint | Normalized SQLite WAL relational database mirroring Dataverse tables, lookup FKs, and controlled choices ([Data Dictionary](./docs/DATA_DICTIONARY.md)) |
| **Workflow & Automation** | Power Automate Flows | Pure TypeScript workflow modules (`normalizer`, `validator`, `deduplicator`, `assigner`, `sla`, `pipeline`) running inside ACID transactions |
| **Operational User Interface** | Power Apps | Operational Dashboard (6 queues + Lead Register), Lead 360° Detail, Inline Correction, Side-by-Side Duplicate Review, Exception Manager, Admin Rules |
| **Management Dashboard** | Power BI | Live Executive BI Analytics with all 8 KPI cards, all 6 recommended visuals, dynamic slicers, and CSV export |

---

## 3. Visual Walkthrough & Screenshots of the MVP

All screenshots below were captured directly from the live running application at 1440×900 Retina (2x DPI) with zero runtime errors.

### 3.1 Operational Lead Workspace (Main Dashboard & Central Lead Register)
The operational landing workspace displays all **6 instant queue cards** (`My New Leads`, `My Overdue Leads`, `Approaching SLA`, `Duplicate Reviews`, `Open Exceptions`, `Completed Leads`), multi-facet filters (Status, SLA Traffic Light, Intake Channel, Ageing Category, Full-Text Search), one-click **Run SLA Check**, **Export CSV**, and the complete **Central Lead Register** table.

![Operational Lead Workspace](screenshots/01-operational-dashboard.png)

---

### 3.2 Lead 360° Detail Page, Lifecycle Stepper, Live SLA & Audit Timeline
Clicking any lead opens its 360° workspace featuring the **8-stage Lead Lifecycle Stepper**, live **SLA Countdown & Progress Bar**, **Escalation Chain (`L0 Owner → L1 Team Lead → L2 Manager`)**, ownership & manual reassignment, inline **Exception History**, verbatim **Intake Capture Record** JSON, and complete chronological **Activity & Audit History**.

![Lead 360 Detail Lifecycle](screenshots/02-lead-detail-lifecycle.png)

---

### 3.3 Incomplete / Invalid Lead Handling & Inline Revalidation
Instead of hiding poor-quality records, invalid leads are visibly quarantined with `Validation Failed` status, itemized rule diagnostics (`Completeness`, `Format`, `Data Consistency`, `Business Rule`), red-highlighted fields, and one-click **Save Corrections & Re-Run Validation** that automatically resolves the validation exception and resumes duplicate checking, assignment, and SLA tracking.

![Validation Failed Inline Correction](screenshots/03-validation-failed-correction.png)

---

### 3.4 Multi-Channel Lead Intake Hub & Live 9-Step Pipeline Visualizer
Supports all **3 approved intake channels** (`Channel 1: Web / Microsoft Form`, `Channel 2: Automated Email Parser` with live extraction preview, and `Channel 3: Existing System CRM API` with `Idempotency-Key` + `CSV Batch Import`). Submitting a lead renders the real-time step-by-step execution trace with millisecond timings.

![Multi-Channel Lead Intake Hub](screenshots/04-lead-intake-pipeline.png)

---

### 3.5 Side-by-Side Duplicate Review Queue
Displays **New Lead vs Existing Master Lead** side-by-side across Company, Contact, Email, Phone, Source, and Created Date with highlighted **Rule Match Proof** — explicitly demonstrating normalized company matching (`"ABC SDN. BHD."` → `"abc"` matching `"ABC Sdn Bhd"` + corporate email domain) — and all **4 governed reviewer actions** (`Merge / Link`, `Keep as New`, `Reject`, `Mark as False Positive`).

![Side-by-Side Duplicate Review](screenshots/05-duplicate-review.png)

---

### 3.6 First-Class Exception Management Workspace
Tracks every workflow blocker (`Missing mandatory information`, `Invalid data`, `Possible duplicate`, `No owner available`, `Assignment failure`, `SLA approaching`, `SLA breach`, `Integration failure`) with Exception ID, Lead ID, Severity, Owner, Created Date, Status (`Open`, `In Review`, `Escalated`, `Resolved`), Resolution notes, and inline management controls.

![Exception Management](screenshots/06-exception-management.png)

---

### 3.7 Management BI Dashboard (8 KPI Cards & 6 Interactive Visuals)
Executive visibility with interactive cross-slicers (**Region**, **Channel**, **Product**, **Segment**), all **8 KPI cards** (`Total Leads`, `New Leads`, `Assigned Leads`, `Open Leads`, `Converted Leads`, `SLA Compliance %`, `Overdue Leads`, `Duplicate Rate`), and all **6 recommended visuals** (`Lead Volume by Source`, `SLA Performance` donut, `Lead Volume by Owner` workload vs capacity, `Lead Ageing` 4-bucket columns, `Lead Status Funnel`, and `Exception Analysis`).

![Management BI Dashboard](screenshots/07-management-bi-dashboard.png)

---

### 3.8 Immutable Global Audit History
Complete system-wide audit trail logging every automated flow (`Intake Automation`, `Validation Flow`, `Duplicate Flow`, `Assignment Flow`, `Notification Flow`, `SLA Monitor`, `Escalation Flow`) and every human user decision with instant search, actor filtering, and CSV compliance export.

![Immutable Audit History](screenshots/08-audit-history.png)

---

### 3.9 Workflow Rules, Team Capacity, SLA Configuration & 5-Role RBAC Matrix
Administrator control panel for business-hours SLA parameters, load-balancing strategy (`Current Workload + Round-Robin`, `Strict Round-Robin`, `Priority-Weighted`), priority-ordered Assignment Rules, real-time Owner Availability (`Available` / `Out of Office`) & Capacity limits, controlled vocabularies, and the enforced **5-Role RBAC Matrix**.

![Admin Rules, Capacity & RBAC](screenshots/09-admin-rules-rbac.png)

---

### 3.10 Notifications & Automated Escalations Center
Displays all lifecycle alerts (`New Lead`, `Approaching SLA`, `SLA Breached`, `Escalation`, `Validation Failed`, `Duplicate Review`, `Assignment Failure`) with SLA due timestamps, multi-channel delivery logs (`In-App`, `Email`, `Teams`), direct lead links, and visual escalation path tracking.

![Notifications & Escalations Center](screenshots/10-notifications-escalations.png)

---

## 4. Deep Feature Breakdown (Sections 1–18 Compliance)

- **3 Approved Intake Channels (Section 3)**
  - **Channel 1 — Web / Microsoft Form**: Structured submission UI with mandatory indicators, controlled dropdowns, and one-click presets (*Valid Enterprise Cloud Lead*, *Incomplete/Invalid Lead*, *Duplicate ABC SDN. BHD.*).
  - **Channel 2 — Email Parser**: Extracts structured (`Key: Value`) and unstructured inquiry fields (company, contact, email, phone, product keywords, region keywords, urgency) with live preview before ingestion.
  - **Channel 3 — CRM API & Structured File Import**: REST API `POST /api/intake/api` supporting `X-API-Source` and `Idempotency-Key` safe retries, plus `POST /api/intake/batch` CSV/JSON ingestion with downloadable template.
- **Central Lead Register (Section 4)**: Full 40+ column master record covering Lead Information, Ownership (`Assigned Owner`, `Team`, `Assignment Date`, `Assigned By`, `Backup Owner`), all **10 Statuses**, SLA fields (`Created`, `Target`, `Due`, `First Response`, `Completion`, `Ageing`, `SLA Status`), and Control Fields (`Duplicate Flag`, `Exception Flag`, `Validation Status`, `Last Updated`, `Created By`, `Modified By`).
- **4-Layer Mandatory-Field Validation (Section 5)**:
  - *Completeness*: `Lead Name`, `Company`, `Contact Name`, `Email`, `Lead Source`, `Product / Service Interest`.
  - *Format*: RFC-compliant email regex + 7–15 digit phone validation.
  - *Data Consistency*: Controlled selections for Country/Region, Lead Source, Product Categories, and Industry.
  - *Business Rules*: Enterprise & Government leads require Country/Region; Government leads reject public consumer domains (`@gmail.com`, etc.); Critical priority requires direct Phone; disposable email domains blocked.
- **4-Rule Indexed Duplicate Detection (Section 6)**:
  1. **High Confidence**: Exact normalized `Email == existing email`.
  2. **High Confidence (Additional Match)**: `Normalized Company + Normalized Phone`.
  3. **Medium Confidence**: `Normalized Company + Contact Name`.
  4. **Medium Confidence (Additional Comparison)**: `Normalized Company + Corporate Email Domain` (ignores public webmail domains; strips legal entity suffixes so `"ABC Sdn Bhd"` and `"ABC SDN. BHD."` normalize identically to `"abc"`).
- **Rule-Based Assignment & Load Balancing (Section 7)**:
  - Routes by **Product** (`Cloud → Cloud Specialist`, `Security → Security Specialist`, `Data → Data Specialist`), **Region** (`Malaysia → Malaysia Sales Team`, `Singapore → Singapore Sales Team`), and **Lead Type** (`Enterprise → Enterprise Sales`, `SME → SME Sales`).
  - Balances eligible owners by **Current Workload**, **Round-Robin (`last_assigned_at`)**, **Team Availability**, and **Priority Level**, and assigns a **Backup Owner**.
  - When all eligible team owners are unavailable or at capacity, creates a `No owner available` exception and alerts the **Team Lead**.
- **Business-Hours SLA & Ageing Monitoring (Section 10)**:
  - Strictly computes deadlines within business hours (**Mon–Fri 09:00–17:00 UTC**): e.g., **Monday 09:00 + 8 business hours = Monday 17:00**; Friday afternoon automatically rolls over weekends to Monday.
  - Traffic-light SLA states: **Green — On Track**, **Amber — Approaching SLA (≤ 4 business hours remaining)**, **Red — Breached**, plus **Met** (completed on time) and **Paused** (held in Validation Failed / Duplicate Review).
  - Ageing Categories: **`< 1 day`**, **`1–2 days`**, **`3–5 days`**, **`> 5 days`**.

---

## 5. Performance, Efficiency & Quality Benchmarks

LeadFlow was engineered with **zero external runtime dependencies** directly on Node.js 22's native TypeScript, HTTP, Zlib (Brotli/Gzip), and C-level SQLite (`node:sqlite`) primitives, eliminating bloat, cold-start lag, and third-party dependency vulnerabilities.

### Verified Benchmark (`npm run benchmark`)
Ingesting **1,000 leads** end-to-end through the full **9-step ACID pipeline** (intake archival, normalization, 4-layer validation, 4 indexed duplicate lookups, workload-balanced assignment, business-hours SLA computation, notification dispatch, and audit history writes):

| Metric | Measured Result |
| :--- | :--- |
| **Total Leads Processed (Full 9-Step ACID Pipeline)** | `1,000 leads` |
| **Total Elapsed Time** | `1,054.4 ms` |
| **Sustained Throughput** | **`948 leads / sec`** |
| **Average End-to-End Latency** | **`1.05 ms / lead`** |
| **P50 / P95 / P99 Latency** | `1.05 ms` / `1.38 ms` / `1.72 ms` |
| **External npm Dependencies** | **`0`** (`0 MB node_modules`, `0 CVEs`) |
| **HTTP Response Compression** | Automatic **Brotli (`br`)** & **Gzip** + **ETag** caching |
| **Database Engine Optimizations** | SQLite **WAL mode**, **256-slot LRU Prepared Statement Cache**, **14 partial & composite indexes** |

---

## 6. Quick Start (Zero-Install Native Execution)

### Requirements
- **Node.js ≥ 22.13.0** (no `npm install` or build step required!)

### Run Locally in 2 Seconds

```bash
# 1. Clone the repository
git clone https://github.com/LeowBrandon/Lead-Consolidation-MVP.git
cd Lead-Consolidation-MVP

# 2. Start the server (auto-initializes SQLite WAL DB & seeds 27 APAC enterprise leads on first boot)
npm start
```

Open **`http://localhost:4000`** in your browser.

### Development, Testing & Maintenance Commands

```bash
npm run dev          # Run with native Node --watch auto-reload
npm test             # Execute all 17 Unit, Functional, Integration, Workflow & RBAC tests
npm run benchmark    # Run 1,000-lead end-to-end throughput & latency benchmark
npm run seed:reset   # Reset database and re-seed pristine 27-lead demo dataset
```

---

## 7. REST API Reference

All endpoints accept `X-User-Id` or `X-User-Role` headers to enforce 5-role RBAC permissions.

| Method | Endpoint | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Service health & runtime telemetry |
| `GET` | `/api/auth/me` | Authenticated | Active actor profile, role permissions, unread notification count |
| `GET` | `/api/auth/users` | Authenticated | Directory of all personas, teams, workloads, and availability |
| `POST` | `/api/intake/form` | `lead:create` | **Channel 1**: Web / Microsoft Form lead intake |
| `POST` | `/api/intake/email/preview` | Authenticated | **Channel 2**: Live email field extraction preview |
| `POST` | `/api/intake/email` | `lead:create` | **Channel 2**: Automated inbound email ingestion |
| `POST` | `/api/intake/api` | `lead:create` | **Channel 3**: CRM/API webhook intake (`X-API-Source`, `Idempotency-Key`) |
| `POST` | `/api/intake/batch` | `lead:create` | **Channel 3**: Structured CSV / JSON batch ingestion (up to 500 rows) |
| `GET` | `/api/leads` | Role-scoped | Central Lead Register query (queue, status, SLA, channel, ageing, search, CSV export) |
| `GET` | `/api/leads/:leadId` | Role-scoped | 360° lead detail, matched duplicate, intake payload, exceptions, audit logs |
| `PATCH` | `/api/leads/:leadId` | `lead:update_*` | Update lead attributes or advance lifecycle status |
| `POST` | `/api/leads/:leadId/revalidate` | `validation:review` | Inline correction & workflow revalidation for `Validation Failed` leads |
| `POST` | `/api/leads/:leadId/reassign` | `lead:reassign` | Manual owner reassignment & assignment-exception resolution |
| `POST` | `/api/leads/:leadId/escalate` | `escalation:manage` | Escalate lead along `Owner → Team Lead → Department Manager` |
| `GET` | `/api/duplicates` | Authenticated | List side-by-side duplicate pairs (`include_resolved=true` optional) |
| `POST` | `/api/duplicates/:leadId/resolve` | `duplicate:review` | Resolve via `Merge / Link`, `Keep as New`, `Reject`, or `Mark as False Positive` |
| `GET` | `/api/exceptions` | `exception:view` | Query Exception Management register & summary counts |
| `PATCH` | `/api/exceptions/:exceptionId` | `exception:resolve` | Update status (`Open`, `In Review`, `Escalated`, `Resolved`) & resolution notes |
| `GET` | `/api/dashboard/operational` | `dashboard:operational` | Live counts for all 6 operational queue cards |
| `GET` | `/api/dashboard/management` | `dashboard:management` | All 8 BI KPIs + 6 visual datasets with Region/Channel/Product/Segment slicers |
| `GET` | `/api/notifications` | Role-scoped | Notification inbox & unread counter |
| `POST` | `/api/sla/sweep` | Authenticated | Execute on-demand SLA breach & L2 escalation sweep |
| `GET` | `/api/audit` | `audit:view` | Query immutable global audit trail & CSV export |
| `GET` | `/api/admin/overview` | Authenticated | Fetch SLA config, assignment rules, team capacities, vocabularies & RBAC matrix |
| `PATCH` | `/api/admin/config` | `admin:manage` | Update SLA hours, thresholds, business hours, and load-balancing strategy |
| `POST/PATCH/DELETE` | `/api/admin/rules(/:id)` | `admin:manage` | Create, toggle, update, or remove assignment rules |
| `PATCH` | `/api/admin/users/:userId` | `admin:manage` | Toggle owner availability (`Available` / `Out of Office`) and max capacity |

---

## 8. Role-Based Access Control (5-Role Security Model)

Use the **Active Persona** selector in the bottom-left sidebar to immediately test all 5 enforced security tiers:

| Role | Seeded User(s) | Capabilities & Enforced Restrictions |
| :--- | :--- | :--- |
| **Lead User** | Wei Lun Chong, Chloe Ong, Nurul Aisyah, Priya Nair, Marcus Lim, Daniel Wong, Siti Rahmah, Hafiz Ibrahim | Create leads; view & update leads assigned to them; **blocked (`403`)** from Management BI, global audit, duplicate resolution, and admin settings |
| **Lead Reviewer** | Aiman Hakim | Review & correct `Validation Failed` leads inline; resolve side-by-side `Duplicate Review` pairs; resolve data-quality exceptions; view global audit trail |
| **Team Lead** | Rachel Tan | Full register visibility; reassign owners; manage L1/L2 SLA escalations; resolve exceptions; access Management BI |
| **Management** | Faridah Aziz | Read-only enterprise Management BI dashboards, KPIs, and audit overview; **cannot mutate leads (`403`)**; contact phone/email automatically **PII-masked** (`•••• ••9912`, `na•••@meridianbank.com.my`) |
| **Administrator** | Leow Jin Tao | Full system governance across assignment rules, load-balancing strategy, SLA settings, team availability/capacities, and workflow controls |

---

## 9. Automated Testing & Verification Evidence

All **17 automated tests** covering every Functional, Integration, Workflow, and RBAC Security requirement in Proposal Section 19 pass cleanly (`npm test`):

- **Unit Tests (`server/src/tests/engine.test.ts`)**: Company suffix normalization (`ABC Sdn Bhd` === `ABC SDN. BHD.`), email/phone/vocabulary normalization, 4-layer validator rules, deterministic business-hours SLA math (`Mon 09:00 + 8h = Mon 17:00`, weekend rollover), 4 ageing buckets, and Channel 2 email parsing.
- **Functional, Integration, E2E Workflow & RBAC Tests (`server/src/tests/workflow.test.ts`)**: Full `TC-01` through `TC-10` verification including valid lifecycle closure, missing mandatory fields + inline revalidation, invalid email/business rules, exact & normalized duplicate detection + Merge/False Positive resolution, load balancing + assignment failure, SLA approaching + breach + L2 escalation, 3-channel integration with API idempotency & CSV batch import, and 5-role RBAC + PII masking.
- **Headless Chromium E2E Visual Audit**: All 10 views verified with `0` console errors, `0` uncaught exceptions, and `0` HTTP ≥ 400 responses.

See the complete formal test matrix in [**`docs/TEST_EVIDENCE.md`**](./docs/TEST_EVIDENCE.md).

---

## 10. Project Structure & Phase 5 Handover Documentation

```text
Lead-Consolidation-MVP/
├── pdf-1789187450588.pdf             # Original Lead Consolidation MVP proposal
├── README.md                         # Complete overview, architecture, API reference & screenshots
├── package.json                      # Zero-dependency Node 22 native scripts
├── shared/
│   └── types.ts                      # Strict shared domain model, vocabularies & RBAC matrix
├── server/src/
│   ├── index.ts                      # Production HTTP server + 60s automated SLA sweep
│   ├── app.ts                        # Modular app factory (used by both runtime & tests)
│   ├── http/router.ts                # Zero-dep router, Brotli/Gzip, ETag static host & .inject()
│   ├── db/                           # SQLite WAL connection + LRU stmt cache, schema, demo seeder
│   ├── engine/                       # normalizer, validator, deduplicator, assigner, sla, emailParser, pipeline
│   ├── middleware/rbac.ts            # 5-role RBAC enforcement & Management PII masking
│   ├── routes/                       # auth, intake, leads, duplicates, exceptions, dashboard, notifications, audit, admin
│   └── tests/                        # engine.test.ts, workflow.test.ts, benchmark.test.ts
├── public/                           # Zero-dependency ES2022 + Vanilla CSS SPA
│   ├── index.html
│   ├── css/                          # tokens.css, layout.css, components.css
│   └── js/                           # app.js, api.js, charts.js, components.js, icons.js, pages/*.js
├── screenshots/                      # 10 Retina (2x DPI) live application screenshots
└── docs/                             # Complete Phase 5 Handover Documentation (PDF Page 20)
    ├── USER_GUIDE.md
    ├── TECHNICAL_ARCHITECTURE.md
    ├── WORKFLOW_DOCUMENTATION.md
    ├── DATA_DICTIONARY.md
    ├── CONFIGURATION_GUIDE.md
    └── TEST_EVIDENCE.md
```

---

## 11. Future Enhancements Roadmap

Aligned with Proposal Section 18, the clean modular engine architecture is ready to support Phase 2 capabilities without re-architecting the core register:

- AI-assisted semantic duplicate matching (fuzzy/embedding similarity alongside deterministic rules)
- Predictive AI lead scoring & conversion likelihood modeling
- Natural-language lead classification for unstructured inbound emails
- Bi-directional automated CRM synchronization (Dynamics 365 / Salesforce / HubSpot)
- Native mobile push notifications & intelligent team workload forecasting
