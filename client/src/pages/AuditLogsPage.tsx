import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AuditActionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api } from '../services/api';
import type { AuditLogEntry, AuditVerification } from '../types';
import { formatDateTime, getApiErrorMessage } from '../utils/format';

const ACTION_OPTIONS = [
  '',
  'USER_REGISTER',
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILED',
  'AUTH_LOGOUT',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_VIEW',
  'DOCUMENT_DOWNLOAD',
  'DOCUMENT_SHARE',
  'DOCUMENT_REVOKE',
  'DOCUMENT_DELETE',
  'ACCESS_DENIED',
  'ADMIN_ACCESS',
  'ADMIN_AUDIT_VERIFY',
];

export function AuditLogsPage() {
  const [searchParams] = useSearchParams();
  const documentIdFilter = searchParams.get('documentId');

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [verification, setVerification] = useState<AuditVerification | null>(
    null
  );
  const [verifying, setVerifying] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint = documentIdFilter
        ? `/api/documents/${encodeURIComponent(documentIdFilter)}/audit`
        : '/api/audit';
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (search.trim()) params.set('search', search.trim());
      if (action) params.set('action', action);
      if (from) params.set('from', new Date(from).toISOString());
      if (to) params.set('to', new Date(to).toISOString());

      const res = await api.get<{
        logs: AuditLogEntry[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`${endpoint}?${params.toString()}`);

      setLogs(res.data.logs);
      setTotalPages(res.data.pagination.totalPages);
      setTotal(res.data.pagination.total);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load audit trail'));
    } finally {
      setLoading(false);
    }
  }, [documentIdFilter, page, search, action, from, to]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    try {
      const res = await api.get<{ verification: AuditVerification }>(
        '/api/audit/verify'
      );
      setVerification(res.data.verification);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Verification failed'));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <DashboardLayout
      title={documentIdFilter ? 'Document Audit History' : 'Tamper-Evident Audit Logs'}
      subtitle="Append-only SHA-256 hash-chained security ledger (read-only)"
      actions={
        <button
          type="button"
          onClick={handleVerifyChain}
          disabled={verifying}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-sm font-semibold text-white transition cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>{verifying ? 'Verifying...' : 'Verify Hash Chain'}</span>
        </button>
      }
    >
      {verification && (
        <div
          className={`mb-6 p-4 rounded-xl border flex items-start gap-3 text-sm ${
            verification.valid
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {verification.valid ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-semibold">
              {verification.valid
                ? `Hash chain intact — ${verification.verifiedEntries} of ${verification.totalEntries} entries cryptographically verified.`
                : `TAMPERING DETECTED at sequence #${verification.brokenAtSequence}`}
            </p>
            {verification.reason && (
              <p className="text-xs mt-1 opacity-90">{verification.reason}</p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Filters (hidden if scoped to single document without query filters) */}
      {!documentIdFilter && (
        <div className="mb-6 p-4 rounded-2xl bg-slate-900/75 border border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search actor, file, IP..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Actions</option>
            {ACTION_OPTIONS.filter(Boolean).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      )}

      {/* Read-only Table */}
      <div className="rounded-2xl bg-slate-900/75 border border-slate-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            Immutable Ledger ({total} records)
          </span>
          <span>PostgreSQL UPDATE/DELETE triggers active</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400 bg-slate-950/30">
                <th className="py-3 px-4 font-semibold">#</th>
                <th className="py-3 px-4 font-semibold">Action</th>
                <th className="py-3 px-4 font-semibold">Actor</th>
                <th className="py-3 px-4 font-semibold">Document</th>
                <th className="py-3 px-4 font-semibold">Target User</th>
                <th className="py-3 px-4 font-semibold">IP Address</th>
                <th className="py-3 px-4 font-semibold">Timestamp</th>
                <th className="py-3 px-4 font-semibold">Entry Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Loading audit ledger...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No matching audit records found.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {log.sequence}
                    </td>
                    <td className="py-3 px-4">
                      <AuditActionBadge action={log.action} />
                    </td>
                    <td className="py-3 px-4 text-slate-200">
                      {log.actor ? (
                        <div>
                          <div className="font-medium">{log.actor.name}</div>
                          <div className="text-slate-500">{log.actor.email}</div>
                        </div>
                      ) : (
                        <span className="text-slate-500">Anonymous</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-300 max-w-[180px] truncate">
                      {log.document?.originalFilename || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      {log.targetUser?.email || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {log.ipAddress || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td
                      className="py-3 px-4 font-mono text-slate-500"
                      title={log.entryHash}
                    >
                      {log.entryHash.slice(0, 14)}…
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
