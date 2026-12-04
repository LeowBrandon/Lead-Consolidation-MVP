import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc } from '../utils.js';

export async function renderAdminPage(root, ctx) {
  const isAdmin = ctx.actor.permissions.includes('admin:manage');

  async function paint() {
    const data = await api.getAdminOverview();
    const { config, rules, users, vocabularies, rbacMatrix } = data;
    const assignableUsers = users.filter((u) => ['Lead User', 'Team Lead'].includes(u.role));

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Workflow Rules, SLA Settings &amp; RBAC</h1>
          <p class="page-subtitle">Configure assignment routing, load balancing strategy, owner availability &amp; capacity, SLA targets, and role-based access control.</p>
        </div>
        <span class="badge ${isAdmin ? 'badge-green' : 'badge-amber'}">
          ${icon('shield', 12)} ${isAdmin ? 'Administrator Write Mode' : `Read-Only (${esc(ctx.actor.role)})`}
        </span>
      </div>

      ${
        !isAdmin
          ? `<div class="alert-banner alert-amber">${icon('shield', 18)} <div><strong>Configuration Locked</strong> — Only the <strong>Administrator</strong> role can modify rules, SLA targets, or owner capacities. Switch to Leow Jin Tao (Administrator) in the sidebar to edit.</div></div>`
          : ''
      }

      <div class="detail-grid" style="margin-bottom:18px;">
        <!-- SLA & Load Balancing Configuration -->
        <section class="card">
          <div class="card-header">
            <div>
              <div class="card-title">${icon('clock', 16)} SLA &amp; Load Balancing Settings</div>
              <div class="card-subtitle">Business-hours SLA clock and automated owner balancing strategy</div>
            </div>
          </div>
          <form id="admin-config-form" class="card-body form-grid">
            <div class="form-group">
              <label class="form-label">Default SLA Target (Business Hours)</label>
              <input name="sla_default_business_hours" type="number" min="1" max="80" class="form-control mono" value="${config.sla_default_business_hours}" ${!isAdmin ? 'disabled' : ''} />
            </div>
            <div class="form-group">
              <label class="form-label">Approaching SLA Reminder (Hours Left)</label>
              <input name="sla_approaching_threshold_hours" type="number" min="1" max="40" class="form-control mono" value="${config.sla_approaching_threshold_hours}" ${!isAdmin ? 'disabled' : ''} />
            </div>
            <div class="form-group">
              <label class="form-label">L2 Escalation Threshold (Hours Overdue)</label>
              <input name="sla_escalation_overdue_hours" type="number" min="1" max="48" class="form-control mono" value="${config.sla_escalation_overdue_hours}" ${!isAdmin ? 'disabled' : ''} />
            </div>
            <div class="form-group">
              <label class="form-label">Load Balancing Strategy</label>
              <select name="load_balancing_strategy" class="form-control" ${!isAdmin ? 'disabled' : ''}>
                <option value="workload_round_robin" ${config.load_balancing_strategy === 'workload_round_robin' ? 'selected' : ''}>Current Workload + Round-Robin</option>
                <option value="round_robin" ${config.load_balancing_strategy === 'round_robin' ? 'selected' : ''}>Strict Round-Robin</option>
                <option value="priority_weighted" ${config.load_balancing_strategy === 'priority_weighted' ? 'selected' : ''}>Priority-Weighted Utilization</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Business Day Start (UTC Hour)</label>
              <input name="business_hour_start" type="number" min="0" max="12" class="form-control mono" value="${config.business_hour_start}" ${!isAdmin ? 'disabled' : ''} />
            </div>
            <div class="form-group">
              <label class="form-label">Business Day End (UTC Hour)</label>
              <input name="business_hour_end" type="number" min="13" max="23" class="form-control mono" value="${config.business_hour_end}" ${!isAdmin ? 'disabled' : ''} />
            </div>
            ${
              isAdmin
                ? `<div class="form-group full" style="flex-direction:row;justify-content:flex-end;">
                    <button type="submit" class="btn btn-primary btn-sm">Save Configuration</button>
                  </div>`
                : ''
            }
          </form>
        </section>

        <!-- Controlled Vocabularies -->
        <section class="card">
          <div class="card-header">
            <div class="card-title">${icon('checkCircle', 16)} Approved Controlled Vocabularies</div>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
            <div>
              <div class="info-field-label">Approved Countries / Regions</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:4px;">
                ${vocabularies.countries.map((c) => `<span class="badge badge-slate">${esc(c)}</span>`).join('')}
              </div>
            </div>
            <div>
              <div class="info-field-label">Standardized Products / Services</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:4px;">
                ${vocabularies.products.map((p) => `<span class="badge badge-blue">${esc(p)}</span>`).join('')}
              </div>
            </div>
            <div>
              <div class="info-field-label">Controlled Lead Sources</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:4px;">
                ${vocabularies.leadSources.map((s) => `<span class="badge badge-sky">${esc(s)}</span>`).join('')}
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- Assignment Rules Table (PDF Section 7) -->
      <section class="card" style="margin-bottom:18px;">
        <div class="card-header">
          <div>
            <div class="card-title">${icon('sliders', 16)} Automated Lead Assignment Rules</div>
            <div class="card-subtitle">Evaluated in priority order by Product, Region, and Lead Type</div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Priority</th>
                <th>Rule Name</th>
                <th>Criteria Type</th>
                <th>Match Value</th>
                <th>Target Team</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${rules
                .map(
                  (r) => `<tr>
                  <td class="mono" style="font-weight:700;">#${r.priority_order}</td>
                  <td><strong>${esc(r.rule_name)}</strong></td>
                  <td><span class="badge badge-blue">${esc(r.rule_type)}</span></td>
                  <td class="mono">${esc(r.match_value)}</td>
                  <td><strong>${esc(r.target_team)}</strong></td>
                  <td>
                    <button type="button" class="toggle-pill ${r.is_active ? 'on' : 'off'} toggle-rule-btn" data-rule-id="${r.id}" data-active="${r.is_active ? '1' : '0'}" ${!isAdmin ? 'disabled' : ''}>
                      ${r.is_active ? '● Active' : '○ Disabled'}
                    </button>
                  </td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- Team Availability & Capacity (PDF Section 7 Load Balancing) -->
      <section class="card" style="margin-bottom:18px;">
        <div class="card-header">
          <div>
            <div class="card-title">${icon('users', 16)} Owner Availability &amp; Workload Capacity</div>
            <div class="card-subtitle">Toggle availability to test load balancing failover and Assignment Failure exception alerts</div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Owner</th>
                <th>Team</th>
                <th>Region / Specialty</th>
                <th>Active Workload</th>
                <th>Max Capacity</th>
                <th>Availability</th>
              </tr>
            </thead>
            <tbody>
              ${assignableUsers
                .map(
                  (u) => `<tr>
                  <td><span class="cell-primary">${esc(u.name)}</span><span class="cell-secondary">${esc(u.email)}</span></td>
                  <td><strong>${esc(u.team)}</strong></td>
                  <td>${esc(u.region)} · ${esc(u.specialty)}</td>
                  <td class="mono"><strong>${u.active_leads}</strong> / ${u.max_capacity}</td>
                  <td>
                    <input type="number" min="1" max="50" value="${u.max_capacity}" class="filter-select mono cap-input" data-user-id="${esc(u.id)}" style="width:72px;" ${!isAdmin ? 'disabled' : ''} />
                  </td>
                  <td>
                    <button type="button" class="toggle-pill ${u.is_available ? 'on' : 'off'} toggle-avail-btn" data-user-id="${esc(u.id)}" data-avail="${u.is_available ? '1' : '0'}" ${!isAdmin ? 'disabled' : ''}>
                      ${u.is_available ? '● Available' : '○ Out of Office'}
                    </button>
                  </td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 5-Role Security & Access Control Matrix (PDF Section 15) -->
      <section class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${icon('shield', 16)} Role-Based Access Control (RBAC) Matrix</div>
            <div class="card-subtitle">Enforced on every REST API route plus PII field-level masking for Management role</div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Scope Summary</th>
                <th>Granted Permissions</th>
              </tr>
            </thead>
            <tbody>
              ${[
                ['Lead User', 'Create and update assigned leads only; restricted from management BI and admin rules.'],
                ['Lead Reviewer', 'Review validation failures, execute inline revalidation, and resolve side-by-side duplicate matches.'],
                ['Team Lead', 'Full team visibility, manual reassignment, escalation management, exception resolution, and team analytics.'],
                ['Management', 'Read-only enterprise BI dashboards, KPIs, audit review, and PII-masked lead directory.'],
                ['Administrator', 'Full system governance including routing rules, SLA configuration, team capacities, and workflows.'],
              ]
                .map(
                  ([role, desc]) => `<tr>
                  <td><strong>${esc(role)}</strong></td>
                  <td style="color:var(--ink-secondary);max-width:300px;">${esc(desc)}</td>
                  <td>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;">
                      ${(rbacMatrix[role] || []).map((p) => `<span class="badge badge-slate mono" style="font-size:10.5px;">${esc(p)}</span>`).join('')}
                    </div>
                  </td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;

    root.querySelector('#admin-config-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api.updateConfig({
          sla_default_business_hours: Number(fd.get('sla_default_business_hours')),
          sla_approaching_threshold_hours: Number(fd.get('sla_approaching_threshold_hours')),
          sla_escalation_overdue_hours: Number(fd.get('sla_escalation_overdue_hours')),
          business_hour_start: Number(fd.get('business_hour_start')),
          business_hour_end: Number(fd.get('business_hour_end')),
          load_balancing_strategy: String(fd.get('load_balancing_strategy')),
        });
        ctx.toast('SLA and load-balancing configuration updated.', 'success');
        paint();
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });

    root.querySelectorAll('.toggle-rule-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.ruleId);
        const isActive = btn.dataset.active !== '1';
        try {
          await api.updateRule(id, { is_active: isActive });
          ctx.toast(`Rule #${id} ${isActive ? 'activated' : 'disabled'}.`, 'success');
          paint();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      });
    });

    root.querySelectorAll('.toggle-avail-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const userId = btn.dataset.userId;
        const isAvailable = btn.dataset.avail !== '1';
        try {
          await api.updateUserCapacity(userId, { is_available: isAvailable });
          ctx.toast(`Updated owner availability to ${isAvailable ? 'Available' : 'Out of Office'}.`, 'success');
          paint();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      });
    });

    root.querySelectorAll('.cap-input').forEach((inp) => {
      inp.addEventListener('change', async () => {
        try {
          await api.updateUserCapacity(inp.dataset.userId, { max_capacity: Number(inp.value) });
          ctx.toast('Updated owner capacity limit.', 'success');
          paint();
        } catch (err) {
          ctx.toast(err.message, 'error');
        }
      });
    });
  }

  await paint();
}
