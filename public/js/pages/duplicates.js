import { api } from '../api.js';
import { channelBadge, statusBadge } from '../components.js';
import { icon } from '../icons.js';
import { esc, fmtDateTime } from '../utils.js';

export async function renderDuplicatesPage(root, ctx) {
  let includeResolved = false;

  async function paint() {
    const res = await api.getDuplicates(includeResolved);
    const pairs = res.pairs || [];
    const canReview = ctx.actor.permissions.includes('duplicate:review');

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Duplicate Review Queue</h1>
          <p class="page-subtitle">Side-by-side comparison of rule-matched incoming leads vs existing master records (Email, Company + Phone, Company + Contact, Normalized Company + Domain).</p>
        </div>
        <div class="page-actions">
          <button id="toggle-resolved-dups" class="btn btn-secondary" type="button">
            ${includeResolved ? 'Show Pending Only' : 'Include Resolved History'}
          </button>
        </div>
      </div>

      ${
        !canReview
          ? `<div class="alert-banner alert-amber">${icon('shield', 18)} <div><strong>Review Actions Restricted (${esc(ctx.actor.role)})</strong> — Switch to <strong>Lead Reviewer</strong>, <strong>Team Lead</strong>, or <strong>Administrator</strong> to resolve duplicates.</div></div>`
          : ''
      }

      ${
        pairs.length === 0
          ? `<div class="card"><div class="empty-state">
              ${icon('checkCircle', 34)}
              <h3>Zero pending duplicate reviews</h3>
              <p>All incoming leads are deduplicated. Submit a duplicate lead in the Intake Hub to test side-by-side resolution.</p>
            </div></div>`
          : pairs.map((pair) => renderPairCard(pair, canReview)).join('')
      }
    `;

    root.querySelector('#toggle-resolved-dups')?.addEventListener('click', () => {
      includeResolved = !includeResolved;
      paint();
    });

    root.querySelectorAll('.dup-action-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const leadId = btn.dataset.leadId;
        const action = btn.dataset.action;
        const noteInput = root.querySelector(`#dup-note-${leadId}`);
        const notes = noteInput ? noteInput.value.trim() : '';
        try {
          const result = await api.resolveDuplicate(leadId, { action, notes });
          ctx.toast(`Duplicate ${leadId} resolved: "${action}" -> Status: ${result.lead.status}.`, 'success');
          ctx.refreshShell();
          paint();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      });
    });

    root.querySelectorAll('.open-lead-link').forEach((btn) => {
      btn.addEventListener('click', () => ctx.navigate('lead', { leadId: btn.dataset.leadId }));
    });
  }

  await paint();
}

