import { api, getActiveUserId, setActiveUserId } from './api.js';
import { icon } from './icons.js';
import { esc, fmtShortTime } from './utils.js';
import { renderAdminPage } from './pages/admin.js';
import { renderAuditPage } from './pages/audit.js';
import { renderDuplicatesPage } from './pages/duplicates.js';
import { renderExceptionsPage } from './pages/exceptions.js';
import { renderIntakePage } from './pages/intake.js';
import { renderLeadDetailPage } from './pages/leadDetail.js';
import { renderManagementPage } from './pages/management.js';
import { renderNotificationsPage } from './pages/notifications.js';
import { renderOperationalPage } from './pages/operational.js';

const PAGE_TITLES = {
  operational: 'Operational Workspace',
  lead: 'Lead 360° Detail',
  intake: 'Multi-Channel Intake Hub',
  duplicates: 'Duplicate Review Queue',
  exceptions: 'Exception Management',
  management: 'Management BI Dashboard',
  notifications: 'Notifications & Escalations',
  audit: 'Global Audit History',
  admin: 'Rules, SLA & RBAC Admin',
};

const appState = {
  route: 'operational',
  params: {},
  actor: null,
  users: [],
  opSummary: null,
  unreadCount: 0,
  notifPopoverOpen: false,
  globalSearch: '',
};

const sidebarEl = document.getElementById('sidebar');
const topbarEl = document.getElementById('topbar');
const viewRootEl = document.getElementById('view-root');
const toastRootEl = document.getElementById('toast-root');

function toast(message, variant = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.innerHTML = `<span>${esc(message)}</span>`;
  toastRootEl.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms';
    setTimeout(() => el.remove(), 200);
  }, 3800);
}

function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (!raw) return { route: 'operational', params: {} };
  const [route, arg] = raw.split('/');
  if (route === 'lead' && arg) {
    return { route: 'lead', params: { leadId: decodeURIComponent(arg) } };
  }
  return { route: PAGE_TITLES[route] ? route : 'operational', params: {} };
}

function navigate(route, params = {}) {
  appState.route = route;
  appState.params = params;
  appState.notifPopoverOpen = false;
  const targetHash = route === 'lead' && params.leadId ? `#/lead/${encodeURIComponent(params.leadId)}` : `#/${route}`;
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  } else {
    renderCurrentRoute();
  }
}

async function refreshShell() {
  const [meRes, usersRes, opSummary, notifRes] = await Promise.all([
    api.getMe(),
    api.getUsers(),
    api.getOperationalSummary(),
    api.getNotifications({}),
  ]);
  appState.actor = meRes.actor;
  appState.users = usersRes.users || [];
  appState.opSummary = opSummary;
  appState.unreadCount = notifRes.unreadCount ?? 0;
  renderSidebar();
  renderTopbar();
}

