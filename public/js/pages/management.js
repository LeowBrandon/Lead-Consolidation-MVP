import { api } from '../api.js';
import {
  renderAgeingColumnChart,
  renderExceptionAnalysisChart,
  renderOwnerWorkloadChart,
  renderSlaDonutChart,
  renderSourceBarChart,
  renderStatusFunnelChart,
} from '../charts.js';
import { icon } from '../icons.js';
import { esc } from '../utils.js';

const REGIONS = ['All', 'Malaysia', 'Singapore', 'Indonesia', 'Thailand', 'Vietnam', 'Philippines', 'APAC Regional'];
const CHANNELS = ['All', 'Web Form', 'Email', 'API / CRM'];
const PRODUCTS = ['All', 'Cloud', 'Security', 'Data', 'AI & Analytics', 'ERP / Enterprise Suite', 'Managed Services'];
const LEAD_TYPES = ['All', 'Enterprise', 'SME', 'Government'];

export async function renderManagementPage(root, ctx) {
  const filters = { region: 'All', channel: 'All', product: 'All', lead_type: 'All' };

  async function paint() {
    if (!ctx.actor.permissions.includes('dashboard:management')) {
      root.innerHTML = `<div class="card"><div class="empty-state">
        ${icon('shield', 34)}
        <h3>Management Dashboard Restricted</h3>
        <p>Your active role (<strong>${esc(ctx.actor.role)}</strong>) does not have <code>dashboard:management</code> access. Switch to <strong>Team Lead</strong>, <strong>Management</strong>, or <strong>Administrator</strong> in the sidebar.</p>
      </div></div>`;
      return;
    }

    const data = await api.getManagementAnalytics(filters);
    const k = data.kpis;
    const hasFilter = Object.values(filters).some((v) => v !== 'All');

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Management BI Dashboard</h1>
          <p class="page-subtitle">Real-time executive visibility into pipeline volume, workload distribution, ageing, SLA compliance, conversion funnel, and exception blockers.</p>
        </div>
        <div class="page-actions">
          ${hasFilter ? `<button id="bi-reset-btn" class="btn btn-secondary btn-sm" type="button">Reset Slicers</button>` : ''}
          <button id="bi-refresh-btn" class="btn btn-secondary btn-sm" type="button">${icon('refresh', 14)} Refresh Data</button>
        </div>
      </div>

      <!-- Interactive BI Slicer Bar -->
      <section class="card" style="margin-bottom:18px;">
        <div class="filter-bar" style="border-bottom:none;border-radius:var(--radius-lg);">
          <span style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-muted);">Slicers:</span>
          <select id="bi-region" class="filter-select">${REGIONS.map((v) => `<option value="${esc(v)}" ${filters.region === v ? 'selected' : ''}>Region: ${esc(v)}</option>`).join('')}</select>
          <select id="bi-channel" class="filter-select">${CHANNELS.map((v) => `<option value="${esc(v)}" ${filters.channel === v ? 'selected' : ''}>Channel: ${esc(v)}</option>`).join('')}</select>
          <select id="bi-product" class="filter-select">${PRODUCTS.map((v) => `<option value="${esc(v)}" ${filters.product === v ? 'selected' : ''}>Product: ${esc(v)}</option>`).join('')}</select>
          <select id="bi-type" class="filter-select">${LEAD_TYPES.map((v) => `<option value="${esc(v)}" ${filters.lead_type === v ? 'selected' : ''}>Segment: ${esc(v)}</option>`).join('')}</select>
        </div>
      </section>

      <!-- 8 Exact Management KPI Cards (PDF Page 13) -->
      <section class="kpi-grid" aria-label="Executive Key Performance Indicators">
        <div class="kpi-card">
          <div class="kpi-label">Total Leads <span>${icon('layers', 15)}</span></div>
          <div class="kpi-value">${k.totalLeads}</div>
          <div class="kpi-meta">Consolidated across 3 channels</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">New Leads (24h) <span style="color:var(--sky-600);">${icon('inbox', 15)}</span></div>
          <div class="kpi-value" style="color:var(--sky-700);">${k.newLeads}</div>
          <div class="kpi-meta">Fresh intake &amp; unworked</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Assigned Leads <span style="color:var(--brand-600);">${icon('users', 15)}</span></div>
          <div class="kpi-value" style="color:var(--brand-600);">${k.assignedLeads}</div>
          <div class="kpi-meta">Explicit owner accountability</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Open Leads <span style="color:var(--amber-600);">${icon('clock', 15)}</span></div>
          <div class="kpi-value">${k.openLeads}</div>
          <div class="kpi-meta">Active in pipeline lifecycle</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Converted Leads <span style="color:var(--green-600);">${icon('checkCircle', 15)}</span></div>
          <div class="kpi-value" style="color:var(--green-600);">${k.convertedLeads}</div>
          <div class="kpi-meta">Won &amp; closed opportunities</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">SLA Compliance % <span style="color:var(--green-600);">${icon('shield', 15)}</span></div>
          <div class="kpi-value" style="color:${k.slaCompliancePct >= 80 ? 'var(--green-600)' : k.slaCompliancePct >= 65 ? 'var(--amber-600)' : 'var(--red-600)'};">${k.slaCompliancePct}%</div>
          <div class="kpi-meta">Business-hours SLA adherence</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Overdue Leads <span style="color:var(--red-600);">${icon('alertTriangle', 15)}</span></div>
          <div class="kpi-value" style="color:${k.overdueLeads > 0 ? 'var(--red-600)' : 'var(--green-600)'};">${k.overdueLeads}</div>
          <div class="kpi-meta">Active SLA breaches</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Duplicate Rate <span style="color:var(--amber-600);">${icon('copyCheck', 15)}</span></div>
          <div class="kpi-value" style="color:var(--amber-700);">${k.duplicateRatePct}%</div>
          <div class="kpi-meta">Flagged by rule-based matching</div>
        </div>
      </section>

      <!-- 6 Exact Recommended Management BI Visuals (PDF Page 13) -->
      <section class="bi-grid">
        <article class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Lead Volume by Source</div>
              <div class="card-subtitle">Shows which intake channels and lead sources generate the most leads</div>
            </div>
          </div>
          <div class="card-body">${renderSourceBarChart(data.volumeBySource)}</div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <div class="card-title">SLA Performance</div>
              <div class="card-subtitle">On Track (Green) · Approaching SLA (Amber) · Breached (Red)</div>
            </div>
          </div>
          <div class="card-body">${renderSlaDonutChart(data.slaPerformance, k.slaCompliancePct)}</div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Lead Volume by Owner</div>
              <div class="card-subtitle">Identifies workload distribution, active capacity utilization, and overdue risk</div>
            </div>
          </div>
          <div class="card-body">${renderOwnerWorkloadChart(data.volumeByOwner)}</div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Lead Ageing</div>
              <div class="card-subtitle">Shows how many leads have been waiting across 4 standard ageing categories</div>
            </div>
          </div>
          <div class="card-body">${renderAgeingColumnChart(data.leadAgeing)}</div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Lead Status Funnel</div>
              <div class="card-subtitle">Conversion progression: New → Assigned → Qualified → Converted</div>
            </div>
          </div>
          <div class="card-body">${renderStatusFunnelChart(data.statusFunnel)}</div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Exception Analysis</div>
              <div class="card-subtitle">Most common root causes blocking leads from advancing through workflow</div>
            </div>
          </div>
          <div class="card-body">${renderExceptionAnalysisChart(data.exceptionAnalysis)}</div>
        </article>
      </section>
    `;

    root.querySelector('#bi-region')?.addEventListener('change', (e) => { filters.region = e.target.value; paint(); });
    root.querySelector('#bi-channel')?.addEventListener('change', (e) => { filters.channel = e.target.value; paint(); });
    root.querySelector('#bi-product')?.addEventListener('change', (e) => { filters.product = e.target.value; paint(); });
    root.querySelector('#bi-type')?.addEventListener('change', (e) => { filters.lead_type = e.target.value; paint(); });
    root.querySelector('#bi-reset-btn')?.addEventListener('click', () => {
      filters.region = 'All';
      filters.channel = 'All';
      filters.product = 'All';
      filters.lead_type = 'All';
      paint();
    });
    root.querySelector('#bi-refresh-btn')?.addEventListener('click', paint);
  }

  await paint();
}
