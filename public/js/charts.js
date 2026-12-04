import { esc } from './utils.js';

/**
 * Bespoke, zero-dependency, retina-sharp SVG & CSS data visualizations
 * implementing all 6 Management Dashboard visuals (PDF Section 13).
 */

const CHANNEL_COLORS = {
  'Web Form': '#1D4ED8',
  Email: '#0284C7',
  'API / CRM': '#0D9488',
};

// Visual 1: Lead Volume by Source
export function renderSourceBarChart(items) {
  if (!items.length) return emptyChart();
  const max = Math.max(1, ...items.map((i) => i.count));
  return `<div class="hbar-list">
    ${items
      .map((item) => {
        const w = Math.max(4, (item.count / max) * 100);
        const color = CHANNEL_COLORS[item.channel] || '#1D4ED8';
        return `<div class="hbar-row" title="${esc(item.label)}: ${item.count} leads (${item.pct}%)">
          <div class="hbar-meta">
            <span style="font-weight:600;color:var(--ink-primary);">
              ${esc(item.label)}
              <span style="font-weight:500;color:var(--ink-muted);font-size:11.5px;margin-left:4px;">· ${esc(item.channel)}</span>
            </span>
            <span class="mono" style="font-weight:600;color:var(--ink-secondary);">${item.count} <span style="color:var(--ink-muted);font-weight:400;">(${item.pct}%)</span></span>
          </div>
          <div class="hbar-track">
            <div class="hbar-fill" style="width:${w}%;background:${color};"></div>
          </div>
        </div>`;
      })
      .join('')}
  </div>`;
}

// Visual 2: Lead Volume by Owner (Workload Distribution vs Capacity)
export function renderOwnerWorkloadChart(owners) {
  if (!owners.length) return emptyChart();
  const max = Math.max(1, ...owners.map((o) => Math.max(o.total, 4)));
  return `<div class="hbar-list">
    ${owners
      .map((o) => {
        const activeW = (o.active / max) * 100;
        const convW = (o.converted / max) * 100;
        const utilPct = Math.round((o.active / Math.max(1, o.capacity)) * 100);
        return `<div class="hbar-row" title="${esc(o.ownerName)} (${esc(o.team)}): ${o.active} active, ${o.converted} converted, ${o.overdue} overdue">
          <div class="hbar-meta">
            <span>
              <strong style="color:var(--ink-primary);">${esc(o.ownerName)}</strong>
              <span style="font-size:11.5px;color:var(--ink-muted);margin-left:5px;">${esc(o.team)}</span>
            </span>
            <span class="mono" style="font-size:12px;">
              <strong>${o.total}</strong> total
              <span style="color:var(--ink-muted);">· ${o.active}/${o.capacity} cap (${utilPct}%)</span>
              ${o.overdue > 0 ? `<span style="color:var(--red-600);font-weight:700;margin-left:4px;">${o.overdue} overdue</span>` : ''}
            </span>
          </div>
          <div class="hbar-track" style="gap:2px;">
            ${activeW > 0 ? `<div class="hbar-fill" style="width:${activeW}%;background:#2563EB;border-radius:4px;" title="Active: ${o.active}"></div>` : ''}
            ${convW > 0 ? `<div class="hbar-fill" style="width:${convW}%;background:#059669;border-radius:4px;" title="Converted: ${o.converted}"></div>` : ''}
          </div>
        </div>`;
      })
      .join('')}
    <div style="display:flex;gap:16px;margin-top:4px;font-size:11.5px;color:var(--ink-muted);">
      <span style="display:inline-flex;align-items:center;gap:6px;"><span class="legend-swatch" style="background:#2563EB;"></span>Active Workload</span>
      <span style="display:inline-flex;align-items:center;gap:6px;"><span class="legend-swatch" style="background:#059669;"></span>Converted</span>
    </div>
  </div>`;
}

