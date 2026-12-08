import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, History, ShieldAlert, Users } from 'lucide-react';
import { AuditActionBadge, PermissionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api } from '../services/api';
import type { AuditLogEntry } from '../types';
import { formatBytes, formatDateTime, getApiErrorMessage } from '../utils/format';

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
  ownedDocuments: number;
  sharedAccess: number;
}

interface AdminDocumentRow {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  createdAt: string;
  deletedAt: string | null;
  owner: { id: string; name: string; email: string };
  activeCollaborators: number;
}

export function AdminDashboardPage() {
  const [tab, setTab] = useState<'users' | 'documents' | 'audit'>('users');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [documents, setDocuments] = useState<AdminDocumentRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [usersRes, docsRes, auditRes] = await Promise.all([
          api.get<{ users: AdminUserRow[] }>('/api/admin/users'),
          api.get<{ documents: AdminDocumentRow[] }>('/api/admin/documents'),
          api.get<{ logs: AuditLogEntry[] }>('/api/admin/audit?limit=30'),
        ]);
        if (!active) return;
        setUsers(usersRes.data.users);
        setDocuments(docsRes.data.documents);
        setAuditLogs(auditRes.data.logs);
      } catch (err) {
        if (active) setError(getApiErrorMessage(err, 'Admin access denied'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <DashboardLayout
      title="Administrator Console"
      subtitle="Platform-wide governance — all administrative inspections are audited"
    >
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="p-5 rounded-2xl bg-slate-900/75 border border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-400">
              Registered Users
            </p>
            <p className="text-2xl font-bold text-white mt-1">
              {loading ? '—' : users.length}
            </p>
          </div>
          <Users className="w-6 h-6 text-blue-400" />
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/75 border border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-400">
              Total Documents
            </p>
            <p className="text-2xl font-bold text-white mt-1">
              {loading ? '—' : documents.length}
            </p>
          </div>
          <FileText className="w-6 h-6 text-violet-400" />
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/75 border border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-400">
              Recent Audit Entries
            </p>
            <p className="text-2xl font-bold text-white mt-1">
              {loading ? '—' : auditLogs.length}
            </p>
          </div>
          <ShieldAlert className="w-6 h-6 text-amber-400" />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 mb-6">
        {[
          { id: 'users', label: 'Users', icon: Users },
          { id: 'documents', label: 'All Documents', icon: FileText },
          { id: 'audit', label: 'System Audit', icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'users' | 'documents' | 'audit')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                tab === t.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl bg-slate-900/75 border border-slate-800 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">
            Loading administrative records...
          </div>
        ) : tab === 'users' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase text-slate-400 bg-slate-950/40">
                  <th className="py-3 px-5">User</th>
                  <th className="py-3 px-5">Role</th>
                  <th className="py-3 px-5">Owned Docs</th>
                  <th className="py-3 px-5">Shared Access</th>
                  <th className="py-3 px-5">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-5">
                      <div className="font-medium text-white">{u.name}</div>
                      <div className="text-xs text-slate-400">{u.email}</div>
                    </td>
                    <td className="py-3 px-5">
                      <PermissionBadge permission={u.role} />
                    </td>
                    <td className="py-3 px-5 text-slate-300">
                      {u.ownedDocuments}
                    </td>
                    <td className="py-3 px-5 text-slate-300">
                      {u.sharedAccess}
                    </td>
                    <td className="py-3 px-5 text-xs text-slate-400">
                      {formatDateTime(u.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === 'documents' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase text-slate-400 bg-slate-950/40">
                  <th className="py-3 px-5">Document</th>
                  <th className="py-3 px-5">Owner</th>
                  <th className="py-3 px-5">Size</th>
                  <th className="py-3 px-5">Status</th>
                  <th className="py-3 px-5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {documents.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-5 font-medium text-white">
                      {d.originalFilename}
                    </td>
                    <td className="py-3 px-5 text-slate-300 text-xs">
                      {d.owner.email}
                    </td>
                    <td className="py-3 px-5 text-slate-300">
                      {formatBytes(d.fileSize)}
                    </td>
                    <td className="py-3 px-5">
                      {d.deletedAt ? (
                        <span className="text-xs text-rose-400">Deleted</span>
                      ) : (
                        <span className="text-xs text-emerald-400">Active</span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right">
                      {!d.deletedAt && (
                        <Link
                          to={`/documents/${d.id}`}
                          className="text-xs text-blue-400 hover:text-blue-300 font-medium"
                        >
                          Inspect
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 uppercase text-slate-400 bg-slate-950/40">
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Document</th>
                  <th className="py-3 px-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {log.sequence}
                    </td>
                    <td className="py-3 px-4">
                      <AuditActionBadge action={log.action} />
                    </td>
                    <td className="py-3 px-4 text-slate-200">
                      {log.actor?.email || 'Anonymous'}
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      {log.document?.originalFilename || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400">
                      {formatDateTime(log.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
