# Test Evidence Report — Lead Consolidation MVP

> **Phase 5 Handover Deliverable** — Formal Verification Evidence Aligned with Proposal Section 19 (Testing Strategy)

---

## 1. Execution Summary

- **Test Runner**: Node.js v22.23.5 Built-in Test Runner (`npm test`) + Headless Chromium Playwright E2E UI Audit
- **Automated Test Suites**: `5` suites (`server/src/tests/engine.test.ts` & `server/src/tests/workflow.test.ts`)
- **Total Automated Cases Executed**: `21 / 21` **PASSED** (`0` failures, `0` skipped, total runtime `1.13 s`)
- **Browser Console / Network Errors**: `0` console errors, `0` uncaught exceptions, `0` HTTP ≥ 400 errors across all 10 UI views
- **Performance Benchmark (`npm run benchmark`)**: `1,000` leads processed end-to-end in `418.6 ms median of five runs` (**approximately 2,389 leads/sec** with in-memory SQLite)

---

## 2. Formal Functional, Integration, Workflow & Security Test Matrix

| Test Case ID | Category | Scenario | Expected Result | Actual Result | Status | Evidence / Reference | Defect Ref |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-01** | Functional & Workflow E2E | Valid lead captured via Channel 1 Web Form and progressed through full lifecycle to `Converted` | Lead passes validation, no duplicate, auto-assigned to `Cloud Specialist` with backup owner, 8h SLA started, `New Lead` notification sent, `first_response_at` & `completion_at` stamped, SLA marked `Met`, ≥ 8 audit events logged | Exact match: Status `Assigned` → `In Progress` → `Waiting for Customer` → `Qualified` → `Converted`, SLA `Met`, 9+ audit logs verified (`31.2 ms`) | **PASS** | `workflow.test.ts` + [04-lead-intake-pipeline.png](../screenshots/04-lead-intake-pipeline.png) | None |
| **TC-02** | Functional | Missing mandatory fields (`Lead Name`, `Contact Name`, `Product Interest`) | Lead marked `Validation Failed`, `Missing mandatory information` exception opened, Lead Reviewer notified, SLA paused | Exact match: Status `Validation Failed`, `exception_flag = true`, `Missing mandatory information` exception created, `Validation Failed` notification sent | **PASS** | `workflow.test.ts` + [03-validation-failed-correction.png](../screenshots/03-validation-failed-correction.png) | None |
| **TC-03** | Functional | Invalid email format, malformed phone, vocabulary mismatch, & Government free-email business rule | Rejected by validator with structured `Format`, `Data Consistency`, and `Business Rule` diagnostics; `Invalid data` exception created | Exact match: All 4 validation categories returned precise field-level errors and created `Invalid data` exception | **PASS** | `engine.test.ts` & `workflow.test.ts` | None |
| **TC-04** | Functional | Duplicate lead detection (Exact Email High-confidence & Normalized `"ABC SDN. BHD."` vs `"ABC Sdn Bhd"` + Domain Medium-confidence) | Both flagged as `Duplicate Review`, matched to master lead ID, `Possible duplicate` exception opened; `Merge / Link` consolidates into master lead | Exact match: `"ABC SDN. BHD."` normalized to `"abc"` matched `"ABC Sdn Bhd"` (`Medium`); exact email matched (`High`); `Merge / Link` enriched master & closed duplicate | **PASS** | `workflow.test.ts` + [05-duplicate-review.png](../screenshots/05-duplicate-review.png) | None |
| **TC-05** | Functional | False duplicate handling (`Mark as False Positive`) | Duplicate flag cleared, `false_positive_flag = true`, exception resolved, lead automatically resumes Assignment + SLA Start | Exact match: Lead transitioned to `Assigned`, `false_positive_flag = true`, audit log recorded reviewer decision | **PASS** | `workflow.test.ts` | None |
| **TC-06** | Functional | Automated assignment & load balancing across multiple eligible owners | Two consecutive Cloud leads distributed across distinct `Cloud Specialist` owners with workload round-robin + backup owner assigned | Exact match: `assigned_owner_id` balanced across `Wei Lun Chong` and `Chloe Ong` | **PASS** | `workflow.test.ts` + [09-admin-rules-rbac.png](../screenshots/09-admin-rules-rbac.png) | None |
| **TC-07** | Functional | Assignment failure (all eligible owners marked unavailable / out of office) | Lead stays `New` with `exception_flag = true`, `No owner available` exception opened, `Assignment Failure` alert sent to Team Lead | Exact match: Status `New`, `No owner available` exception created, Team Lead notified | **PASS** | `workflow.test.ts` | None |
| **TC-08** | Functional | Business-hours SLA calculator (`Mon 09:00 + 8h = Mon 17:00`) & Approaching SLA (`≤ 4h` left) | SLA due computed strictly within Mon–Fri 09:00–17:00; sweep marks lead `Approaching SLA` (Amber) and sends owner reminder once | Exact match: `2026-12-07T17:00:00.000Z`, weekend rollover verified (`Fri 14:00 + 8h = Mon 14:00`), `approachingTriggered = 1` | **PASS** | `engine.test.ts` & `workflow.test.ts` | None |
| **TC-09** | Functional | SLA Breach & L2 Management Escalation (`Owner → Team Lead → Department Manager`) | Overdue lead marked `Breached` (Red), `SLA breach` exception opened, Owner + Team Lead notified; ≥ 4h overdue triggers L2 escalation to Management | Exact match: `sla_status = Breached`, `escalation_level = 2`, exception escalated to `Critical`, Management notified | **PASS** | `workflow.test.ts` + [02-lead-detail-lifecycle.png](../screenshots/02-lead-detail-lifecycle.png) | None |
| **TC-10** | Functional | Exception resolution via inline correction & revalidation | Reviewer fixes missing mandatory fields → revalidation clears exception, sets `validation_status = Revalidated`, routes to `Data Specialist` | Exact match: Status transitioned `Validation Failed → Assigned`, `exception_flag = false`, validation exception marked `Resolved` | **PASS** | `workflow.test.ts` + [06-exception-management.png](../screenshots/06-exception-management.png) | None |
| **INT-01** | Integration | Channel 2 Inbound Email Parser extracts structured & natural email content | Extracts `company`, `contact_name`, `email`, `phone`, `country_region`, `product_interest`, `priority` and executes unified pipeline | Exact match across unit and browser live preview tests | **PASS** | `engine.test.ts` + Playwright UI check | None |
| **INT-02** | Integration | Channel 3 REST API Idempotency (`Idempotency-Key`) & CSV Batch Import | Duplicate API replay returns original `lead_id`; CSV batch routes valid rows to `Assigned` and incomplete rows to `Validation Failed` | Exact match: idempotent replay matched original `lead_id`; CSV batch summary verified (`1 assigned`, `1 validationFailed`) | **PASS** | `workflow.test.ts` | None |
| **SEC-01** | Security / RBAC | 5-Role access boundaries & Management PII masking | `Lead User` blocked (`403`) from Management BI & Admin config; `Management` blocked (`403`) from mutations & receives masked phone/email; `Administrator` permitted config edits | Exact match: HTTP `403` enforced on restricted endpoints; Management PII masked (`•••• ••9912`, `na•••@meridianbank.com.my`); Admin `200 OK` | **PASS** | `workflow.test.ts` + [09-admin-rules-rbac.png](../screenshots/09-admin-rules-rbac.png) | None |
| **UAT-01** | UAT / Visual | Full-page visual & runtime verification across all 10 application views in headless Chromium | All 6 operational queues, 8 BI KPIs, 6 SVG charts, side-by-side duplicate screen, audit history, and admin tables render with 0 errors | Exact match: 10 retina screenshots captured cleanly with 0 console/page/HTTP errors | **PASS** | [screenshots/](../screenshots/) | None |


## Regression checks on the updated prototype

| Check | Observed outcome |
| --- | --- |
| Deadline and calendar | One millisecond before deadline remains in warning. A late close over the weekend remains breached. Exact on-time response is met. Whole-year business-hour totals are exact. |
| CSV and JSON batches | Quoted commas, quotes, and embedded newlines stay in one record. Invalid quoting and non-object JSON rows return 400 and produce no intake records. |
| SLA configuration | An invalid effective business window returns 400 and retains existing settings. |
| Duplicate workflow | A failed record cannot become a master. Action on a record outside the review queue returns 409. Lead Users cannot read the duplicate-review queue. |
| Raw intake visibility | Management can read intake metadata. Raw intake payload and normalized contact fields are withheld from the Management detail response. |
| Browser smoke check | All ten documented screenshots rendered at 1440 × 1000. The valid form submitted through Chromium and returned an assigned lead. |
| Performance comparison | Alternating five samples per version, median decreased from 497.3 ms at `27dfb71` to 418.6 ms for 1,000 synthetic calls. |

The tests use demo personas and local records. Business-user UAT and live connector verification require the target tenant.