// Visual 3: Lead Ageing (Vertical SVG Columns across 4 exact PDF buckets)
export function renderAgeingColumnChart(buckets) {
  if (!buckets.length) return emptyChart();
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const colors = ['#059669', '#0284C7', '#D97706', '#DC2626'];
  const chartW = 460;
  const chartH = 195;
  const padTop = 26;
  const padBottom = 34;
  const plotH = chartH - padTop - padBottom;
  const colW = 66;
  const gap = (chartW - buckets.length * colW) / (buckets.length + 1);

  return `<svg viewBox="0 0 ${chartW} ${chartH}" style="width:100%;height:auto;max-height:220px;display:block;" role="img" aria-label="Lead Ageing Distribution">
    ${[0, 0.5, 1]
      .map((ratio) => {
        const y = padTop + plotH * (1 - ratio);
        return `<line x1="12" y1="${y}" x2="${chartW - 12}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="${ratio === 0 ? '' : '3 3'}" />`;
      })
      .join('')}
    ${buckets
      .map((b, idx) => {
        const barH = b.count === 0 ? 4 : Math.max(10, (b.count / max) * plotH);
        const x = gap + idx * (colW + gap);
        const y = padTop + plotH - barH;
        const fill = colors[idx % colors.length];
        return `<g>
          <rect x="${x}" y="${y}" width="${colW}" height="${barH}" rx="6" fill="${fill}" opacity="0.92">
            <title>${esc(b.category)}: ${b.count} leads</title>
          </rect>
          <text x="${x + colW / 2}" y="${y - 7}" text-anchor="middle" font-size="13" font-weight="700" fill="#0F172A" font-family="var(--font-mono)">${b.count}</text>
          <text x="${x + colW / 2}" y="${chartH - 12}" text-anchor="middle" font-size="12" font-weight="600" fill="#475569">${esc(b.category)}</text>
        </g>`;
      })
      .join('')}
  </svg>`;
}

// Visual 4: SLA Performance Donut Chart (On Track / Approaching SLA / Breached)
export function renderSlaDonutChart(segments, compliancePct) {
  const total = segments.reduce((acc, s) => acc + s.count, 0);
  const colors = {
    'On Track': '#059669',
    'Approaching SLA': '#D97706',
    Breached: '#DC2626',
  };
  const r = 64;
  const cx = 86;
  const cy = 86;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const circles = segments
    .filter((s) => s.count > 0)
    .map((s) => {
      const len = total > 0 ? (s.count / total) * circ : 0;
      const strokeDasharray = `${len} ${circ - len}`;
      const strokeDashoffset = -offset;
      offset += len;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${colors[s.status] || '#64748B'}" stroke-width="20"
        stroke-dasharray="${strokeDasharray}" stroke-dashoffset="${strokeDashoffset}"
        transform="rotate(-90 ${cx} ${cy})">
        <title>${esc(s.status)}: ${s.count} (${s.pct}%)</title>
      </circle>`;
    })
    .join('');

  return `<div class="donut-wrap">
    <svg width="172" height="172" viewBox="0 0 172 172" role="img" aria-label="SLA Performance Breakdown" style="flex-shrink:0;">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EEF2F6" stroke-width="20" />
      ${circles}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="22" font-weight="800" fill="#0F172A" font-family="var(--font-display)">${compliancePct}%</text>
      <text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="11" font-weight="600" fill="#64748B">SLA Compliant</text>
    </svg>
    <div class="donut-legend">
      ${segments
        .map(
          (s) => `<div class="legend-item">
          <div class="legend-left">
            <span class="legend-swatch" style="background:${colors[s.status] || '#64748B'};"></span>
            <span>${esc(s.status)}</span>
          </div>
          <span class="mono" style="font-weight:700;color:var(--ink-primary);">${s.count} <span style="font-weight:400;color:var(--ink-muted);">(${s.pct}%)</span></span>
        </div>`,
        )
        .join('')}
    </div>
  </div>`;
}

// Visual 5: Lead Status Funnel (New -> Assigned -> Qualified -> Converted)
export function renderStatusFunnelChart(stages) {
  if (!stages.length) return emptyChart();
  const max = Math.max(1, stages[0]?.count || 1);
  const colors = ['#1E3A8A', '#1D4ED8', '#0284C7', '#059669'];
  return `<div class="funnel-list">
    ${stages
      .map((s, idx) => {
        const w = Math.max(8, (s.count / max) * 100);
        return `<div class="funnel-stage">
          <div style="font-size:12.5px;font-weight:600;color:var(--ink-secondary);">${esc(s.stage)}</div>
          <div class="funnel-bar-bg">
            <div class="funnel-bar-fill" style="width:${w}%;background:${colors[idx % colors.length]};">${s.count}</div>
          </div>
          <div class="mono" style="text-align:right;font-size:12.5px;font-weight:700;color:var(--ink-primary);">${s.conversionPct}%</div>
        </div>`;
      })
      .join('')}
  </div>`;
}

// Visual 6: Exception Analysis (Ranked Blockers Breakdown)
export function renderExceptionAnalysisChart(items) {
  if (!items.length) {
    return `<div class="empty-state" style="padding:28px 10px;">No exceptions recorded for current filter selection.</div>`;
  }
  const max = Math.max(1, ...items.map((i) => i.total));
  return `<div class="hbar-list">
    ${items
      .map((item) => {
        const openW = (item.open / max) * 100;
        const resolvedW = (item.resolved / max) * 100;
        return `<div class="hbar-row" title="${esc(item.type)}: ${item.open} open, ${item.resolved} resolved">
          <div class="hbar-meta">
            <span style="font-weight:600;color:var(--ink-primary);">${esc(item.type)}</span>
            <span class="mono" style="font-size:12px;">
              <strong style="color:${item.open > 0 ? 'var(--red-600)' : 'var(--green-600)'};">${item.open} open</strong>
              <span style="color:var(--ink-muted);"> / ${item.total} total</span>
            </span>
          </div>
          <div class="hbar-track" style="gap:2px;">
            ${openW > 0 ? `<div class="hbar-fill" style="width:${openW}%;background:#DC2626;border-radius:4px;"></div>` : ''}
            ${resolvedW > 0 ? `<div class="hbar-fill" style="width:${resolvedW}%;background:#94A3B8;border-radius:4px;"></div>` : ''}
          </div>
        </div>`;
      })
      .join('')}
    <div style="display:flex;gap:16px;margin-top:4px;font-size:11.5px;color:var(--ink-muted);">
      <span style="display:inline-flex;align-items:center;gap:6px;"><span class="legend-swatch" style="background:#DC2626;"></span>Active / Open Blockers</span>
      <span style="display:inline-flex;align-items:center;gap:6px;"><span class="legend-swatch" style="background:#94A3B8;"></span>Resolved</span>
    </div>
  </div>`;
}

function emptyChart() {
  return `<div class="empty-state" style="padding:28px 10px;">No leads match the selected filter criteria.</div>`;
}
