# LeadFlow · Lead Consolidation MVP

LeadFlow consolidates web form, inbound email, and CRM or structured-file submissions into a single lead register. It validates each submission, queues potential duplicates for review, assigns cleared submissions, tracks first-response deadlines, and records decisions in a searchable audit history.

This is the Node.js and SQLite prototype on `feat/initial-prototype`. It translates the workflow in Leow Jin Tao’s [27-page proposal](pdf-1789187450588.pdf) into a locally runnable application. The [proposal analysis](docs/PROPOSAL_ANALYSIS.md) maps the printed page references to business rules and acceptance checks.

## Run the prototype

Use **Node.js 22.13 or newer**. The application uses Node’s native TypeScript execution, HTTP server, and SQLite module. The browser client is served directly from `public/`.

```bash
git clone --branch feat/initial-prototype https://github.com/LeowBrandon/Lead-Consolidation-MVP.git
cd Lead-Consolidation-MVP
npm start
```

Open `http://127.0.0.1:4000` in your browser. First startup creates the SQLite database and seeds 27 demo leads across different queues. Use the **Active Persona** selector in the sidebar to exercise the supported roles.

| Setting | Default | How it is used |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Loopback binding for local demo evaluation |
| `PORT` | `4000` | HTTP listener port |
| `DB_PATH` | `server/data/lead_consolidation.db` | SQLite file. Set to `:memory:` for a disposable demo state. |

```bash
npm run dev        # Restart on source changes
npm test           # Run engine and API regression tests
npm run benchmark  # Measure the synthetic intake workload
DB_PATH=:memory: npm start
```

`npm run seed:reset` replaces the default database with the demo dataset. Stop the server first and use this command only for disposable demo data. To retain a demo session, restart with the same file-backed `DB_PATH`.

### Walk through a lead

1. Open **Lead Intake** and choose **Valid Enterprise Cloud Lead**. Submit the form. Check the pipeline trace and open the assigned lead.
2. Submit the **Incomplete / Invalid Lead** preset. Its record remains visible under **Validation Failed** and has an exception. As a reviewer, correct the fields and revalidate it.
3. Submit the **Duplicate (ABC SDN. BHD.)** preset. Open **Duplicate Review** to inspect both records and the rule that matched them. Keeping a candidate as new or marking it as a false positive releases it to assignment.
4. Open an assigned lead. Changing its status to **In Progress** logs first response. Use **Notifications** and **Exceptions** to inspect SLA warnings and escalations in the seed dataset.
5. Open **Management BI** and apply region, intake channel, product, or segment filters. The KPI cards, plots, and CSV export use the selected population.
6. Switch personas to verify permitted actions and then open **Audit History** as a reviewer, team lead, or administrator to trace decisions.

## Workflow and architecture

```mermaid
flowchart LR
    A[Form / email / CRM / CSV] --> B[Capture and normalize]
    B --> C{Validation}
    C -->|Failure| D[Correction queue]
    D --> C
    C -->|Pass| E{Duplicate check}
    E -->|Candidate| F[Review queue]
    F -->|Keep or false positive| G[Assign owner]
    F -->|Merge or reject| H[Keep decision history]
    E -->|Unique| G
    G -->|Owner available| I[Start first-response SLA]
    G -->|No eligible owner| J[Assignment exception]
    I --> K[Notify, monitor and escalate]
    K --> L[Lifecycle, audit and dashboards]
    J --> L
```

