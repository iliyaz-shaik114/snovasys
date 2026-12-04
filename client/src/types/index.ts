export type UserRole = 'USER' | 'ADMIN';
export type PermissionLevel = 'VIEW' | 'DOWNLOAD';
export type EffectivePermission = 'OWNER' | 'ADMIN' | PermissionLevel;

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface DocumentItem {
  id: string;
  ownerId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  owner: {
    id: string;
    name: string;
    email: string;
  };
  activeCollaborators?: number;
  effectivePermission?: EffectivePermission;
  sharedAt?: string;
}

export interface ShareEntry {
  id: string;
  permissionLevel: PermissionLevel;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
  grantor?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface AuditLogEntry {
  id: string;
  sequence: number;
  actorId: string | null;
  action: string;
  documentId: string | null;
  targetUserId: string | null;
  timestamp: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  previousHash: string;
  entryHash: string;
  actor: { id: string; name: string; email: string } | null;
  document: { id: string; originalFilename: string } | null;
  targetUser: { id: string; name: string; email: string } | null;
}

export interface AuditVerification {
  valid: boolean;
  totalEntries: number;
  verifiedEntries: number;
  brokenAtSequence: number | null;
  brokenEntryId: string | null;
  reason: string | null;
}

export interface DashboardData {
  stats: {
    totalOwned: number;
    sharedWithOthers: number;
    sharedWithMe: number;
    activeCollaborators: number;
  };
  recentDocuments: DocumentItem[];
  recentAuditEvents: AuditLogEntry[];
}
