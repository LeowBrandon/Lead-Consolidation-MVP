import { icon } from './icons.js';
import { esc, fmtSlaCountdown } from './utils.js';

export function statusBadge(status) {
  const map = {
    New: 'badge-sky',
    'Validation Failed': 'badge-red',
    'Duplicate Review': 'badge-amber',
    Assigned: 'badge-blue',
    'In Progress': 'badge-blue',
    'Waiting for Customer': 'badge-amber',
    Qualified: 'badge-green',
    Converted: 'badge-green',
    Closed: 'badge-slate',
    Rejected: 'badge-red',
  };
  const cls = map[status] || 'badge-slate';
  return `<span class="badge ${cls}"><span class="badge-dot"></span>${esc(status)}</span>`;
}

export function slaBadge(lead) {
  const map = {
    'On Track': { cls: 'badge-green', label: 'Green · On Track' },
    Met: { cls: 'badge-green', label: 'Green · SLA Met' },
    'Approaching SLA': { cls: 'badge-amber', label: 'Amber · Approaching' },
    Breached: { cls: 'badge-red', label: 'Red · Breached' },
    Paused: { cls: 'badge-slate', label: 'Paused' },
  };
  const cfg = map[lead.sla_status] || { cls: 'badge-slate', label: lead.sla_status };
  const countdown = fmtSlaCountdown(lead);
  return `<div style="display:flex;flex-direction:column;gap:2px;">
    <span class="badge ${cfg.cls}"><span class="badge-dot"></span>${esc(cfg.label)}</span>
    <span class="mono" style="font-size:11px;color:var(--ink-muted);padding-left:2px;">${esc(countdown)}</span>
  </div>`;
}

export function severityBadge(sev) {
  const map = {
    Critical: 'badge-red',
    High: 'badge-red',
    Medium: 'badge-amber',
    Low: 'badge-slate',
  };
  return `<span class="badge ${map[sev] || 'badge-slate'}"><span class="badge-dot"></span>${esc(sev)}</span>`;
}

export function exceptionStatusBadge(status) {
  const map = {
    Open: 'badge-amber',
    'In Review': 'badge-blue',
    Escalated: 'badge-red',
    Resolved: 'badge-green',
  };
  return `<span class="badge ${map[status] || 'badge-slate'}"><span class="badge-dot"></span>${esc(status)}</span>`;
}

export function channelBadge(channel) {
  const map = {
    'Web Form': { cls: 'badge-blue', ico: 'fileText' },
    Email: { cls: 'badge-sky', ico: 'mail' },
    'API / CRM': { cls: 'badge-slate', ico: 'code' },
  };
  const cfg = map[channel] || { cls: 'badge-slate', ico: 'layers' };
  return `<span class="badge ${cfg.cls}">${icon(cfg.ico, 12)} ${esc(channel)}</span>`;
}

export function ageingBadge(category) {
  const cls =
    category === '> 5 days'
      ? 'badge-red'
      : category === '3–5 days'
        ? 'badge-amber'
        : category === '1–2 days'
          ? 'badge-sky'
          : 'badge-green';
  return `<span class="badge ${cls}">${esc(category)}</span>`;
}

/**
 * Renders the Proposal Section 9 Lead Lifecycle Stepper:
 * New -> Validation -> Duplicate Check -> Assigned -> In Progress -> Waiting for Customer -> Qualified -> Converted / Closed
 */
export function lifecycleStepper(lead) {
  const stages = [
    { key: 'New', label: 'New' },
    { key: 'Validation', label: 'Validation' },
    { key: 'Duplicate', label: 'Duplicate Check' },
    { key: 'Assigned', label: 'Assigned' },
    { key: 'In Progress', label: 'In Progress' },
    { key: 'Waiting for Customer', label: 'Waiting Customer' },
    { key: 'Qualified', label: 'Qualified' },
    { key: 'Closed', label: lead.status === 'Rejected' ? 'Rejected' : lead.status === 'Closed' ? 'Closed' : 'Converted' },
  ];

  const statusRank = {
    New: 0,
    'Validation Failed': 1,
    'Duplicate Review': 2,
    Assigned: 3,
    'In Progress': 4,
    'Waiting for Customer': 5,
    Qualified: 6,
    Converted: 7,
    Closed: 7,
    Rejected: 7,
  };

  const rank = statusRank[lead.status] ?? 0;

  return `<div class="stepper" role="list" aria-label="Lead Lifecycle Progress">
    ${stages
      .map((s, idx) => {
        let state = 'upcoming';
        let symbol = String(idx + 1);

        if (lead.status === 'Validation Failed' && idx === 1) {
          state = 'failed';
          symbol = '!';
        } else if (lead.status === 'Duplicate Review' && idx === 2) {
          state = 'flagged';
          symbol = '?';
        } else if (lead.status === 'Rejected' && idx === 7) {
          state = 'failed';
          symbol = '×';
        } else if (idx < rank || (idx === 7 && ['Converted', 'Closed'].includes(lead.status))) {
          state = 'done';
          symbol = '✓';
        } else if (idx === rank) {
          state = 'current';
        }

        const lineDone = idx < rank && lead.status !== 'Validation Failed' && lead.status !== 'Duplicate Review';

        return `<div class="step-node" role="listitem">
          <div class="step-item ${state}">
            <div class="step-circle">${symbol}</div>
            <div class="step-label">${esc(s.label)}</div>
          </div>
          ${idx < stages.length - 1 ? `<div class="step-line ${lineDone ? 'done' : ''}"></div>` : ''}
        </div>`;
      })
      .join('')}
  </div>`;
}

export function pipelineTraceHtml(steps, totalMs) {
  if (!steps || steps.length === 0) return '';
  return `<div class="pipeline-steps">
    ${steps
      .map((st) => {
        const ico =
          st.status === 'passed'
            ? icon('checkCircle', 16)
            : st.status === 'flagged'
              ? icon('alertTriangle', 16)
              : st.status === 'failed'
                ? icon('xCircle', 16)
                : icon('clock', 16);
        return `<div class="pipeline-row ${esc(st.status)}">
          <div style="margin-top:1px;">${ico}</div>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;gap:8px;">
              <strong>${esc(st.step)}</strong>
              <span class="mono" style="font-size:11px;opacity:0.75;">${st.durationMs} ms</span>
            </div>
            <div style="font-size:12px;opacity:0.9;margin-top:2px;">${esc(st.detail)}</div>
          </div>
        </div>`;
      })
      .join('')}
    ${
      totalMs !== undefined
        ? `<div style="display:flex;justify-content:flex-end;font-size:11.5px;color:var(--ink-muted);margin-top:4px;">
            Total ACID workflow time: <strong class="mono" style="margin-left:5px;color:var(--ink-primary);">${totalMs} ms</strong>
          </div>`
        : ''
    }
  </div>`;
}
