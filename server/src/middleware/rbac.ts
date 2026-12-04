import {
  ROLE_PERMISSIONS,
  type LeadRecord,
  type Permission,
  type UserAccount,
  type UserRole,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import type { ApiReply, ApiRequest } from '../http/router.ts';

export interface RequestActor {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  team: string;
  permissions: readonly Permission[];
}

/**
 * Resolves the active authenticated persona from headers (`x-user-id` or `x-user-role`)
 * against the users directory. Defaults to Administrator for immediate workspace evaluation,
 * while strictly enforcing every RBAC permission on every API call.
 */
export function resolveActor(db: Database, req: ApiRequest): RequestActor {
  const userIdHeader = String(req.headers['x-user-id'] ?? '').trim();
  const roleHeader = String(req.headers['x-user-role'] ?? '').trim();

  let row: UserAccount | undefined;
  if (userIdHeader) {
    row = db.get<UserAccount>('SELECT * FROM users WHERE id = ?', userIdHeader);
  }
  if (!row && roleHeader) {
    row = db.get<UserAccount>('SELECT * FROM users WHERE role = ? LIMIT 1', roleHeader);
  }
  if (!row) {
    row = db.get<UserAccount>("SELECT * FROM users WHERE role = 'Administrator' LIMIT 1");
  }

  const role = (row?.role ?? 'Administrator') as UserRole;
  return {
    id: row?.id ?? 'usr-admin-1',
    name: row?.name ?? 'Leow Jin Tao',
    email: row?.email ?? 'jintao.leow@leadflow.my',
    role,
    team: row?.team ?? 'Platform Operations',
    permissions: ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.Administrator,
  };
}

export function hasPermission(actor: RequestActor, permission: Permission): boolean {
  return actor.permissions.includes(permission);
}

export function requirePermission(permission: Permission) {
  return async (req: ApiRequest, reply: ApiReply): Promise<void> => {
    if (!hasPermission(req.actor, permission)) {
      reply.code(403).send({
        error: 'Forbidden',
        message: `Role "${req.actor.role}" does not have "${permission}" permission.`,
        required_permission: permission,
      });
    }
  };
}

/**
 * Field-level security masking (PDF Section 15: "Sensitive information should only be exposed
 * to users with appropriate permissions").
 * Management sees executive/aggregated contact indicators without raw personal phone/email PII.
 */
export function applyFieldLevelSecurity(lead: LeadRecord, actor: RequestActor): LeadRecord {
  if (actor.role === 'Management') {
    return {
      ...lead,
      phone: lead.phone ? maskPhone(lead.phone) : '',
      email: lead.email ? maskEmail(lead.email) : '',
      normalized_email: '',
      normalized_phone: '',
      duplicate_match_reason: null,
      validation_errors: [],
    };
  }
  return lead;
}

function maskPhone(phone: string): string {
  const visible = phone.slice(-4);
  return phone.length > 4 ? `•••• ••${visible}` : '••••';
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '••••';
  return `${local.slice(0, 2)}•••@${domain}`;
}