function renderSidebar() {
  const s = appState.opSummary || { duplicateReviews: 0, openExceptions: 0, myOverdueLeads: 0 };
  const activeRoute = appState.route === 'lead' ? 'operational' : appState.route;
  const perms = appState.actor?.permissions || [];

  const navGroups = [
    {
      label: 'Operations',
      items: [
        { id: 'operational', label: 'Lead Register', ico: 'layers', badge: s.myOverdueLeads > 0 ? { text: `${s.myOverdueLeads} overdue`, cls: 'danger' } : null },
        { id: 'intake', label: 'Lead Intake (3 Channels)', ico: 'plusCircle', disabled: !perms.includes('lead:create') },
        { id: 'duplicates', label: 'Duplicate Review', ico: 'copyCheck', disabled: !perms.includes('duplicate:review'), badge: s.duplicateReviews > 0 ? { text: String(s.duplicateReviews), cls: 'amber' } : null },
        { id: 'exceptions', label: 'Exceptions', ico: 'alertTriangle', badge: s.openExceptions > 0 ? { text: String(s.openExceptions), cls: 'danger' } : null },
      ],
    },
    {
      label: 'Visibility & Governance',
      items: [
        { id: 'management', label: 'Management BI', ico: 'barChart' },
        { id: 'notifications', label: 'Notifications', ico: 'bell', badge: appState.unreadCount > 0 ? { text: String(appState.unreadCount), cls: 'danger' } : null },
        { id: 'audit', label: 'Audit History', ico: 'history' },
        { id: 'admin', label: 'Rules & RBAC', ico: 'sliders' },
      ],
    },
  ];

  // Key role personas for clean 1-click RBAC switching
  const activeId = getActiveUserId();

  sidebarEl.innerHTML = `
    <div class="sidebar-brand">
      <div class="brand-mark">${icon('layers', 18)}</div>
      <div>
        <div class="brand-title">LeadFlow MVP</div>
        <div class="brand-sub">Controlled Lead Lifecycle</div>
      </div>
    </div>

    <nav class="sidebar-nav">
      ${navGroups
        .map(
          (g) => `<div>
          <div class="nav-section-label">${esc(g.label)}</div>
          <div class="nav-list">
            ${g.items
              .map(
                (item) => `<button type="button" class="nav-item ${activeRoute === item.id ? 'active' : ''}" data-nav="${item.id}" id="nav-${item.id}">
                ${icon(item.ico, 17)}
                <span>${esc(item.label)}</span>
                ${item.badge ? `<span class="nav-badge ${item.badge.cls}">${esc(item.badge.text)}</span>` : ''}
              </button>`,
              )
              .join('')}
          </div>
        </div>`,
        )
        .join('')}
    </nav>

    <div class="sidebar-footer">
      <div class="persona-box">
        <div class="persona-label">
          <span>Active Persona</span>
          <span class="persona-role-tag">${esc(appState.actor?.role || '')}</span>
        </div>
        <select id="persona-switcher" class="persona-select" aria-label="Switch Active RBAC Persona">
          ${appState.users
            .map(
              (u) => `<option value="${esc(u.id)}" ${u.id === activeId ? 'selected' : ''}>${esc(u.name)} — ${esc(u.role)}</option>`,
            )
            .join('')}
        </select>
        <div class="persona-meta">${esc(appState.actor?.team || '')} · ${esc(appState.actor?.email || '')}</div>
      </div>
    </div>
  `;

  sidebarEl.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });

  sidebarEl.querySelector('#persona-switcher')?.addEventListener('change', async (e) => {
    setActiveUserId(e.target.value);
    await refreshShell();
    toast(`Switched persona to ${appState.actor.name} (${appState.actor.role}).`, 'success');
    renderCurrentRoute();
  });
}

function renderTopbar() {
  const title = PAGE_TITLES[appState.route] || 'Lead Consolidation MVP';
  topbarEl.innerHTML = `
    <div class="topbar-left">
      <span class="topbar-title">${esc(title)}</span>
      <span class="topbar-divider"></span>
      <div class="topbar-search">
        ${icon('search', 15)}
        <input id="global-search-input" type="search" placeholder="Quick search leads (press Enter)..." value="${esc(appState.globalSearch)}" />
      </div>
    </div>
    <div class="topbar-actions">
      <div class="popover-anchor">
        <button id="notif-bell-btn" class="btn btn-secondary btn-icon" type="button" aria-label="Notifications">
          ${icon('bell', 16)}
          ${appState.unreadCount > 0 ? `<span class="notif-dot-count">${appState.unreadCount > 99 ? '99+' : appState.unreadCount}</span>` : ''}
        </button>
        <div id="notif-popover-slot"></div>
      </div>
    </div>
  `;

  const searchEl = topbarEl.querySelector('#global-search-input');
  searchEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      appState.globalSearch = e.target.value;
      navigate('operational');
    }
  });

  topbarEl.querySelector('#notif-bell-btn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    appState.notifPopoverOpen = !appState.notifPopoverOpen;
    if (appState.notifPopoverOpen) {
      await openNotifPopover();
    } else {
      const slot = document.getElementById('notif-popover-slot');
      if (slot) slot.innerHTML = '';
    }
  });
}

