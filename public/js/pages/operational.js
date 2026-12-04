import { api } from '../api.js';
import { ageingBadge, channelBadge, slaBadge, statusBadge } from '../components.js';
import { icon } from '../icons.js';
import { downloadTextFile, esc, fmtAgeing } from '../utils.js';

const STATUSES = [
  'All', 'New', 'Validation Failed', 'Duplicate Review', 'Assigned',
  'In Progress', 'Waiting for Customer', 'Qualified', 'Converted', 'Closed', 'Rejected',
];
const CHANNELS = ['All', 'Web Form', 'Email', 'API / CRM'];
const SLA_FILTERS = ['All', 'On Track', 'Approaching SLA', 'Breached', 'Met', 'Paused'];
const AGEING_FILTERS = ['All', '< 1 day', '1–2 days', '3–5 days', '> 5 days'];

export async function renderOperationalPage(root, ctx) {
  const state = {
    queue: ctx.params.queue || '',
    status: 'All',
    channel: 'All',
    sla_status: 'All',
    ageing: 'All',
    search: ctx.globalSearch || '',
  };

  async function paint() {
    const [summary, listRes] = await Promise.all([
      api.getOperationalSummary(),
      api.getLeads({
        queue: state.queue || undefined,
        status: state.status,
        channel: state.channel,
        sla_status: state.sla_status,
        ageing: state.ageing,
        search: state.search,
      }),
    ]);

    const leads = listRes.leads || [];
    const canCreate = ctx.actor.permissions.includes('lead:create');

    const queues = [
      { key: 'my_new', label: 'My New Leads', val: summary.myNewLeads, color: '#2563EB', foot: 'New & Assigned intake' },
      { key: 'my_overdue', label: 'My Overdue Leads', val: summary.myOverdueLeads, color: '#DC2626', foot: 'SLA breached action' },
      { key: 'approaching_sla', label: 'Approaching SLA', val: summary.approachingSla, color: '#D97706', foot: 'Due within 4h window' },
      { key: 'duplicate_reviews', label: 'Duplicate Reviews', val: summary.duplicateReviews, color: '#D97706', foot: 'Awaiting side-by-side' },
      { key: 'open_exceptions', label: 'Open Exceptions', val: summary.openExceptions, color: '#DC2626', foot: 'Blocked workflow items' },
      { key: 'completed', label: 'Completed Leads', val: summary.completedLeads, color: '#059669', foot: 'Converted / Closed' },
    ];

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Operational Lead Workspace</h1>
          <p class="page-subtitle">Single source of truth across Web Form, Email, and CRM/API intake channels · Role: <strong>${esc(ctx.actor.role)}</strong></p>
        </div>
        <div class="page-actions">
          <button id="op-sla-sweep" class="btn btn-secondary" type="button">
            ${icon('zap', 15)} Run SLA Check
          </button>
          <button id="op-export-csv" class="btn btn-secondary" type="button">
            ${icon('download', 15)} Export CSV
          </button>
          ${
            canCreate
              ? `<button id="op-new-lead" class="btn btn-primary" type="button">${icon('plusCircle', 15)} Submit Lead</button>`
              : ''
          }
        </div>
      </div>

      <section class="queue-grid" aria-label="Operational Queues">
        ${queues
          .map(
            (q) => `
          <button type="button" class="queue-card ${state.queue === q.key ? 'active' : ''}" data-queue="${q.key}" id="queue-card-${q.key}">
            <div class="queue-card-top">
              <span class="queue-card-label">${esc(q.label)}</span>
              <span class="queue-dot" style="background:${q.color};"></span>
            </div>
            <div class="queue-card-value">${q.val}</div>
            <div class="queue-card-foot">${esc(q.foot)}</div>
          </button>`,
          )
          .join('')}
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <div class="card-title">
              Central Lead Register
              <span class="badge badge-slate mono">${leads.length} ${leads.length === 1 ? 'record' : 'records'}</span>
              ${
                state.queue
                  ? `<button type="button" id="clear-queue-btn" class="btn btn-ghost btn-sm">Clear queue filter ×</button>`
                  : ''
              }
            </div>
            <div class="card-subtitle">Click any row to inspect lifecycle progress, live SLA countdown, audit timeline, and exceptions.</div>
          </div>
          ${
            ctx.actor.role === 'Management'
              ? `<span class="badge badge-blue">${icon('shield', 12)} PII Masked (Management View)</span>`
              : ''
          }
        </div>

        <div class="filter-bar">
          <input id="op-search" type="search" class="filter-select" style="min-width:220px;flex:1;max-width:300px;" placeholder="Search Lead ID, company, contact, email..." value="${esc(state.search)}" />
          <select id="op-filter-status" class="filter-select" aria-label="Filter by Status">
            ${STATUSES.map((s) => `<option value="${esc(s)}" ${state.status === s ? 'selected' : ''}>Status: ${esc(s)}</option>`).join('')}
          </select>
          <select id="op-filter-sla" class="filter-select" aria-label="Filter by SLA">
            ${SLA_FILTERS.map((s) => `<option value="${esc(s)}" ${state.sla_status === s ? 'selected' : ''}>SLA: ${esc(s)}</option>`).join('')}
          </select>
          <select id="op-filter-channel" class="filter-select" aria-label="Filter by Channel">
            ${CHANNELS.map((c) => `<option value="${esc(c)}" ${state.channel === c ? 'selected' : ''}>Channel: ${esc(c)}</option>`).join('')}
          </select>
          <select id="op-filter-ageing" class="filter-select" aria-label="Filter by Ageing">
            ${AGEING_FILTERS.map((a) => `<option value="${esc(a)}" ${state.ageing === a ? 'selected' : ''}>Ageing: ${esc(a)}</option>`).join('')}
          </select>
        </div>

        <div class="table-wrap">
          ${
            leads.length === 0
              ? `<div class="empty-state">
                  ${icon('inbox', 32)}
                  <h3>No leads match your current filter</h3>
                  <p>Try clearing queue filters or submit a new lead via the Intake Hub.</p>
                </div>`
              : `<table class="data-table">
                  <thead>
                    <tr>
                      <th>Lead ID</th>
                      <th>Lead / Company</th>
                      <th>Contact &amp; Channel</th>
                      <th>Product &amp; Region</th>
                      <th>Assigned Owner</th>
                      <th>Status</th>
                      <th>SLA Monitoring</th>
                      <th>Ageing</th>
                      <th>Flags</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${leads
                      .map(
                        (l) => `
                      <tr class="clickable" data-lead-id="${esc(l.lead_id)}">
                        <td style="white-space:nowrap;">
                          <span class="mono" style="font-weight:700;color:var(--brand-600);">${esc(l.lead_id)}</span>
                          <span class="cell-secondary">${esc(l.lead_type)} · ${esc(l.priority)}</span>
                        </td>
                        <td style="max-width:205px;">
                          <span class="cell-primary" style="line-height:1.3;">${esc(l.lead_name)}</span>
                          <span class="cell-secondary">${esc(l.company || 'Missing Company')}</span>
                        </td>
                        <td style="max-width:195px;">
                          <span class="cell-primary" style="font-weight:500;">${esc(l.contact_name || '—')}</span>
                          <span class="cell-secondary" style="margin-bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(l.email || 'Missing Email')}</span>
                          ${channelBadge(l.intake_channel)}
                        </td>
                        <td style="white-space:nowrap;">
                          <span class="cell-primary" style="font-weight:600;">${esc(l.product_interest || '—')}</span>
                          <span class="cell-secondary">${esc(l.country_region || 'Unassigned')}</span>
                        </td>
                        <td style="white-space:nowrap;">
                          <span class="cell-primary" style="font-weight:500;">${esc(l.assigned_owner_name || 'Unassigned')}</span>
                          <span class="cell-secondary">${esc(l.team || 'Pending')}</span>
                        </td>
                        <td>${statusBadge(l.status)}</td>
                        <td>${slaBadge(l)}</td>
                        <td style="white-space:nowrap;">
                          ${ageingBadge(l.ageing_category)}
                          <span class="cell-secondary mono" style="padding-left:2px;">${fmtAgeing(l.ageing_hours)}</span>
                        </td>
                        <td>
                          <div style="display:flex;flex-direction:column;gap:4px;">
                            ${l.duplicate_flag ? `<span class="badge badge-amber">Dup · ${esc(l.duplicate_confidence)}</span>` : ''}
                            ${l.exception_flag ? `<span class="badge badge-red">Exception</span>` : ''}
                            ${l.escalation_level >= 2 ? `<span class="badge badge-red">L2 Escalated</span>` : ''}
                            ${!l.duplicate_flag && !l.exception_flag ? `<span style="color:var(--ink-faint);font-size:12px;">Clean</span>` : ''}
                          </div>
                        </td>
                      </tr>`,
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
        </div>
      </section>
    `;

    // Wire events
    root.querySelectorAll('.queue-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.queue;
        state.queue = state.queue === key ? '' : key;
        paint();
      });
    });

    root.querySelector('#clear-queue-btn')?.addEventListener('click', () => {
      state.queue = '';
      paint();
    });

    root.querySelector('#op-new-lead')?.addEventListener('click', () => ctx.navigate('intake'));

    root.querySelector('#op-sla-sweep')?.addEventListener('click', async () => {
      const res = await api.runSlaSweep();
      ctx.toast(
        `SLA Sweep complete: checked ${res.checked} active leads (${res.approachingTriggered} approaching, ${res.breachedTriggered} breached, ${res.escalatedTriggered} escalated).`,
        'success',
      );
      ctx.refreshShell();
      paint();
    });

    root.querySelector('#op-export-csv')?.addEventListener('click', async () => {
      const res = await api.getLeads({
        queue: state.queue || undefined,
        status: state.status,
        channel: state.channel,
        sla_status: state.sla_status,
        ageing: state.ageing,
        search: state.search,
        format: 'csv',
      });
      downloadTextFile(`lead-register-${new Date().toISOString().slice(0, 10)}.csv`, res.csv);
      ctx.toast(`Exported ${res.count} lead records to CSV.`, 'success');
    });

    const searchInput = root.querySelector('#op-search');
    let searchTimer;
    searchInput?.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = e.target.value;
        paint();
      }, 220);
    });

    root.querySelector('#op-filter-status')?.addEventListener('change', (e) => {
      state.status = e.target.value;
      paint();
    });
    root.querySelector('#op-filter-sla')?.addEventListener('change', (e) => {
      state.sla_status = e.target.value;
      paint();
    });
    root.querySelector('#op-filter-channel')?.addEventListener('change', (e) => {
      state.channel = e.target.value;
      paint();
    });
    root.querySelector('#op-filter-ageing')?.addEventListener('change', (e) => {
      state.ageing = e.target.value;
      paint();
    });

    root.querySelectorAll('tr[data-lead-id]').forEach((tr) => {
      tr.addEventListener('click', () => {
        ctx.navigate('lead', { leadId: tr.dataset.leadId });
      });
    });
  }

  await paint();
}
