# User Guide — Lead Consolidation MVP (`LeadFlow`)

> **Phase 5 Handover Deliverable** — Operational Walkthrough for All Five User Roles

---

## 1. Quick Start & Role Switching

Launch the application with a single command (Node.js ≥ 22.13, **zero external `npm install` dependencies required**):

```bash
npm start
```

Open `http://localhost:4000` in any modern browser. Use the **Active Persona** switcher at the bottom of the Midnight Slate sidebar to experience each of the five RBAC roles live:

| Role | Seeded Persona | Primary Responsibilities |
| :--- | :--- | :--- |
| **Administrator** | Leow Jin Tao | Full system governance, assignment rules, SLA thresholds, owner capacities, and workflows |
| **Management** | Faridah Aziz | Executive Management BI dashboard, KPIs, ageing/SLA monitoring, PII-masked lead directory |
| **Team Lead** | Rachel Tan | Team queue oversight, manual owner reassignment, SLA escalations, exception resolution |
| **Lead Reviewer** | Aiman Hakim | Inline correction & revalidation of failed leads, side-by-side duplicate review & resolution |
| **Lead User** | Wei Lun Chong, Chloe Ong, Nurul Aisyah, Priya Nair, Marcus Lim, Daniel Wong, Siti Rahmah, Hafiz Ibrahim | Lead submission and lifecycle progression for assigned leads |

---

## 2. Operational Workspace (Central Lead Register)

1. **Six Operational Queue Cards** at the top let you filter the Central Lead Register with one click:
   - **My New Leads** — Newly captured and assigned leads awaiting first response.
   - **My Overdue Leads** — Active leads whose SLA status is **Red · Breached**.
   - **Approaching SLA** — Leads within the **Amber · ≤ 4 business hours** warning window.
   - **Duplicate Reviews** — Incoming leads paused for side-by-side duplicate verification.
   - **Open Exceptions** — Any lead currently flagged with an unresolved workflow exception.
   - **Completed Leads** — Leads closed as `Converted`, `Closed`, or `Rejected`.
2. Use the **multi-facet filter bar** to combine full-text search with Status, SLA Traffic Light, Intake Channel, and Ageing Category (`< 1 day`, `1–2 days`, `3–5 days`, `> 5 days`).
3. Click **Export CSV** to download the currently filtered register snapshot, or **Run SLA Check** to execute an immediate SLA & escalation sweep.

---

## 3. Submitting Leads Across 3 Approved Intake Channels

Navigate to **Lead Intake (3 Channels)** in the sidebar:

- **Channel 1 — Web / Microsoft Form**: Complete the structured form (mandatory fields marked `*`) or use one-click **Quick Test Scenarios** (*Valid Enterprise Cloud Lead*, *Incomplete / Invalid Lead*, *Duplicate ABC SDN. BHD.*) to observe the live 9-step pipeline trace on the right.
- **Channel 2 — Email Parser**: Paste a raw email (`From`, `Subject`, `Body`), click **Preview Extracted Fields** to verify field parsing, and click **Ingest Inbound Email**.
- **Channel 3 — Existing System / CRM API & CSV Batch**:
  - Send raw JSON payloads to `POST /api/intake/api` with `X-API-Source` and optional `Idempotency-Key` headers.
  - Import structured CSV batches (downloadable template provided) where every row passes through validation, normalization, deduplication, assignment, and SLA start.

---

## 4. Handling Validation Failures

When an incoming lead is missing mandatory fields or violates format/consistency/business rules:
1. Status is automatically set to **Validation Failed** and an exception (`Missing mandatory information` or `Invalid data`) is assigned to the **Lead Reviewer**.
2. Open the lead from **Central Lead Register** or **Exceptions**.
3. The red **Validation Failed** banner lists every diagnostic issue and highlights invalid inputs inline.
4. Correct the fields and click **Save Corrections & Re-Run Validation**. The workflow automatically resolves the validation exception and resumes **Duplicate Check → Auto-Assignment → SLA Start → Owner Notification**.

---

## 5. Resolving Duplicates Side-by-Side

Navigate to **Duplicate Review**:
1. Review each flagged **New Lead** side-by-side against the **Existing Master Lead** across Company, Contact, Email, Phone, Source, and Created Date, along with the highlighted **Rule Match Proof** (e.g., `"ABC SDN. BHD."` normalized to `"abc"` matching `"ABC Sdn Bhd"` + corporate email domain).
2. Enter optional audit notes and choose one of the four governed actions:
   - **Merge / Link**: Enriches the existing master record with any missing attributes/notes and closes the duplicate lead.
   - **Keep as New**: Clears the duplicate hold and triggers automatic assignment + SLA start.
   - **Reject**: Marks the incoming lead as `Rejected` and closes the duplicate exception.
   - **Mark as False Positive**: Records a false-positive audit marker and advances the lead through assignment + SLA start.

---

## 6. Managing Lead Lifecycle, SLA Countdown & Escalations

Inside any **Lead 360° Detail Page**:
- Track progress visually on the 8-stage **Lead Lifecycle Stepper**.
- Use **Advance Status** (`In Progress → Waiting for Customer → Qualified → Converted / Closed / Rejected`) — moving to `In Progress` automatically stamps **First Response Date/Time**, and closing stamps **Completion Date/Time**.
- Monitor the **SLA Countdown** progress bar and **Escalation Chain (`L0 Owner → L1 Team Lead → L2 Manager`)**. Team Leads and Administrators can reassign owners or manually escalate stalled leads with one click.

---

## 7. Management BI Dashboard & Audit History

- **Management BI** provides real-time **8 KPI Cards** and **6 Interactive Visuals** filterable dynamically by Region, Intake Channel, Product, and Segment.
- **Audit History** displays every automated flow action and human decision chronologically with instant search, actor filtering, and CSV export.
