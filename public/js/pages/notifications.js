import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, fmtDateTime } from '../utils.js';

const NOTIF_TYPES = [
  'All',
  'New Lead',
  'Approaching SLA',
  'SLA Breached',
  'Escalation',
  'Validation Failed',
  'Duplicate Review',
  'Assignment Failure',
];

export async function renderNotificationsPage(root, ctx) {
  let typeFilter = 'All';

  async function paint() {
    const res = await api.getNotifications({ type: typeFilter });
    const list = res.notifications || [];

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Notifications &amp; Escalations</h1>
          <p class="page-subtitle">Automated lifecycle alerts across In-App, Email, and Teams channels with Owner → Team Lead → Department Manager escalation.</p>
        </div>
        <div class="page-actions">
          <button id="notif-run-sweep" class="btn btn-secondary" type="button">${icon('zap', 15)} Run SLA &amp; Escalation Check</button>
          <button id="notif-read-all" class="btn btn-primary" type="button">${icon('check', 15)} Mark All Read</button>
        </div>
      </div>

      <section class="card" style="margin-bottom:16px;">
        <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;">
          <div>
            <strong style="font-size:13.5px;">Automated Escalation Path</strong>
            <p style="font-size:12.5px;color:var(--ink-muted);margin-top:2px;">Approaching SLA (≤ 4h) notifies Owner → SLA Breached notifies Owner &amp; Team Lead → Repeated Overdue escalates to Department Manager.</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge badge-blue">L0 · Owner</span>
            <span style="color:var(--ink-faint);">→</span>
            <span class="badge badge-amber">L1 · Team Lead</span>
            <span style="color:var(--ink-faint);">→</span>
            <span class="badge badge-red">L2 · Department Manager</span>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="filter-bar">
          <select id="notif-type-filter" class="filter-select">
            ${NOTIF_TYPES.map((t) => `<option value="${esc(t)}" ${typeFilter === t ? 'selected' : ''}>Event Type: ${esc(t)}</option>`).join('')}
          </select>
          <span class="mono" style="margin-left:auto;font-size:12px;color:var(--ink-muted);">${res.unreadCount} unread · ${list.length} shown</span>
        </div>

        <div class="table-wrap">
          ${
            list.length === 0
              ? `<div class="empty-state">${icon('bell', 32)}<h3>No notifications</h3><p>All lifecycle notifications are clear for this filter.</p></div>`
              : `<table class="data-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Event Type</th>
                      <th>Recipient</th>
                      <th>Message &amp; SLA Due</th>
                      <th>Delivery Channels</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list
                      .map((n) => {
                        const badgeCls =
                          n.type === 'SLA Breached' || n.type === 'Escalation' || n.type === 'Validation Failed' || n.type === 'Assignment Failure'
                            ? 'badge-red'
                            : n.type === 'Approaching SLA' || n.type === 'Duplicate Review'
                              ? 'badge-amber'
                              : 'badge-blue';
                        return `<tr style="${!n.is_read ? 'background:var(--brand-50);' : ''}">
                          <td class="mono" style="font-size:12px;white-space:nowrap;">${fmtDateTime(n.created_at)}</td>
                          <td><span class="badge ${badgeCls}"><span class="badge-dot"></span>${esc(n.type)}</span></td>
                          <td>
                            <span class="cell-primary" style="font-weight:600;">${esc(n.recipient_name)}</span>
                            <span class="cell-secondary">${esc(n.recipient_role)}</span>
                          </td>
                          <td>
                            <span class="cell-primary">${esc(n.title)}</span>
                            <span class="cell-secondary" style="white-space:normal;">${esc(n.message)}</span>
                            ${n.sla_due_at ? `<span class="mono" style="font-size:11px;color:var(--ink-muted);">SLA Due: ${fmtDateTime(n.sla_due_at)}</span>` : ''}
                          </td>
                          <td>
                            <div style="display:flex;gap:4px;flex-wrap:wrap;">
                              ${(n.channels || []).map((c) => `<span class="badge badge-slate" style="font-size:10.5px;">${esc(c)}</span>`).join('')}
                            </div>
                          </td>
                          <td>
                            <div style="display:flex;gap:6px;">
                              ${
                                n.lead_id
                                  ? `<button type="button" class="btn btn-secondary btn-sm notif-open-lead" data-lead-id="${esc(n.lead_id)}" data-notif-id="${n.id}">Open Lead</button>`
                                  : ''
                              }
                            </div>
                          </td>
                        </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>`
          }
        </div>
      </section>
    `;

    root.querySelector('#notif-type-filter')?.addEventListener('change', (e) => {
      typeFilter = e.target.value;
      paint();
    });

    root.querySelector('#notif-read-all')?.addEventListener('click', async () => {
      await api.markAllNotificationsRead();
      ctx.toast('Marked all notifications as read.', 'success');
      ctx.refreshShell();
      paint();
    });

    root.querySelector('#notif-run-sweep')?.addEventListener('click', async () => {
      const resSweep = await api.runSlaSweep();
      ctx.toast(`Checked ${resSweep.checked} leads: ${resSweep.approachingTriggered} approaching, ${resSweep.breachedTriggered} breached, ${resSweep.escalatedTriggered} escalated.`, 'success');
      ctx.refreshShell();
      paint();
    });

    root.querySelectorAll('.notif-open-lead').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api.markNotificationRead(btn.dataset.notifId);
        ctx.refreshShell();
        ctx.navigate('lead', { leadId: btn.dataset.leadId });
      });
    });
  }

  await paint();
}