function renderPairCard(pair, canReview) {
  const n = pair.newLead;
  const e = pair.existingLead;
  const isPending = n.status === 'Duplicate Review';

  const compareRows = [
    {
      label: 'Company',
      newVal: n.company,
      exVal: e?.company || '—',
      sub: e && n.normalized_company && n.normalized_company === e.normalized_company
        ? `Normalized match: "${n.normalized_company}"`
        : '',
      matched: Boolean(e && n.normalized_company && n.normalized_company === e.normalized_company),
    },
    {
      label: 'Contact',
      newVal: n.contact_name,
      exVal: e?.contact_name || '—',
      matched: Boolean(e && n.contact_name && n.contact_name.toLowerCase() === (e.contact_name || '').toLowerCase()),
    },
    {
      label: 'Email',
      newVal: n.email,
      exVal: e?.email || '—',
      sub: e && n.email_domain && n.email_domain === e.email_domain ? `Domain match: @${n.email_domain}` : '',
      matched: Boolean(e && n.normalized_email && (n.normalized_email === e.normalized_email || n.email_domain === e.email_domain)),
    },
    {
      label: 'Phone',
      newVal: n.phone || '—',
      exVal: e?.phone || '—',
      matched: Boolean(e && n.normalized_phone && n.normalized_phone === e.normalized_phone),
    },
    {
      label: 'Source & Channel',
      newVal: `${n.lead_source} (${n.intake_channel})`,
      exVal: e ? `${e.lead_source} (${e.intake_channel})` : '—',
      matched: false,
    },
    {
      label: 'Created Date',
      newVal: fmtDateTime(n.created_at),
      exVal: e ? fmtDateTime(e.created_at) : '—',
      matched: false,
    },
  ];

  return `<article class="dup-card">
    <div class="card-header">
      <div>
        <div class="card-title">
          <span class="badge ${n.duplicate_confidence === 'High' ? 'badge-red' : 'badge-amber'}">${esc(n.duplicate_confidence)} Confidence Match</span>
          <span class="mono" style="color:var(--brand-600);">${esc(n.lead_id)}</span>
          <span style="color:var(--ink-faint);">vs</span>
          ${
            e
              ? `<button type="button" class="btn btn-ghost btn-sm mono open-lead-link" data-lead-id="${esc(e.lead_id)}" style="padding:0 6px;height:24px;">${esc(e.lead_id)}</button>`
              : '<span class="mono">Unlinked</span>'
          }
          ${statusBadge(n.status)}
        </div>
        <div class="card-subtitle">${esc(n.duplicate_match_reason || 'Rule-based match flagged for reviewer verification.')}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        ${channelBadge(n.intake_channel)}
        <button type="button" class="btn btn-secondary btn-sm open-lead-link" data-lead-id="${esc(n.lead_id)}">Inspect Lead</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="dup-compare-table">
        <thead>
          <tr>
            <th style="width:170px;">Field</th>
            <th>New Lead (${esc(n.lead_id)})</th>
            <th>Existing Master Lead (${esc(e?.lead_id || 'None')})</th>
            <th style="width:220px;">Rule Match Proof</th>
          </tr>
        </thead>
        <tbody>
          ${compareRows
            .map(
              (r) => `<tr>
              <td style="font-weight:600;color:var(--ink-secondary);">${esc(r.label)}</td>
              <td class="${r.matched ? 'dup-match-cell' : ''}">${esc(r.newVal)}</td>
              <td class="${r.matched ? 'dup-match-cell' : ''}">${esc(r.exVal)}</td>
              <td>${
                r.matched
                  ? `<span class="badge badge-amber">${esc(r.sub || 'Exact Match')}</span>`
                  : '<span style="color:var(--ink-faint);font-size:12px;">—</span>'
              }</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>

    ${
      isPending
        ? `<div class="dup-actions-bar">
            <input id="dup-note-${esc(n.lead_id)}" class="filter-select" style="flex:1;min-width:220px;" placeholder="Optional reviewer audit notes..." ${!canReview ? 'disabled' : ''} />
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm dup-action-btn" data-lead-id="${esc(n.lead_id)}" data-action="Merge / Link" ${!canReview ? 'disabled' : ''}>${icon('gitMerge', 14)} Merge / Link</button>
              <button type="button" class="btn btn-success btn-sm dup-action-btn" data-lead-id="${esc(n.lead_id)}" data-action="Keep as New" ${!canReview ? 'disabled' : ''}>${icon('check', 14)} Keep as New</button>
              <button type="button" class="btn btn-danger-soft btn-sm dup-action-btn" data-lead-id="${esc(n.lead_id)}" data-action="Reject" ${!canReview ? 'disabled' : ''}>${icon('xCircle', 14)} Reject</button>
              <button type="button" class="btn btn-secondary btn-sm dup-action-btn" data-lead-id="${esc(n.lead_id)}" data-action="Mark as False Positive" ${!canReview ? 'disabled' : ''}>Mark as False Positive</button>
            </div>
          </div>`
        : `<div class="dup-actions-bar">
            <span style="font-size:12.5px;color:var(--ink-muted);">Decision recorded in audit history: <strong>${esc(pair.exception?.resolution || n.status)}</strong></span>
          </div>`
    }
  </article>`;
}
