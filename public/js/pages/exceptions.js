import { api } from '../api.js';
import { exceptionStatusBadge, severityBadge } from '../components.js';
import { icon } from '../icons.js';
import { esc, fmtDateTime } from '../utils.js';

const EXC_TYPES = [
  'All',
  'Missing mandatory information',
  'Invalid data',
  'Possible duplicate',
  'No owner available',
  'Assignment failure',
  'SLA approaching',
  'SLA breach',
  'Integration failure',
];

export async function renderExceptionsPage(root, ctx) {
  const state = { status: 'All', type: 'All', severity: 'All', search: '' };

  async function paint() {
    const res = await api.getExceptions(state);
    const exceptions = res.exceptions || [];
    const s = res.summary || { total: 0, open: 0, escalated: 0, resolved: 0, criticalHigh: 0 };
    const canResolve = ctx.actor.permissions.includes('exception:resolve');

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Exception Management</h1>
          <p class="page-subtitle">First-class workflow exception register tracking exactly why leads are blocked and governing end-to-end resolution.</p>
        </div>
      </div>

      <section class="kpi-grid" style="margin-bottom:18px;">
        <div class="kpi-card"><div class="kpi-label">Total Exceptions</div><div class="kpi-value">${s.total}</div><div class="kpi-meta">All lifecycle records</div></div>
        <div class="kpi-card"><div class="kpi-label">Open / In Review</div><div class="kpi-value" style="color:var(--amber-600);">${s.open}</div><div class="kpi-meta">Requiring owner action</div></div>
        <div class="kpi-card"><div class="kpi-label">Escalated</div><div class="kpi-value" style="color:var(--red-600);">${s.escalated}</div><div class="kpi-meta">Critical / L2 management</div></div>
        <div class="kpi-card"><div class="kpi-label">Resolved</div><div class="kpi-value" style="color:var(--green-600);">${s.resolved}</div><div class="kpi-meta">Audit-verified closures</div></div>
      </section>

      <section class="card">
        <div class="filter-bar">
          <input id="exc-search" type="search" class="filter-select" style="flex:1;min-width:220px;max-width:300px;" placeholder="Search Exception ID, Lead ID, Company..." value="${esc(state.search)}" />
          <select id="exc-status" class="filter-select">
            ${['All', 'Open', 'In Review', 'Escalated', 'Resolved'].map((v) => `<option value="${v}" ${state.status === v ? 'selected' : ''}>Status: ${v}</option>`).join('')}
          </select>
          <select id="exc-type" class="filter-select">
            ${EXC_TYPES.map((v) => `<option value="${esc(v)}" ${state.type === v ? 'selected' : ''}>Type: ${esc(v)}</option>`).join('')}
          </select>
          <select id="exc-severity" class="filter-select">
            ${['All', 'Critical', 'High', 'Medium', 'Low'].map((v) => `<option value="${v}" ${state.severity === v ? 'selected' : ''}>Severity: ${v}</option>`).join('')}
          </select>
        </div>

        <div class="table-wrap">
          ${
            exceptions.length === 0
              ? `<div class="empty-state">${icon('checkCircle', 32)}<h3>No exceptions found</h3><p>All workflow checks are healthy for this filter.</p></div>`
              : `<table class="data-table">
                  <thead>
                    <tr>
                      <th>Exception ID</th>
                      <th>Lead</th>
                      <th>Exception Type &amp; Details</th>
                      <th>Severity</th>
                      <th>Owner</th>
                      <th>Created</th>
                      <th>Status</th>
                      <th>Resolution</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${exceptions
                      .map(
                        (ex) => `<tr>
                        <td class="mono" style="font-weight:700;white-space:nowrap;">${esc(ex.exception_id)}</td>
                        <td style="white-space:nowrap;">
                          <button type="button" class="btn btn-ghost btn-sm mono exc-open-lead" data-lead-id="${esc(ex.lead_id)}" style="padding:0 4px;height:22px;color:var(--brand-600);">${esc(ex.lead_id)}</button>
                          <span class="cell-secondary" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;">${esc(ex.company || ex.lead_name || '')}</span>
                        </td>
                        <td style="max-width:225px;">
                          <span class="cell-primary">${esc(ex.exception_type)}</span>
                          <span class="cell-secondary" style="white-space:normal;">${esc(ex.details || '')}</span>
                        </td>
                        <td>${severityBadge(ex.severity)}</td>
                        <td style="white-space:nowrap;">${esc(ex.owner_name)}</td>
                        <td class="mono" style="font-size:11.5px;white-space:nowrap;">${fmtDateTime(ex.created_at)}</td>
                        <td>${exceptionStatusBadge(ex.status)}</td>
                        <td style="font-size:12px;max-width:175px;color:var(--ink-secondary);">
                          ${esc(ex.resolution || '—')}
                          ${ex.resolved_at ? `<span class="cell-secondary mono" style="font-size:10.5px;">${fmtDateTime(ex.resolved_at)}</span>` : ''}
                        </td>
                        <td style="white-space:nowrap;">
                          ${
                            ex.status !== 'Resolved' && canResolve
                              ? `<button type="button" class="btn btn-secondary btn-sm exc-manage-btn" data-exc-id="${esc(ex.exception_id)}" data-exc-type="${esc(ex.exception_type)}" data-exc-status="${esc(ex.status)}">Manage</button>`
                              : `<span style="color:var(--ink-faint);font-size:12px;">Closed</span>`
                          }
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

    let t;
    root.querySelector('#exc-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        state.search = e.target.value;
        paint();
      }, 200);
    });
    root.querySelector('#exc-status')?.addEventListener('change', (e) => { state.status = e.target.value; paint(); });
    root.querySelector('#exc-type')?.addEventListener('change', (e) => { state.type = e.target.value; paint(); });
    root.querySelector('#exc-severity')?.addEventListener('change', (e) => { state.severity = e.target.value; paint(); });

    root.querySelectorAll('.exc-open-lead').forEach((b) =>
      b.addEventListener('click', () => ctx.navigate('lead', { leadId: b.dataset.leadId })),
    );

    root.querySelectorAll('.exc-manage-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openResolutionModal(btn.dataset.excId, btn.dataset.excType, btn.dataset.excStatus);
      });
    });
  }

  function openResolutionModal(excId, excType, currentStatus) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="exc-modal-bg">
        <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="exc-modal-title">
          <div class="card-header">
            <div class="card-title" id="exc-modal-title">Manage Exception <span class="mono">${esc(excId)}</span></div>
            <button type="button" class="btn btn-ghost btn-sm" id="exc-modal-close">✕</button>
          </div>
          <form id="exc-resolve-form" class="card-body" style="display:flex;flex-direction:column;gap:14px;">
            <div>
              <div class="info-field-label">Exception Type</div>
              <div class="info-field-val"><strong>${esc(excType)}</strong></div>
            </div>
            <div class="form-group">
              <label class="form-label">Update Status</label>
              <select name="status" class="form-control">
                ${['Open', 'In Review', 'Escalated', 'Resolved']
                  .map((st) => `<option value="${st}" ${st === (currentStatus === 'Open' ? 'Resolved' : currentStatus) ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Resolution Notes (Recorded in Audit History)</label>
              <textarea name="resolution" class="form-control" required placeholder="Describe root cause fix, reassignment, or customer follow-up taken..."></textarea>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:10px;">
              <button type="button" class="btn btn-secondary" id="exc-modal-cancel">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Update</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#exc-modal-close')?.addEventListener('click', close);
    modalRoot.querySelector('#exc-modal-cancel')?.addEventListener('click', close);
    modalRoot.querySelector('#exc-modal-bg')?.addEventListener('click', (e) => {
      if (e.target.id === 'exc-modal-bg') close();
    });
    modalRoot.querySelector('#exc-resolve-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api.updateException(excId, { status: fd.get('status'), resolution: fd.get('resolution') });
        ctx.toast(`Exception ${excId} updated to ${fd.get('status')}.`, 'success');
        close();
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });
  }

  await paint();
}
