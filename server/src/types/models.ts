export type UserRole = 'USER' | 'ADMIN';
export type PermissionLevel = 'VIEW' | 'DOWNLOAD';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: Date;
  updated_at: Date;
}

export interface DocumentRow {
  id: string;
  owner_id: string;
  original_filename: string;
  storage_key: string;
  mime_type: string;
  file_size: number;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export interface DocumentPermissionRow {
  id: string;
  document_id: string;
  user_id: string;
  permission_level: PermissionLevel;
  granted_by: string;
  created_at: Date;
  updated_at: Date;
  revoked_at: Date | null;
}
