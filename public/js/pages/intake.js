import { api } from '../api.js';
import { pipelineTraceHtml, statusBadge } from '../components.js';
import { icon } from '../icons.js';
import { downloadTextFile, esc } from '../utils.js';

const COUNTRIES = ['Malaysia', 'Singapore', 'Indonesia', 'Thailand', 'Vietnam', 'Philippines', 'APAC Regional'];
const INDUSTRIES = ['Financial Services', 'Healthcare', 'Manufacturing', 'Retail & E-Commerce', 'Technology', 'Energy & Utilities', 'Logistics & Supply Chain', 'Telecommunications', 'Public Sector', 'Professional Services'];
const PRODUCTS = ['Cloud', 'Security', 'Data', 'AI & Analytics', 'ERP / Enterprise Suite', 'Managed Services'];
const SOURCES = ['Web Form', 'Microsoft Form', 'Inbound Email', 'CRM Sync', 'API Integration', 'Partner Referral', 'Trade Event', 'Structured File Import'];

const SAMPLE_CSV = `lead_name,company,contact_name,email,phone,country_region,industry,product_interest,lead_type,priority,lead_description
Petronas Downstream Cloud Lake,Petronas Digital Sdn Bhd,Azizul Rahman,azizul.r@petronasdigital.com.my,+60 3-2331 5000,Malaysia,Energy & Utilities,Cloud,Enterprise,High,Batch synced cloud analytics project
Incomplete Partner Row,Orphan Logistics Sdn Bhd,,invalid-email-format,123,Malaysia,Logistics & Supply Chain,,Enterprise,Normal,Missing mandatory fields test row
ABC Redundant Sync,ABC SDN. BHD.,Jason Teoh,jason.teoh@abccorp.com.my,+60 12-388 4920,Malaysia,Manufacturing,Cloud,Enterprise,Normal,Triggers High-confidence exact email duplicate rule`;

