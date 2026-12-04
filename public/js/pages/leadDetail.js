import { api } from '../api.js';
import {
  ageingBadge,
  channelBadge,
  exceptionStatusBadge,
  lifecycleStepper,
  severityBadge,
  slaBadge,
  statusBadge,
} from '../components.js';
import { icon } from '../icons.js';
import { esc, fmtAgeing, fmtDateTime, fmtSlaCountdown } from '../utils.js';

const COUNTRIES = ['Malaysia', 'Singapore', 'Indonesia', 'Thailand', 'Vietnam', 'Philippines', 'APAC Regional'];
const PRODUCTS = ['Cloud', 'Security', 'Data', 'AI & Analytics', 'ERP / Enterprise Suite', 'Managed Services'];
const SOURCES = ['Web Form', 'Microsoft Form', 'Inbound Email', 'CRM Sync', 'API Integration', 'Partner Referral', 'Trade Event', 'Structured File Import'];
const INDUSTRIES = ['Financial Services', 'Healthcare', 'Manufacturing', 'Retail & E-Commerce', 'Technology', 'Energy & Utilities', 'Logistics & Supply Chain', 'Telecommunications', 'Public Sector', 'Professional Services'];
const NEXT_STATUS_OPTIONS = ['In Progress', 'Waiting for Customer', 'Qualified', 'Converted', 'Closed', 'Rejected'];

