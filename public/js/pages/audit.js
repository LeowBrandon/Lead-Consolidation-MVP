import { api } from '../api.js';
import { icon } from '../icons.js';
import { downloadTextFile, esc, fmtDateTime } from '../utils.js';

export async function renderAuditPage(root, ctx) {
  const state = { actor: 'All', search: '' };

  async function paint() {
    if (!ctx.actor.permissions.includes('audit:view')) {
      root.innerHTML = `<div class="card"><div class="empty-state">
        ${icon('shield', 34)}
        <h3>Global Audit Trail Restricted</h3>
        <p>Role <strong>${esc(ctx.actor.role)}</strong> can view activity logs on individual assigned leads. Global audit history requires Lead Reviewer, Team Lead, Management, or Administrator role.</p>
      </div></div>`;
      return;
    }

    const res = await api.getAuditLogs(state);
    const logs = res.logs || [];
    const actors = ['All', ...(res.actors || [])];

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Immutable Audit History</h1>
          <p class="page-subtitle">End-to-end operational traceability recording every automated flow step, reviewer decision, assignment, SLA event, and configuration change.</p>
        </div>
        <div class="page-actions">
          <button id="audit-export-csv" class="btn btn-secondary" type="button">${icon('download', 15)} Export Audit CSV</button>
        </div>
      </div>

      <section class="card">
        <div class="filter-bar">
          <input id="audit-search" type="search" class="filter-select" style="flex:1;min-width:240px;max-width:360px;" placeholder="Search Lead ID, action, actor, or details..." value="${esc(state.search)}" />
          <select id="audit-actor" class="filter-select">
            ${actors.map((a) => `<option value="${esc(a)}" ${state.actor === a ? 'selected' : ''}>User / System: ${esc(a)}</option>`).join('')}
          </select>
          <span class="mono" style="margin-left:auto;font-size:12px;color:var(--ink-muted);">${logs.length} events</span>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:170px;">Timestamp</th>
                <th style="width:130px;">Lead ID</th>
                <th style="width:190px;">User / System Flow</th>
                <th style="width:210px;">Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              ${logs
                .map((log) => {
                  const isSys = log.actor_role === 'System';
                  return `<tr>
                    <td class="mono" style="font-size:12px;white-space:nowrap;">${fmtDateTime(log.created_at)}</td>
                    <td>
                      ${
                        log.lead_id
                          ? `<button type="button" class="btn btn-ghost btn-sm mono audit-open-lead" data-lead-id="${esc(log.lead_id)}" style="padding:0 4px;height:22px;color:var(--brand-600);">${esc(log.lead_id)}</button>`
                          : `<span class="badge badge-slate">System</span>`
                      }
                    </td>
                    <td>
                      <span class="cell-primary" style="font-weight:600;">${esc(log.actor)}</span>
                      <span class="cell-secondary">${isSys ? 'Automated Flow' : esc(log.actor_role)}</span>
                    </td>
                    <td><strong>${esc(log.action)}</strong></td>
                    <td style="font-size:12.5px;color:var(--ink-secondary);">${esc(log.details)}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;

    let t;
    root.querySelector('#audit-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { state.search = e.target.value; paint(); }, 200);
    });
    root.querySelector('#audit-actor')?.addEventListener('change', (e) => {
      state.actor = e.target.value;
      paint();
    });
    root.querySelector('#audit-export-csv')?.addEventListener('click', async () => {
      const exp = await api.getAuditLogs({ ...state, format: 'csv' });
      downloadTextFile(`audit-history-${new Date().toISOString().slice(0, 10)}.csv`, exp.csv);
      ctx.toast(`Exported ${exp.total} audit log records to CSV.`, 'success');
    });
    root.querySelectorAll('.audit-open-lead').forEach((b) =>
      b.addEventListener('click', () => ctx.navigate('lead', { leadId: b.dataset.leadId })),
    );
  }

  await paint();
}