| Proposal area | How the prototype implements it |
| --- | --- |
| Intake and register, pp. 2–4 | A single pipeline records source, channel, raw payload, and processing result. All intake paths use the same normalized lead model. CRM requests can supply an `Idempotency-Key` for retrying an already captured request. CSV supports quoted delimiters, escaped quotes, and multiline fields. Batch ingest accepts up to 500 records per request, with a 2 MiB HTTP body limit. |
| Validation, p. 5 | Six mandatory fields, contact formats, controlled vocabularies, and conditional business rules. Examples include requiring a region for enterprise or government leads and a phone number for critical priority. Invalid records retain diagnostics and can be corrected in place. |
| Duplicate review, p. 6 | Exact normalized email, or normalized company plus phone, gives high confidence. Company plus contact, or company plus a non-public email domain, gives medium confidence. Failed validation and pending review records are excluded as master candidates. The review records a merge or link, keep, reject, or false-positive decision. |
| Assignment, p. 7 | Active rules match product, region, and lead type in configured priority order. Availability and capacity constrain the eligible pool. Workload, round-robin recency, or priority-weighted utilization determines the owner. Missing capacity generates an exception. The team field follows the selected owner. |
| SLA and notifications, pp. 8–10 | The default first-response target is eight business hours, weekdays 09:00–17:00 UTC. Assignment starts the clock. The four-business-hour warning threshold and overdue escalation threshold are configurable. First response at the exact deadline is on time. Closed leads with no recorded response use their completion time. Business-hours duration excludes weekends, while breach uses the actual due timestamp. The scheduler evaluates active leads every 60 seconds. |
| Exceptions and operations, pp. 11–12 | The register supports search, queue presets, filters, CSV export, and lead detail. Exceptions capture lead, type, severity, owner, status, and resolution. The detail view shows ownership, deadline, exception and audit history, and intake context for eligible personas. |
| Management reporting, p. 13 | Eight KPI cards and charts cover source, ownership, ageing, SLA, funnel, and exception reasons. Open leads use the active workflow status list. SLA compliance is the share of deadline-tracked records whose current outcome is other than breached, including work still within target. Duplicate rate counts flagged or linked records in the filtered population. The funnel estimates progression from current status. |
| Audit and role model, pp. 14–15 | Workflow events record actor, role, action, lead, and timestamp. Lead Users have scoped register access. Reviewers manage validation and duplicates. Team Leads handle reassignment and escalation. Management can read business reports. Administrators manage rules and settings. |
| Technology and scope, pp. 16–23 | TypeScript workflow modules represent the proposed Power Automate logic. SQLite tables represent the register and related records. The ES module client represents the operational UI and management reporting. Connectors, tenant deployment, and business-user acceptance are separate work. |

Ageing uses elapsed time from capture with cutoffs at 24, 48, and 120 hours. The proposal’s final band is malformed in the PDF, and the prototype interprets it as over five days. The published implementation counts the second band through 48 hours and the third through 120 hours.

### Integration and data boundaries

The branch exposes endpoints for integrations and writes in-app notifications and delivery metadata. Connecting Microsoft Forms, a mailbox, a CRM, Dataverse, Power BI, or outbound email and Teams requires tenant configuration and credentials. The current code runs against local synthetic data.

Demo role selection uses `X-User-Id` and `X-User-Role` with an Administrator default. These headers emulate identities on a trusted machine. Keep the application on loopback with synthetic records. Production use requires verified authentication, server-derived roles, data-access review for free-text fields and audit content, and approved connector configuration.

## Screenshots

Captured in Chromium at 1440 × 1000 from the seeded running application. The intake screenshot shows a submission exercised through the browser.

| Screen | What to look for |
| --- | --- |
| [Operational workspace](screenshots/01-operational-dashboard.png) | Queue counts, register filters, and lead actions |
| [Lead detail and lifecycle](screenshots/02-lead-detail-lifecycle.png) | Ownership, progress, response SLA, and audit |
| [Validation correction](screenshots/03-validation-failed-correction.png) | Field errors and the revalidation path |
| [Multi-channel intake](screenshots/04-lead-intake-pipeline.png) | Form, email parser, API and batch tabs, and pipeline trace |
| [Duplicate review](screenshots/05-duplicate-review.png) | Candidate and master comparison with reviewer actions |
| [Exception management](screenshots/06-exception-management.png) | Blockers, severity, escalation state, and resolution |
| [Management BI](screenshots/07-management-bi-dashboard.png) | KPI cards, source and SLA views, and slicers |
| [Audit history](screenshots/08-audit-history.png) | Actor and event filters |
| [Rules and roles](screenshots/09-admin-rules-rbac.png) | SLA settings, assignment and availability controls |
| [Notifications](screenshots/10-notifications-escalations.png) | Assignment notices, reminders, and escalation history |

![Operational workspace and central lead register](screenshots/01-operational-dashboard.png)

![Management dashboard with lead and SLA metrics](screenshots/07-management-bi-dashboard.png)

## REST API

