/**
 * Role-based access control (RBAC).
 * Roles: super_admin (platform) > owner (agency admin) > manager > executive > analyst (read-only).
 */

export const PERMISSIONS = [
  'dashboard:view',
  'leads:read', 'leads:write', 'leads:delete',
  'contacts:write',
  'deals:write',
  'tasks:write',
  'meetings:write',
  'proposals:write',
  'clients:write',
  'finance:manage',
  'audits:generate', 'audits:approve',
  'outreach:write', 'outreach:send',
  'templates:manage',
  'automations:manage',
  'reports:view',
  'settings:manage',
  'users:manage',
  'export:data',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ANALYST: Permission[] = [
  'dashboard:view', 'leads:read', 'reports:view',
];

const EXECUTIVE: Permission[] = [
  ...ANALYST,
  'leads:write', 'contacts:write', 'deals:write', 'tasks:write', 'meetings:write',
  'proposals:write', 'clients:write', 'audits:generate', 'audits:approve',
  'outreach:write', 'outreach:send', 'export:data',
];

const MANAGER: Permission[] = [
  ...EXECUTIVE,
  'leads:delete', 'finance:manage', 'templates:manage', 'automations:manage',
];

const OWNER: Permission[] = [
  ...MANAGER,
  'settings:manage', 'users:manage',
];

export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  super_admin: [...PERMISSIONS],
  owner: OWNER,
  manager: MANAGER,
  executive: EXECUTIVE,
  analyst: ANALYST,
};

export function can(role: string, perm: Permission): boolean {
  return (ROLE_PERMISSIONS[role] ?? []).includes(perm);
}

export function isReadOnly(role: string): boolean {
  return role === 'analyst';
}