async function openNotifPopover() {
  const slot = document.getElementById('notif-popover-slot');
  if (!slot) return;
  const res = await api.getNotifications({});
  const recent = (res.notifications || []).slice(0, 8);

  slot.innerHTML = `
    <div class="notif-popover">
      <div class="card-header" style="padding:12px 16px;">
        <strong style="font-size:13.5px;">Notifications (${res.unreadCount} unread)</strong>
        <button type="button" id="pop-mark-read" class="btn btn-ghost btn-sm">Mark all read</button>
      </div>
      <div class="notif-list">
        ${
          recent.length === 0
            ? `<div class="empty-state" style="padding:24px;">All caught up!</div>`
            : recent
                .map(
                  (n) => `<div class="notif-row ${n.is_read ? '' : 'unread'}" data-lead-id="${esc(n.lead_id || '')}" data-notif-id="${n.id}">
                  <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:2px;">
                    <strong style="font-size:12.5px;">${esc(n.title)}</strong>
                    <span class="mono" style="font-size:10.5px;color:var(--ink-muted);white-space:nowrap;">${fmtShortTime(n.created_at)}</span>
                  </div>
                  <div style="font-size:12px;color:var(--ink-secondary);">${esc(n.message)}</div>
                </div>`,
                )
                .join('')
        }
      </div>
      <div style="padding:10px 16px;border-top:1px solid var(--border-subtle);text-align:center;">
        <button type="button" id="pop-view-all" class="btn btn-ghost btn-sm" style="width:100%;">View All Notifications &amp; Escalations →</button>
      </div>
    </div>
  `;

  slot.querySelector('#pop-mark-read')?.addEventListener('click', async () => {
    await api.markAllNotificationsRead();
    appState.notifPopoverOpen = false;
    await refreshShell();
  });

  slot.querySelector('#pop-view-all')?.addEventListener('click', () => navigate('notifications'));

  slot.querySelectorAll('.notif-row').forEach((row) => {
    row.addEventListener('click', async () => {
      await api.markNotificationRead(row.dataset.notifId);
      appState.notifPopoverOpen = false;
      await refreshShell();
      if (row.dataset.leadId) navigate('lead', { leadId: row.dataset.leadId });
    });
  });
}

document.addEventListener('click', (e) => {
  if (appState.notifPopoverOpen && !e.target.closest('.popover-anchor')) {
    appState.notifPopoverOpen = false;
    const slot = document.getElementById('notif-popover-slot');
    if (slot) slot.innerHTML = '';
  }
});

async function renderCurrentRoute() {
  renderSidebar();
  renderTopbar();
  const ctx = {
    actor: appState.actor,
    params: appState.params,
    globalSearch: appState.globalSearch,
    navigate,
    refreshShell,
    toast,
  };

  try {
    switch (appState.route) {
      case 'operational':
        await renderOperationalPage(viewRootEl, ctx);
        break;
      case 'lead':
        await renderLeadDetailPage(viewRootEl, ctx);
        break;
      case 'intake':
        await renderIntakePage(viewRootEl, ctx);
        break;
      case 'duplicates':
        await renderDuplicatesPage(viewRootEl, ctx);
        break;
      case 'exceptions':
        await renderExceptionsPage(viewRootEl, ctx);
        break;
      case 'management':
        await renderManagementPage(viewRootEl, ctx);
        break;
      case 'notifications':
        await renderNotificationsPage(viewRootEl, ctx);
        break;
      case 'audit':
        await renderAuditPage(viewRootEl, ctx);
        break;
      case 'admin':
        await renderAdminPage(viewRootEl, ctx);
        break;
      default:
        await renderOperationalPage(viewRootEl, ctx);
    }
  } catch (err) {
    viewRootEl.innerHTML = `<div class="card"><div class="empty-state">
      ${icon('alertTriangle', 32)}
      <h3>Error loading view</h3>
      <p>${esc(err.message)}</p>
    </div></div>`;
  }
}

window.addEventListener('hashchange', () => {
  const parsed = parseHash();
  appState.route = parsed.route;
  appState.params = parsed.params;
  renderCurrentRoute();
});

async function bootstrap() {
  const parsed = parseHash();
  appState.route = parsed.route;
  appState.params = parsed.params;
  await refreshShell();
  await renderCurrentRoute();
}

bootstrap();