export async function renderLeadDetailPage(root, ctx) {
  const leadId = ctx.params.leadId;
  if (!leadId) {
    ctx.navigate('operational');
    return;
  }

  async function paint() {
    let data;
    try {
      data = await api.getLeadDetail(leadId);
    } catch (err) {
      root.innerHTML = `<div class="card"><div class="empty-state">
        ${icon('shield', 32)}
        <h3>Unable to open ${esc(leadId)}</h3>
        <p>${esc(err.message)}</p>
        <button id="back-op-err" class="btn btn-secondary" style="margin-top:14px;">Back to Lead Register</button>
      </div></div>`;
      root.querySelector('#back-op-err')?.addEventListener('click', () => ctx.navigate('operational'));
      return;
    }

    const { lead, matchedLead, exceptions, auditLogs, intakeRecord } = data;
    const usersRes = await api.getUsers();
    const assignableUsers = (usersRes.users || []).filter((u) => ['Lead User', 'Team Lead'].includes(u.role));

    const canUpdate =
      ctx.actor.permissions.includes('lead:update_any') ||
      (ctx.actor.permissions.includes('lead:update_assigned') &&
        (lead.assigned_owner_id === ctx.actor.id || lead.backup_owner_id === ctx.actor.id));
    const canValidate = ctx.actor.permissions.includes('validation:review');
    const canReassign = ctx.actor.permissions.includes('lead:reassign');
    const canEscalate = ctx.actor.permissions.includes('escalation:manage');
    const canResolveExc = ctx.actor.permissions.includes('exception:resolve');

    const slaPct =
      lead.sla_status === 'Breached'
        ? 100
        : lead.sla_status === 'Met'
          ? 100
          : lead.sla_status === 'Paused'
            ? 0
            : Math.min(
                100,
                Math.max(
                  6,
                  Math.round(
                    ((lead.sla_target_hours - Math.max(0, lead.sla_remaining_business_hours)) /
                      Math.max(1, lead.sla_target_hours)) *
                      100,
                  ),
                ),
              );
    const slaColor =
      lead.sla_status === 'Breached'
        ? 'var(--red-600)'
        : lead.sla_status === 'Approaching SLA'
          ? 'var(--amber-600)'
          : 'var(--green-600)';

    root.innerHTML = `
      <div style="margin-bottom:14px;">
        <button id="back-to-register" class="btn btn-ghost btn-sm" type="button">
          ${icon('arrowLeft', 14)} Back to Central Lead Register
        </button>
      </div>

      <div class="page-header">
        <div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:4px;">
            <span class="mono" style="font-size:15px;font-weight:700;color:var(--brand-600);">${esc(lead.lead_id)}</span>
            ${statusBadge(lead.status)}
            ${channelBadge(lead.intake_channel)}
            <span class="badge badge-slate">${esc(lead.lead_type)} · ${esc(lead.priority)}</span>
          </div>
          <h1>${esc(lead.lead_name)}</h1>
          <p class="page-subtitle">${esc(lead.company || 'Missing Company')} · Created ${fmtDateTime(lead.created_at)} by ${esc(lead.created_by)}</p>
        </div>

        <div class="page-actions">
          ${
            canUpdate && !['Validation Failed', 'Duplicate Review', 'Converted', 'Closed', 'Rejected'].includes(lead.status)
              ? `<select id="status-advance-select" class="filter-select" aria-label="Change Lead Status">
                  <option value="">Advance Status...</option>
                  ${NEXT_STATUS_OPTIONS.filter((s) => s !== lead.status)
                    .map((s) => `<option value="${esc(s)}">Move to: ${esc(s)}</option>`)
                    .join('')}
                </select>
                <button id="status-advance-btn" class="btn btn-primary" type="button">Apply Status</button>`
              : ''
          }
          ${
            canEscalate && !['Converted', 'Closed', 'Rejected'].includes(lead.status) && lead.escalation_level < 2
              ? `<button id="escalate-lead-btn" class="btn btn-danger-soft" type="button">${icon('alertTriangle', 15)} Escalate (L${lead.escalation_level + 1})</button>`
              : ''
          }
        </div>
      </div>

      <!-- Lead Lifecycle Progress (PDF Section 9) -->
      <section class="card" style="margin-bottom:18px;">
        ${lifecycleStepper(lead)}
      </section>

      <!-- Validation Failed Correction Banner & Inline Form (PDF Section 5) -->
      ${
        lead.status === 'Validation Failed'
          ? `<section class="card" style="margin-bottom:18px;border-color:var(--red-200);">
              <div class="card-header" style="background:var(--red-100);border-color:var(--red-200);">
                <div>
                  <div class="card-title" style="color:var(--red-700);">${icon('xCircle', 16)} Validation Failed — ${lead.validation_errors.length} Issue(s) Detected</div>
                  <div class="card-subtitle" style="color:var(--red-700);">Correct the highlighted fields below and click Revalidate to resume Duplicate Detection, Assignment, and SLA tracking.</div>
                </div>
              </div>
              <div class="card-body">
                <ul style="margin:0 0 16px 18px;padding:0;color:var(--red-700);font-size:13px;">
                  ${lead.validation_errors
                    .map((e) => `<li style="margin-bottom:4px;"><strong>[${esc(e.category)}]</strong> ${esc(e.message)}</li>`)
                    .join('')}
                </ul>
                ${
                  canValidate
                    ? `<form id="revalidate-form" class="form-grid">
                        <div class="form-group">
                          <label class="form-label">Lead Name <span class="req-star">*</span></label>
                          <input name="lead_name" class="form-control ${hasErr(lead, 'lead_name') ? 'is-invalid' : ''}" value="${esc(lead.lead_name === '(Untitled Incomplete Lead)' ? '' : lead.lead_name)}" />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Company / Organization <span class="req-star">*</span></label>
                          <input name="company" class="form-control ${hasErr(lead, 'company') ? 'is-invalid' : ''}" value="${esc(lead.company)}" />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Contact Name <span class="req-star">*</span></label>
                          <input name="contact_name" class="form-control ${hasErr(lead, 'contact_name') ? 'is-invalid' : ''}" value="${esc(lead.contact_name)}" />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Email <span class="req-star">*</span></label>
                          <input name="email" class="form-control ${hasErr(lead, 'email') ? 'is-invalid' : ''}" value="${esc(lead.email)}" />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Phone</label>
                          <input name="phone" class="form-control ${hasErr(lead, 'phone') ? 'is-invalid' : ''}" value="${esc(lead.phone)}" />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Country / Region</label>
                          <select name="country_region" class="form-control ${hasErr(lead, 'country_region') ? 'is-invalid' : ''}">
                            <option value="">Select Country / Region...</option>
                            ${COUNTRIES.map((c) => `<option value="${esc(c)}" ${lead.country_region === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">Product / Service Interest <span class="req-star">*</span></label>
                          <select name="product_interest" class="form-control ${hasErr(lead, 'product_interest') ? 'is-invalid' : ''}">
                            <option value="">Select Product...</option>
                            ${PRODUCTS.map((p) => `<option value="${esc(p)}" ${lead.product_interest === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">Lead Source <span class="req-star">*</span></label>
                          <select name="lead_source" class="form-control ${hasErr(lead, 'lead_source') ? 'is-invalid' : ''}">
                            <option value="">Select Lead Source...</option>
                            ${SOURCES.map((s) => `<option value="${esc(s)}" ${lead.lead_source === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
                          </select>
                        </div>
                        <div class="form-group full" style="flex-direction:row;justify-content:flex-end;margin-top:4px;">
                          <button type="submit" class="btn btn-success">${icon('checkCircle', 15)} Save Corrections &amp; Re-Run Validation</button>
                        </div>
                      </form>`
                    : `<p style="font-size:12.5px;color:var(--ink-muted);">Switch to <strong>Lead Reviewer</strong>, <strong>Team Lead</strong>, or <strong>Administrator</strong> to edit &amp; revalidate.</p>`
                }
              </div>
            </section>`
          : ''
      }

      <!-- Duplicate Review Callout -->
      ${
        lead.status === 'Duplicate Review'
          ? `<div class="alert-banner alert-amber">
              <div>${icon('copyCheck', 20)}</div>
              <div style="flex:1;">
                <strong>Possible Duplicate Flagged (${esc(lead.duplicate_confidence)} Confidence)</strong>
                <p style="font-size:13px;margin-top:2px;">${esc(lead.duplicate_match_reason || 'Matched against existing master record.')}</p>
              </div>
              <button id="go-dup-review" class="btn btn-warning btn-sm" type="button">Open Side-by-Side Review →</button>
            </div>`
          : ''
      }

      <div class="detail-grid">
        <!-- Left Column: Lead Information, Intake Record, Exceptions -->
        <div class="detail-stack">
          <section class="card">
            <div class="card-header">
              <div class="card-title">${icon('fileText', 16)} Lead Information</div>
              <span class="badge ${lead.validation_status === 'Failed' ? 'badge-red' : 'badge-green'}">Validation: ${esc(lead.validation_status)}</span>
            </div>
            <div class="card-body">
              <div class="info-grid">
                <div><div class="info-field-label">Lead ID</div><div class="info-field-val mono">${esc(lead.lead_id)}</div></div>
                <div><div class="info-field-label">Company / Organization</div><div class="info-field-val">${esc(lead.company || '—')} <span class="mono" style="font-size:11px;color:var(--ink-muted);">(key: ${esc(lead.normalized_company || '—')})</span></div></div>
                <div><div class="info-field-label">Contact Name</div><div class="info-field-val">${esc(lead.contact_name || '—')}</div></div>
                <div><div class="info-field-label">Email</div><div class="info-field-val mono">${esc(lead.email || '—')}</div></div>
                <div><div class="info-field-label">Phone</div><div class="info-field-val mono">${esc(lead.phone || '—')}</div></div>
                <div><div class="info-field-label">Country / Region</div><div class="info-field-val">${esc(lead.country_region || '—')}</div></div>
                <div><div class="info-field-label">Industry</div><div class="info-field-val">${esc(lead.industry || '—')}</div></div>
                <div><div class="info-field-label">Product / Service Interest</div><div class="info-field-val"><strong>${esc(lead.product_interest || '—')}</strong></div></div>
                <div><div class="info-field-label">Lead Source</div><div class="info-field-val">${esc(lead.lead_source || '—')}</div></div>
                <div><div class="info-field-label">Intake Channel</div><div class="info-field-val">${esc(lead.intake_channel)}</div></div>
                <div><div class="info-field-label">Lead Type &amp; Priority</div><div class="info-field-val">${esc(lead.lead_type)} · ${esc(lead.priority)}</div></div>
                <div><div class="info-field-label">Last Updated</div><div class="info-field-val">${fmtDateTime(lead.updated_at)} by ${esc(lead.modified_by)}</div></div>
              </div>
              <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border-subtle);">
                <div class="info-field-label">Lead Description &amp; Notes</div>
                <p style="font-size:13.5px;color:var(--ink-secondary);white-space:pre-line;margin-top:4px;">${esc(lead.lead_description || 'No description provided.')}</p>
              </div>
            </div>
          </section>

          <!-- Exception History (PDF Section 11 & 12) -->
          <section class="card">
            <div class="card-header">
              <div class="card-title">${icon('alertTriangle', 16)} Exception History <span class="badge badge-slate mono">${exceptions.length}</span></div>
            </div>
            <div class="table-wrap">
              ${
                exceptions.length === 0
                  ? `<div class="empty-state" style="padding:26px;">No exceptions recorded on this lead.</div>`
                  : `<table class="data-table">
                      <thead>
                        <tr><th>ID</th><th>Type &amp; Details</th><th>Severity</th><th>Status</th><th>Action</th></tr>
                      </thead>
                      <tbody>
                        ${exceptions
                          .map(
                            (ex) => `<tr>
                            <td class="mono" style="font-weight:600;white-space:nowrap;">${esc(ex.exception_id)}</td>
                            <td>
                              <strong>${esc(ex.exception_type)}</strong>
                              <span class="cell-secondary" style="white-space:normal;">${esc(ex.details || '')}${ex.resolution ? ` · Resolution: ${esc(ex.resolution)}` : ''}</span>
                            </td>
                            <td>${severityBadge(ex.severity)}</td>
                            <td>${exceptionStatusBadge(ex.status)}<span class="cell-secondary">${esc(ex.owner_name)}</span></td>
                            <td style="white-space:nowrap;">
                              ${
                                ex.status !== 'Resolved' && canResolveExc
                                  ? `<button type="button" class="btn btn-secondary btn-sm resolve-exc-inline" data-exc-id="${esc(ex.exception_id)}">Resolve</button>`
                                  : '<span style="color:var(--ink-faint);font-size:12px;">Resolved</span>'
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

          <!-- Original Intake Traceability -->
          ${
            intakeRecord
              ? `<section class="card">
                  <div class="card-header">
                    <div class="card-title">${icon('code', 16)} Intake Capture Record <span class="mono" style="color:var(--ink-muted);font-weight:500;">${esc(intakeRecord.intake_id)}</span></div>
                    <span class="mono" style="font-size:12px;color:var(--ink-muted);">Processed in ${intakeRecord.processing_ms} ms</span>
                  </div>
                  <div class="card-body">
                    <pre class="code-block">${esc(formatJsonPretty(intakeRecord.raw_payload))}</pre>
                  </div>
                </section>`
              : ''
          }
        </div>

        <!-- Right Column: SLA Countdown, Ownership, Duplicate Link, Audit Timeline -->
        <div class="detail-stack">
          <!-- SLA Countdown & Escalation Chain -->
          <section class="card">
            <div class="card-header">
              <div class="card-title">${icon('clock', 16)} SLA Countdown &amp; Ageing</div>
              ${ageingBadge(lead.ageing_category)}
            </div>
            <div class="card-body">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                ${slaBadge(lead)}
                <div style="text-align:right;">
                  <div class="info-field-label">Ageing</div>
                  <div class="mono" style="font-weight:700;font-size:15px;">${fmtAgeing(lead.ageing_hours)}</div>
                </div>
              </div>
              <div class="sla-bar-track">
                <div class="sla-bar-fill" style="width:${slaPct}%;background:${slaColor};"></div>
              </div>
              <div class="info-grid" style="margin-top:12px;gap:10px 14px;">
                <div><div class="info-field-label">SLA Target</div><div class="info-field-val mono">${lead.sla_target_hours} business hrs</div></div>
                <div><div class="info-field-label">SLA Due Time</div><div class="info-field-val">${fmtDateTime(lead.sla_due_at)}</div></div>
                <div><div class="info-field-label">First Response</div><div class="info-field-val">${fmtDateTime(lead.first_response_at)}</div></div>
                <div><div class="info-field-label">Completion</div><div class="info-field-val">${fmtDateTime(lead.completion_at)}</div></div>
              </div>

              <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-subtle);">
                <div class="info-field-label">Escalation Chain (Level ${lead.escalation_level})</div>
                <div class="escalation-chain">
                  <div class="esc-tier ${lead.escalation_level === 0 ? 'passed' : 'passed'}">L0 · Owner</div>
                  <span style="color:var(--ink-faint);">→</span>
                  <div class="esc-tier ${lead.escalation_level === 1 ? 'active' : lead.escalation_level > 1 ? 'passed' : ''}">L1 · Team Lead</div>
                  <span style="color:var(--ink-faint);">→</span>
                  <div class="esc-tier ${lead.escalation_level >= 2 ? 'active' : ''}">L2 · Manager</div>
                </div>
              </div>
            </div>
          </section>

          <!-- Ownership & Reassignment -->
          <section class="card">
            <div class="card-header">
              <div class="card-title">${icon('users', 16)} Ownership &amp; Routing</div>
            </div>
            <div class="card-body">
              <div class="info-grid" style="gap:10px 14px;">
                <div><div class="info-field-label">Assigned Owner</div><div class="info-field-val"><strong>${esc(lead.assigned_owner_name || 'Unassigned')}</strong></div></div>
                <div><div class="info-field-label">Team</div><div class="info-field-val">${esc(lead.team || 'Pending')}</div></div>
                <div><div class="info-field-label">Backup Owner</div><div class="info-field-val">${esc(lead.backup_owner_name || '—')}</div></div>
                <div><div class="info-field-label">Assignment Date</div><div class="info-field-val">${fmtDateTime(lead.assignment_date)}</div></div>
                <div style="grid-column:1 / -1;"><div class="info-field-label">Assigned By</div><div class="info-field-val">${esc(lead.assigned_by || '—')}</div></div>
              </div>

              ${
                canReassign
                  ? `<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-subtle);display:flex;gap:8px;">
                      <select id="reassign-select" class="filter-select" style="flex:1;">
                        <option value="">Reassign to owner...</option>
                        ${assignableUsers
                          .map(
                            (u) => `<option value="${esc(u.id)}" ${u.id === lead.assigned_owner_id ? 'selected' : ''}>${esc(u.name)} (${esc(u.team)} · ${u.active_leads}/${u.max_capacity})</option>`,
                          )
                          .join('')}
                      </select>
                      <button id="reassign-btn" type="button" class="btn btn-secondary btn-sm">Assign</button>
                    </div>`
                  : ''
              }
            </div>
          </section>

          <!-- Duplicate Status -->
          <section class="card">
            <div class="card-header">
              <div class="card-title">${icon('copyCheck', 16)} Duplicate Status</div>
              <span class="badge ${lead.duplicate_flag ? 'badge-amber' : 'badge-green'}">${lead.duplicate_flag ? `Flagged (${esc(lead.duplicate_confidence)})` : 'Clean'}</span>
            </div>
            <div class="card-body">
              ${
                matchedLead
                  ? `<p style="font-size:13px;color:var(--ink-secondary);margin-bottom:10px;">${esc(lead.duplicate_match_reason || '')}</p>
                     <button id="open-matched-lead" class="btn btn-secondary btn-sm" type="button">
                       Inspect Master Lead ${esc(matchedLead.lead_id)} (${esc(matchedLead.company)})
                     </button>`
                  : `<p style="font-size:13px;color:var(--ink-muted);">${lead.false_positive_flag ? 'Previously flagged match was marked as False Positive by reviewer.' : 'No duplicate match detected across rule-based checks.'}</p>`
              }
            </div>
          </section>

          <!-- Audit / Activity Timeline (PDF Section 14) -->
          <section class="card">
            <div class="card-header">
              <div class="card-title">${icon('history', 16)} Activity &amp; Audit History</div>
              <span class="badge badge-slate mono">${auditLogs.length} events</span>
            </div>
            <div class="card-body">
              <div class="timeline">
                ${auditLogs
                  .map((log) => {
                    const lower = String(log.action).toLowerCase();
                    const dotCls = lower.includes('fail') || lower.includes('breach') || lower.includes('escalat')
                      ? 'alert'
                      : lower.includes('duplicate') || lower.includes('approaching')
                        ? 'warn'
                        : lower.includes('pass') || lower.includes('convert') || lower.includes('assigned')
                          ? 'success'
                          : 'system';
                    return `<div class="timeline-item">
                      <div class="timeline-rail">
                        <span class="timeline-dot ${dotCls}"></span>
                        <span class="timeline-line"></span>
                      </div>
                      <div class="timeline-content">
                        <div style="display:flex;justify-content:space-between;gap:8px;">
                          <strong style="font-size:13px;">${esc(log.action)}</strong>
                          <span class="mono" style="font-size:11px;color:var(--ink-muted);white-space:nowrap;">${fmtDateTime(log.created_at)}</span>
                        </div>
                        <div style="font-size:12px;color:var(--ink-muted);margin-top:1px;">${esc(log.actor)} · ${esc(log.actor_role)}</div>
                        ${log.details ? `<div style="font-size:12.5px;color:var(--ink-secondary);margin-top:3px;">${esc(log.details)}</div>` : ''}
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>
          </section>
        </div>
      </div>
    `;

    // Wire handlers
    root.querySelector('#back-to-register')?.addEventListener('click', () => ctx.navigate('operational'));
    root.querySelector('#go-dup-review')?.addEventListener('click', () => ctx.navigate('duplicates'));
    root.querySelector('#open-matched-lead')?.addEventListener('click', () => {
      if (matchedLead) ctx.navigate('lead', { leadId: matchedLead.lead_id });
    });

    root.querySelector('#status-advance-btn')?.addEventListener('click', async () => {
      const sel = root.querySelector('#status-advance-select');
      const nextStatus = sel?.value;
      if (!nextStatus) {
        ctx.toast('Select a target status first.', 'warning');
        return;
      }
      try {
        await api.updateLead(leadId, { status: nextStatus, note: `Advanced to ${nextStatus} from Lead Detail workspace.` });
        ctx.toast(`Lead ${leadId} moved to ${nextStatus}.`, 'success');
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });

    root.querySelector('#escalate-lead-btn')?.addEventListener('click', async () => {
      try {
        await api.escalateLead(leadId, { reason: 'Manual escalation initiated from Lead Detail page.' });
        ctx.toast(`Lead ${leadId} escalated along Owner -> Team Lead -> Department Manager chain.`, 'warning');
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });

    root.querySelector('#reassign-btn')?.addEventListener('click', async () => {
      const ownerId = root.querySelector('#reassign-select')?.value;
      if (!ownerId) return;
      try {
        await api.reassignLead(leadId, { owner_id: ownerId });
        ctx.toast(`Reassigned ${leadId} successfully and notified new owner.`, 'success');
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });

    root.querySelector('#revalidate-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = Object.fromEntries(fd.entries());
      try {
        const res = await api.revalidateLead(leadId, payload);
        if (res.lead.status === 'Validation Failed') {
          ctx.toast(`Revalidation found ${res.lead.validation_errors.length} remaining issue(s).`, 'error');
        } else {
          ctx.toast(`Revalidated! Lead ${leadId} is now ${res.lead.status}.`, 'success');
        }
        ctx.refreshShell();
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });

    root.querySelectorAll('.resolve-exc-inline').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const excId = btn.dataset.excId;
        try {
          await api.updateException(excId, {
            status: 'Resolved',
            resolution: `Resolved inline from Lead Detail page by ${ctx.actor.name}.`,
          });
          ctx.toast(`Exception ${excId} resolved.`, 'success');
          ctx.refreshShell();
          paint();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      });
    });
  }

  await paint();
}

function hasErr(lead, field) {
  return (lead.validation_errors || []).some((e) => e.field === field);
}

function formatJsonPretty(str) {
  try {
    return JSON.stringify(JSON.parse(str), null, 2);
  } catch {
    return String(str ?? '');
  }
}
