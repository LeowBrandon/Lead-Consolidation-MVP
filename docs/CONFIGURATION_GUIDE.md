# Configuration & Deployment Guide — Lead Consolidation MVP

> **Phase 5 Handover Deliverable** — Environment Setup, Runtime Configuration & Operational Maintenance

---

## 1. Prerequisites

- **Node.js ≥ 22.13.0** (includes native TypeScript execution, `node:sqlite`, `node:zlib`, and `node:test`).
- **Zero external packages required** — no `npm install` or build toolchain needed.

---

## 2. Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | HTTP port for both API (`/api/*`) and SPA UI (`/`) |
| `HOST` | `127.0.0.1` | Network interface bind address |
| `DB_PATH` | `server/data/lead_consolidation.db` | Persistent SQLite WAL database file location |

Example custom startup:

```bash
PORT=8080 DB_PATH=/var/data/leads.db npm start
```

---

## 3. Available NPM Scripts

| Command | Purpose |
| :--- | :--- |
| `npm start` | Launch production server with persistent SQLite DB, auto-seeding on first boot, and 60-second background SLA monitor |
| `npm run dev` | Run with native Node `--watch` auto-reload during development |
| `npm test` | Execute full 17-test automated Unit, Functional, Integration, Workflow, and RBAC test suite |
| `npm run benchmark` | Run 1,000-lead end-to-end throughput & latency performance benchmark |
| `npm run seed:reset` | Wipe runtime database and re-seed pristine 26-lead APAC enterprise demo dataset |

---

## 4. Runtime Business Configuration (Admin UI & API)

Administrators can configure workflow parameters live via **Rules & RBAC** (`/#/admin`) or `PATCH /api/admin/config`:

- **Default SLA Target**: `8` business hours (Critical priority automatically uses 50% of default target, minimum 2 hours).
- **Approaching SLA Warning Threshold**: `4` business hours remaining before SLA due time.
- **Escalation Threshold**: `4` business hours overdue before automatic L2 escalation to Management.
- **Business Hours Window**: `09:00–17:00 UTC`, Monday–Friday (weekends and after-hours automatically skipped).
- **Load Balancing Strategy**:
  - `workload_round_robin` *(default)*: Lowest active lead count first, tie-broken by oldest `last_assigned_at`.
  - `round_robin`: Strict rotation based on `last_assigned_at`.
  - `priority_weighted`: Assigns `Critical` and `High` leads to lowest capacity utilization ratio.

---

## 5. Integrating External Systems (Channel 3 REST Webhook)

External CRMs (Dynamics 365, Salesforce, HubSpot, Power Automate HTTP action) can push leads directly:

```bash
curl -X POST http://localhost:4000/api/intake/api \
  -H "Content-Type: application/json" \
  -H "X-API-Source: Dynamics365" \
  -H "Idempotency-Key: d365-lead-90482" \
  -d '{
    "lead_name": "Regional Cloud Security Expansion",
    "company": "Pacific Holdings Sdn Bhd",
    "contact_name": "Aisha Rahman",
    "email": "aisha@pacificholdings.com.my",
    "phone": "+60 3-2111 4500",
    "country_region": "Malaysia",
    "industry": "Financial Services",
    "product_interest": "Security",
    "lead_type": "Enterprise",
    "priority": "High"
  }'
```

Providing `Idempotency-Key` guarantees safe retries without creating duplicate records if a network retry occurs.