| Method and route | Purpose |
| --- | --- |
| `GET /api/health` | Check application readiness |
| `GET /api/auth/me`, `GET /api/auth/users` | Inspect current demo persona and role directory |
| `POST /api/intake/form` | Submit structured form fields |
| `POST /api/intake/email/preview`, `POST /api/intake/email` | Preview extraction and ingest an email payload |
| `POST /api/intake/api` | Submit a CRM record. Accepts `X-API-Source` and `Idempotency-Key`. |
| `POST /api/intake/batch` | Import `{records: [...]}` or `{format: "csv", content: "..."}` |
| `GET /api/intake/records` | Read recent intake metadata and raw payload where the role permits it |
| `GET /api/leads`, `GET /api/leads/:leadId` | Query register and detail. `format=csv` exports filtered rows. |
| `PATCH /api/leads/:leadId` | Change permitted status and detail fields |
| `POST /api/leads/:leadId/revalidate`, `/reassign`, `/escalate` | Reviewer and lead-owner workflow actions |
| `GET /api/duplicates`, `POST /api/duplicates/:leadId/resolve` | Reviewer queue and decisions. A record outside the queue returns 409 on resolution. |
| `GET /api/exceptions`, `PATCH /api/exceptions/:exceptionId` | Exception filtering and resolution |
| `GET /api/dashboard/operational`, `GET /api/dashboard/management` | Operational counts and management analytics |
| `GET /api/notifications`, `POST /api/sla/sweep` | Notification inbox and on-demand SLA sweep |
| `GET /api/audit` | Filter audit events or export CSV |
| `GET /api/admin/overview`, `PATCH /api/admin/config` | Inspect configuration and update effective SLA or assignment settings |
| `POST /api/admin/rules`, `PATCH /api/admin/rules/:id`, `DELETE /api/admin/rules/:id` | Manage prioritized assignment rules |
| `PATCH /api/admin/users/:userId` | Admin changes to owner availability and capacity |

Submit an API lead from the machine running the server.

```bash
curl --fail-with-body http://127.0.0.1:4000/api/intake/api \
  -H 'Content-Type: application/json' \
  -H 'X-API-Source: Local CRM demo' \
  -H 'Idempotency-Key: local-demo-001' \
  --data '{
    "lead_name": "Cloud readiness assessment",
    "company": "Example Systems Sdn Bhd",
    "contact_name": "Aina Example",
    "email": "aina@example.com",
    "country_region": "Malaysia",
    "product_interest": "Cloud",
    "lead_type": "Enterprise"
  }'
```

The response includes the intake ID, resulting lead and status, pipeline timings, and created exceptions or notifications. Retry with the same key to retrieve the existing record.

## Verification and performance

On Node.js 24.22.3, **21 automated tests passed**. Regressions cover malformed and multiline batches, SLA timing at the deadline and over long date spans, inconsistent SLA settings, duplicate master selection, and role-scoped intake access. Chromium loaded all ten captured screens and submitted a valid form lead through the UI. See [test evidence](docs/TEST_EVIDENCE.md).

The intake benchmark measures 1,000 synthetic pipeline calls using in-memory SQLite and no HTTP transport. Each version ran five times in alternating order on the same cloud machine. Median elapsed time fell from **497.3 ms** at `27dfb71` to **418.6 ms**, about **16% less elapsed time**. Equivalent median throughput was about 2,010 and 2,389 leads per second. This workload contains successful, duplicate, and invalid submissions. File persistence and deployment traffic have different costs.

SQLite query plans now use the partial email index for the exact-email lookup. The pipeline reuses its loaded settings for assignment, workload counts use the owner/status index, and business-hours calculations count whole weeks arithmetically.

## Repository layout and handover

| Path | Contents |
| --- | --- |
| `server/src/index.ts` | Listener, database startup, and SLA timer |
| `server/src/db/` | SQLite schema, connection, and synthetic seed data |
| `server/src/engine/` | Validation, normalization, duplicate detection, assignment, SLA, and pipeline |
| `server/src/routes/` | Intake, register, review, dashboards, notifications, and administration |
| `server/src/tests/` | Node test suites and benchmark harness |
| `shared/types.ts` | Domain vocabulary and role permissions |
| `public/` | Browser application, styling, and charts |
| `screenshots/` | Captured interface evidence |

Read the [user guide](docs/USER_GUIDE.md), [configuration guide](docs/CONFIGURATION_GUIDE.md), [data dictionary](docs/DATA_DICTIONARY.md), [architecture](docs/TECHNICAL_ARCHITECTURE.md), and [workflow reference](docs/WORKFLOW_DOCUMENTATION.md) for setup and handover details.
