/**
 * Typed REST API client carrying active RBAC persona context.
 */
let currentUserId = localStorage.getItem('leadflow_user_id') || 'usr-admin-1';

export function getActiveUserId() {
  return currentUserId;
}

export function setActiveUserId(userId) {
  currentUserId = userId;
  localStorage.setItem('leadflow_user_id', userId);
}

async function request(method, url, body, extraHeaders = {}) {
  const headers = {
    'X-User-Id': currentUserId,
    ...extraHeaders,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(data.message || data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

function toQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'All') {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const api = {
  getMe: () => request('GET', '/api/auth/me'),
  getUsers: () => request('GET', '/api/auth/users'),

  getOperationalSummary: () => request('GET', '/api/dashboard/operational'),
  getManagementAnalytics: (filters) => request('GET', `/api/dashboard/management${toQuery(filters)}`),

  getLeads: (filters) => request('GET', `/api/leads${toQuery(filters)}`),
  getLeadDetail: (leadId) => request('GET', `/api/leads/${encodeURIComponent(leadId)}`),
  updateLead: (leadId, body) => request('PATCH', `/api/leads/${encodeURIComponent(leadId)}`, body),
  revalidateLead: (leadId, body) => request('POST', `/api/leads/${encodeURIComponent(leadId)}/revalidate`, body),
  reassignLead: (leadId, body) => request('POST', `/api/leads/${encodeURIComponent(leadId)}/reassign`, body),
  escalateLead: (leadId, body) => request('POST', `/api/leads/${encodeURIComponent(leadId)}/escalate`, body),

  submitFormLead: (body) => request('POST', '/api/intake/form', body),
  previewEmailLead: (body) => request('POST', '/api/intake/email/preview', body),
  submitEmailLead: (body) => request('POST', '/api/intake/email', body),
  submitApiLead: (body, headers) => request('POST', '/api/intake/api', body, headers),
  submitBatchLeads: (body) => request('POST', '/api/intake/batch', body),
  getIntakeRecords: (limit = 20) => request('GET', `/api/intake/records?limit=${limit}`),

  getDuplicates: (includeResolved = false) =>
    request('GET', `/api/duplicates?include_resolved=${includeResolved ? 'true' : 'false'}`),
  resolveDuplicate: (leadId, body) =>
    request('POST', `/api/duplicates/${encodeURIComponent(leadId)}/resolve`, body),

  getExceptions: (filters) => request('GET', `/api/exceptions${toQuery(filters)}`),
  updateException: (exceptionId, body) =>
    request('PATCH', `/api/exceptions/${encodeURIComponent(exceptionId)}`, body),

  getNotifications: (filters) => request('GET', `/api/notifications${toQuery(filters)}`),
  markNotificationRead: (id) => request('PATCH', `/api/notifications/${id}/read`),
  markAllNotificationsRead: () => request('POST', '/api/notifications/read-all'),
  runSlaSweep: () => request('POST', '/api/sla/sweep'),

  getAuditLogs: (filters) => request('GET', `/api/audit${toQuery(filters)}`),

  getAdminOverview: () => request('GET', '/api/admin/overview'),
  updateConfig: (body) => request('PATCH', '/api/admin/config', body),
  createRule: (body) => request('POST', '/api/admin/rules', body),
  updateRule: (id, body) => request('PATCH', `/api/admin/rules/${id}`, body),
  deleteRule: (id) => request('DELETE', `/api/admin/rules/${id}`),
  updateUserCapacity: (userId, body) => request('PATCH', `/api/admin/users/${encodeURIComponent(userId)}`, body),
};