export async function renderIntakePage(root, ctx) {
  let activeTab = 'form';
  let lastResult = null;
  let lastBatch = null;

  const canCreate = ctx.actor.permissions.includes('lead:create');

  function paint() {
    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Multi-Channel Lead Intake Hub</h1>
          <p class="page-subtitle">All 3 approved intake channels feed into one unified 9-step validation, normalization, deduplication, assignment, and SLA pipeline.</p>
        </div>
        <div class="tabs" role="tablist">
          <button type="button" class="tab-btn ${activeTab === 'form' ? 'active' : ''}" data-tab="form">${icon('fileText', 14)} Channel 1: Web Form</button>
          <button type="button" class="tab-btn ${activeTab === 'email' ? 'active' : ''}" data-tab="email">${icon('mail', 14)} Channel 2: Email Parser</button>
          <button type="button" class="tab-btn ${activeTab === 'api' ? 'active' : ''}" data-tab="api">${icon('code', 14)} Channel 3: API &amp; Batch</button>
        </div>
      </div>

      ${
        !canCreate
          ? `<div class="alert-banner alert-amber">${icon('shield', 18)} <div><strong>Read-Only Role (${esc(ctx.actor.role)})</strong> — Management role cannot submit new leads. Switch persona in the sidebar to test intake channels.</div></div>`
          : ''
      }

      <div class="detail-grid">
        <div class="detail-stack">
          ${activeTab === 'form' ? renderFormChannel(canCreate) : activeTab === 'email' ? renderEmailChannel(canCreate) : renderApiChannel(canCreate)}
        </div>

        <div class="detail-stack">
          <section class="card">
            <div class="card-header">
              <div>
                <div class="card-title">${icon('zap', 16)} Live Common Intake Pipeline</div>
                <div class="card-subtitle">Real-time execution trace across all 9 workflow steps</div>
              </div>
              ${lastResult ? statusBadge(lastResult.lead.status) : `<span class="badge badge-slate">Ready</span>`}
            </div>
            <div class="card-body">
              ${
                lastResult
                  ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;padding:10px 12px;background:var(--bg-surface-subtle);border-radius:var(--radius-sm);border:1px solid var(--border-subtle);">
                      <div>
                        <span class="mono" style="font-weight:700;color:var(--brand-600);">${esc(lastResult.lead.lead_id)}</span>
                        <span style="margin-left:8px;font-weight:600;">${esc(lastResult.lead.company || lastResult.lead.lead_name)}</span>
                      </div>
                      <button id="open-created-lead" class="btn btn-secondary btn-sm" type="button">Inspect Lead →</button>
                    </div>
                    ${pipelineTraceHtml(lastResult.pipeline, lastResult.total_ms)}`
                  : lastBatch
                    ? renderBatchSummary(lastBatch)
                    : `<div class="pipeline-steps">
                        ${[
                          '1. Lead Received -> Create Intake Record',
                          '2. Normalize Data (Company, Email, Phone, Vocab)',
                          '3. Validate Mandatory Fields & Business Rules',
                          '4. Check Duplicate (4 Indexed Matching Rules)',
                          '5. Create Master Record in Lead Register',
                          '6. Assign Owner (Rules + Load Balancing)',
                          '7. Start Business-Hours SLA Clock (8h)',
                          '8. Notify Owner / Reviewer & Log Audit Trail',
                        ]
                          .map(
                            (label) => `<div class="pipeline-row">
                            <span style="color:var(--ink-faint);">${icon('check', 14)}</span>
                            <span style="color:var(--ink-secondary);">${esc(label)}</span>
                          </div>`,
                          )
                          .join('')}
                      </div>`
              }
            </div>
          </section>
        </div>
      </div>
    `;

    root.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        paint();
      });
    });

    root.querySelector('#open-created-lead')?.addEventListener('click', () => {
      if (lastResult) ctx.navigate('lead', { leadId: lastResult.lead.lead_id });
    });

    if (activeTab === 'form') wireFormEvents();
    if (activeTab === 'email') wireEmailEvents();
    if (activeTab === 'api') wireApiEvents();
  }

  function wireFormEvents() {
    const form = root.querySelector('#web-intake-form');
    if (!form) return;

    const fillForm = (vals) => {
      for (const [k, v] of Object.entries(vals)) {
        const el = form.querySelector(`[name="${k}"]`);
        if (el) el.value = v;
      }
    };

    root.querySelector('#preset-valid')?.addEventListener('click', () =>
      fillForm({
        lead_name: 'Maybank Regional AI Analytics Hub',
        company: 'Malayan Banking Group Bhd',
        contact_name: 'Hafizuddin Zainal',
        email: `hafiz.zainal.${Date.now().toString().slice(-4)}@maybankgroup.com.my`,
        phone: '+60 3-2070 8833',
        country_region: 'Malaysia',
        industry: 'Financial Services',
        product_interest: 'Cloud',
        lead_type: 'Enterprise',
        priority: 'High',
        lead_source: 'Microsoft Form',
        lead_description: 'Enterprise cloud lakehouse and regional fraud analytics consolidation.',
      }),
    );

    root.querySelector('#preset-invalid')?.addEventListener('click', () =>
      fillForm({
        lead_name: '',
        company: 'Incomplete Ventures Sdn Bhd',
        contact_name: '',
        email: 'bad-email-address',
        phone: '1234',
        country_region: '',
        industry: 'Technology',
        product_interest: '',
        lead_type: 'Enterprise',
        priority: 'Critical',
        lead_source: 'Web Form',
        lead_description: 'Test missing mandatory fields, bad email, short phone, and missing country.',
      }),
    );

    root.querySelector('#preset-dup')?.addEventListener('click', () =>
      fillForm({
        lead_name: 'ABC Cloud Security Add-On',
        company: 'ABC SDN. BHD.',
        contact_name: 'Derek Tan',
        email: 'derek.tan@abccorp.com.my',
        phone: '+60 12-388 4920',
        country_region: 'Malaysia',
        industry: 'Manufacturing',
        product_interest: 'Cloud',
        lead_type: 'Enterprise',
        priority: 'Normal',
        lead_source: 'Web Form',
        lead_description: 'Triggers normalized company ("ABC SDN. BHD." -> "abc") + phone/domain duplicate check.',
      }),
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(form).entries());
      try {
        lastBatch = null;
        lastResult = await api.submitFormLead(payload);
        ctx.toast(`Channel 1 processed ${lastResult.lead.lead_id} -> ${lastResult.lead.status} (${lastResult.total_ms} ms).`, 'success');
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });
  }

  function wireEmailEvents() {
    const form = root.querySelector('#email-intake-form');
    if (!form) return;

    const setEmail = (from, subject, body) => {
      form.querySelector('[name="from"]').value = from;
      form.querySelector('[name="subject"]').value = subject;
      form.querySelector('[name="body"]').value = body;
    };

    root.querySelector('#email-tpl-valid')?.addEventListener('click', () =>
      setEmail(
        'Cheryl Lim <cheryl.lim@singtelenterprise.com.sg>',
        'Urgent: Cloud Security Posture Assessment',
        `Hello Sales Team,\n\nCompany: SingTel Enterprise Solutions Pte Ltd\nContact Name: Cheryl Lim\nEmail: cheryl.${Date.now().toString().slice(-4)}@singtelenterprise.com.sg\nPhone: +65 6838 2200\nCountry / Region: Singapore\nIndustry: Telecommunications\nProduct: Security\nLead Type: Enterprise\nNotes: Requesting proposal for unified cloud security posture management across 3 APAC regions.`,
      ),
    );

    root.querySelector('#email-tpl-incomplete')?.addEventListener('click', () =>
      setEmail(
        'unknown@random-sender.net',
        'Quick pricing question',
        `Hi there,\nCan someone send me a quote for software? Thanks.`,
      ),
    );

    root.querySelector('#email-preview-btn')?.addEventListener('click', async () => {
      const payload = Object.fromEntries(new FormData(form).entries());
      const res = await api.previewEmailLead(payload);
      const box = root.querySelector('#email-preview-output');
      if (box) {
        box.style.display = 'block';
        box.textContent = JSON.stringify(res.extracted, null, 2);
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(form).entries());
      try {
        lastBatch = null;
        lastResult = await api.submitEmailLead(payload);
        ctx.toast(`Channel 2 Email parsed -> ${lastResult.lead.lead_id} (${lastResult.lead.status}).`, 'success');
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });
  }

  function wireApiEvents() {
    root.querySelector('#api-send-btn')?.addEventListener('click', async () => {
      const raw = root.querySelector('#api-json-input')?.value || '{}';
      const sourceSys = root.querySelector('#api-source-sys')?.value || 'Dynamics365';
      const idemKey = root.querySelector('#api-idem-key')?.value?.trim();
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        ctx.toast('Invalid JSON payload syntax.', 'error');
        return;
      }
      try {
        lastBatch = null;
        const headers = { 'X-API-Source': sourceSys };
        if (idemKey) headers['Idempotency-Key'] = idemKey;
        lastResult = await api.submitApiLead(parsed, headers);
        ctx.toast(`Channel 3 API processed ${lastResult.lead.lead_id} (${lastResult.lead.status}).`, 'success');
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });

    root.querySelector('#batch-download-tpl')?.addEventListener('click', () => {
      downloadTextFile('lead-intake-template.csv', SAMPLE_CSV);
    });

    root.querySelector('#batch-import-btn')?.addEventListener('click', async () => {
      const csvText = root.querySelector('#batch-csv-input')?.value || '';
      try {
        lastResult = null;
        lastBatch = await api.submitBatchLeads({ format: 'csv', content: csvText });
        ctx.toast(
          `Batch imported ${lastBatch.summary.total} rows: ${lastBatch.summary.assigned} assigned, ${lastBatch.summary.validationFailed} validation failed, ${lastBatch.summary.duplicateReview} duplicate flagged.`,
          'success',
        );
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });
  }

  paint();
}

function renderFormChannel(canCreate) {
  return `<section class="card">
    <div class="card-header">
      <div>
        <div class="card-title">${icon('fileText', 16)} Channel 1 — Web / Microsoft Form</div>
        <div class="card-subtitle">Mandatory fields marked with *. Use one-click presets to verify validation, deduplication, and routing.</div>
      </div>
    </div>
    <div class="card-body">
      <div class="preset-row">
        <span style="font-size:12px;font-weight:600;color:var(--ink-muted);">Quick Test Scenarios:</span>
        <button type="button" id="preset-valid" class="preset-chip">✓ Valid Enterprise Cloud Lead</button>
        <button type="button" id="preset-invalid" class="preset-chip">✕ Incomplete / Invalid Lead</button>
        <button type="button" id="preset-dup" class="preset-chip">⚑ Duplicate (ABC SDN. BHD.)</button>
      </div>
      <form id="web-intake-form" class="form-grid">
        <div class="form-group">
          <label class="form-label">Lead Name <span class="req-star">*</span></label>
          <input name="lead_name" class="form-control" placeholder="e.g. Regional Cloud Migration" />
        </div>
        <div class="form-group">
          <label class="form-label">Company / Organization <span class="req-star">*</span></label>
          <input name="company" class="form-control" placeholder="e.g. Horizon Holdings Sdn Bhd" />
        </div>
        <div class="form-group">
          <label class="form-label">Contact Name <span class="req-star">*</span></label>
          <input name="contact_name" class="form-control" placeholder="e.g. Nurul Iman" />
        </div>
        <div class="form-group">
          <label class="form-label">Email <span class="req-star">*</span></label>
          <input name="email" class="form-control" placeholder="name@company.com.my" />
        </div>
        <div class="form-group">
          <label class="form-label">Phone</label>
          <input name="phone" class="form-control" placeholder="+60 12-345 6789" />
        </div>
        <div class="form-group">
          <label class="form-label">Country / Region</label>
          <select name="country_region" class="form-control">
            <option value="">Select approved region...</option>
            ${COUNTRIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Product / Service Interest <span class="req-star">*</span></label>
          <select name="product_interest" class="form-control">
            <option value="">Select standardized product...</option>
            ${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Lead Source <span class="req-star">*</span></label>
          <select name="lead_source" class="form-control">
            ${SOURCES.map((s) => `<option value="${esc(s)}" ${s === 'Web Form' ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Industry</label>
          <select name="industry" class="form-control">
            <option value="">Select industry...</option>
            ${INDUSTRIES.map((i) => `<option value="${esc(i)}">${esc(i)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Lead Type &amp; Priority</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <select name="lead_type" class="form-control">
              <option value="Enterprise">Enterprise</option>
              <option value="SME">SME</option>
              <option value="Government">Government</option>
            </select>
            <select name="priority" class="form-control">
              <option value="Normal">Normal</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
              <option value="Low">Low</option>
            </select>
          </div>
        </div>
        <div class="form-group full">
          <label class="form-label">Lead Description</label>
          <textarea name="lead_description" class="form-control" placeholder="Scope, timeline, compliance requirements, and customer context..."></textarea>
        </div>
        <div class="form-group full" style="flex-direction:row;justify-content:flex-end;">
          <button type="submit" class="btn btn-primary" ${!canCreate ? 'disabled' : ''}>${icon('zap', 15)} Submit via Controlled Workflow</button>
        </div>
      </form>
    </div>
  </section>`;
}

function renderEmailChannel(canCreate) {
  return `<section class="card">
    <div class="card-header">
      <div>
        <div class="card-title">${icon('mail', 16)} Channel 2 — Automated Inbound Email Extractor</div>
        <div class="card-subtitle">Simulates monitored shared mailbox ingestion extracting lead fields from structured or free-text emails.</div>
      </div>
    </div>
    <div class="card-body">
      <div class="preset-row">
        <span style="font-size:12px;font-weight:600;color:var(--ink-muted);">Sample Emails:</span>
        <button type="button" id="email-tpl-valid" class="preset-chip">✓ Structured Enterprise Email</button>
        <button type="button" id="email-tpl-incomplete" class="preset-chip">✕ Unstructured Incomplete Email</button>
      </div>
      <form id="email-intake-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">From Header</label>
          <input name="from" class="form-control" value="Cheryl Lim <cheryl.lim@singtelenterprise.com.sg>" />
        </div>
        <div class="form-group full">
          <label class="form-label">Email Subject</label>
          <input name="subject" class="form-control" value="Enterprise Data Warehouse Modernization Inquiry" />
        </div>
        <div class="form-group full">
          <label class="form-label">Raw Email Body</label>
          <textarea name="body" class="form-control" style="min-height:150px;font-family:var(--font-mono);font-size:12.5px;">Hi Team,
Company: SingTel Enterprise Solutions Pte Ltd
Contact Name: Cheryl Lim
Email: cheryl.lim@singtelenterprise.com.sg
Phone: +65 6838 2200
Region: Singapore
Industry: Telecommunications
Product: Data
Lead Type: Enterprise
Notes: Looking to consolidate 6 regional BI warehouses into a governed data platform.</textarea>
        </div>
        <div class="form-group full" style="flex-direction:row;justify-content:flex-end;gap:10px;">
          <button type="button" id="email-preview-btn" class="btn btn-secondary">Preview Extracted Fields</button>
          <button type="submit" class="btn btn-primary" ${!canCreate ? 'disabled' : ''}>${icon('mail', 15)} Ingest Inbound Email</button>
        </div>
      </form>
      <pre id="email-preview-output" class="code-block" style="display:none;margin-top:14px;"></pre>
    </div>
  </section>`;
}

function renderApiChannel(canCreate) {
  const sampleJson = JSON.stringify(
    {
      lead_name: 'DBS Regional Cloud FinOps Sync',
      company: 'DBS Technology Services Pte Ltd',
      contact_name: 'Marcus Chua',
      email: 'marcus.chua@dbstech.com.sg',
      phone: '+65 6878 8888',
      country_region: 'Singapore',
      industry: 'Financial Services',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'CRM Sync',
      lead_description: 'Synced via Dynamics 365 webhook connector.',
    },
    null,
    2,
  );

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <div class="card-title">${icon('code', 16)} Channel 3A — Existing System / CRM REST API</div>
          <div class="card-subtitle">POST <span class="mono">/api/intake/api</span> with idempotency key &amp; source system headers</div>
        </div>
      </div>
      <div class="card-body">
        <div class="form-grid" style="margin-bottom:12px;">
          <div class="form-group">
            <label class="form-label">X-API-Source Header</label>
            <input id="api-source-sys" class="form-control" value="Dynamics365" />
          </div>
          <div class="form-group">
            <label class="form-label">Idempotency-Key (Optional)</label>
            <input id="api-idem-key" class="form-control mono" placeholder="e.g. crm-evt-2026-0912" />
          </div>
          <div class="form-group full">
            <label class="form-label">JSON Request Payload</label>
            <textarea id="api-json-input" class="form-control mono" style="min-height:170px;font-size:12px;">${esc(sampleJson)}</textarea>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" id="api-send-btn" class="btn btn-primary" ${!canCreate ? 'disabled' : ''}>${icon('zap', 15)} Send API Payload</button>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <div class="card-title">${icon('upload', 16)} Channel 3B — Structured File Batch Import (CSV)</div>
          <div class="card-subtitle">Every row runs through the full validation, deduplication, assignment, and SLA pipeline.</div>
        </div>
        <button type="button" id="batch-download-tpl" class="btn btn-secondary btn-sm">${icon('download', 14)} Download CSV Template</button>
      </div>
      <div class="card-body">
        <textarea id="batch-csv-input" class="form-control mono" style="min-height:125px;font-size:11.5px;margin-bottom:12px;">${esc(SAMPLE_CSV)}</textarea>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" id="batch-import-btn" class="btn btn-primary" ${!canCreate ? 'disabled' : ''}>${icon('upload', 15)} Process CSV Batch</button>
        </div>
      </div>
    </section>
  `;
}

function renderBatchSummary(batch) {
  return `
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:14px;">
      <div class="kpi-card"><div class="kpi-label">Total Rows</div><div class="kpi-value" style="font-size:22px;">${batch.summary.total}</div></div>
      <div class="kpi-card"><div class="kpi-label">Auto-Assigned</div><div class="kpi-value" style="font-size:22px;color:var(--green-600);">${batch.summary.assigned}</div></div>
      <div class="kpi-card"><div class="kpi-label">Validation Failed</div><div class="kpi-value" style="font-size:22px;color:var(--red-600);">${batch.summary.validationFailed}</div></div>
      <div class="kpi-card"><div class="kpi-label">Duplicate Flagged</div><div class="kpi-value" style="font-size:22px;color:var(--amber-600);">${batch.summary.duplicateReview}</div></div>
    </div>
    <div class="pipeline-steps">
      ${batch.results
        .map(
          (r) => `<div class="pipeline-row ${r.lead.status === 'Assigned' ? 'passed' : r.lead.status === 'Duplicate Review' ? 'flagged' : 'failed'}">
          <div style="flex:1;">
            <strong class="mono">${esc(r.lead.lead_id)}</strong> · ${esc(r.lead.company || r.lead.lead_name)}
            <div style="font-size:11.5px;margin-top:2px;">Status: <strong>${esc(r.lead.status)}</strong> · Owner: ${esc(r.lead.assigned_owner_name || 'Pending')} (${r.total_ms} ms)</div>
          </div>
        </div>`,
        )
        .join('')}
    </div>
  `;
}
