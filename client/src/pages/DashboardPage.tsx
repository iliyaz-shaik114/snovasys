import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  History,
  Share2,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { AuditActionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api } from '../services/api';
import type { DashboardData } from '../types';
import { formatBytes, formatDateTime, getApiErrorMessage } from '../utils/format';

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<DashboardData>('/api/documents/dashboard')
      .then((res) => {
        if (active) setData(res.data);
      })
      .catch((err) => {
        if (active) setError(getApiErrorMessage(err, 'Failed to load dashboard'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const statCards = [
    {
      label: 'Owned Documents',
      value: data?.stats.totalOwned ?? 0,
      icon: FileText,
      color: 'text-blue-400 bg-blue-500/10 border-blue-500/25',
    },
    {
      label: 'Shared With Others',
      value: data?.stats.sharedWithOthers ?? 0,
      icon: Share2,
      color: 'text-violet-400 bg-violet-500/10 border-violet-500/25',
    },
    {
      label: 'Shared With Me',
      value: data?.stats.sharedWithMe ?? 0,
      icon: ShieldCheck,
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25',
    },
    {
      label: 'Active Collaborators',
      value: data?.stats.activeCollaborators ?? 0,
      icon: Users,
      color: 'text-amber-400 bg-amber-500/10 border-amber-500/25',
    },
  ];

  return (
    <DashboardLayout
      title="Security Overview"
      subtitle="Live posture, document inventory, and verified audit activity"
      actions={
        <Link
          to="/upload"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Document</span>
        </Link>
      }
    >
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="p-5 rounded-2xl bg-slate-900/75 border border-slate-800/90 flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  {card.label}
                </p>
                <p className="text-3xl font-bold text-white mt-1.5">
                  {loading ? '—' : card.value}
                </p>
              </div>
              <div
                className={`w-11 h-11 rounded-xl border flex items-center justify-center ${card.color}`}
              >
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-8">
        {[
          { to: '/upload', label: 'Upload Document', icon: Upload },
          { to: '/documents', label: 'My Documents', icon: FileText },
          { to: '/shared', label: 'Shared With Me', icon: Users },
          { to: '/documents', label: 'Manage Sharing', icon: Share2 },
          { to: '/audit', label: 'View Audit Trail', icon: History },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              to={action.to}
              className="flex items-center gap-2.5 p-3.5 rounded-xl bg-slate-900/60 hover:bg-slate-800/80 border border-slate-800 hover:border-blue-500/40 text-sm font-medium text-slate-200 transition"
            >
              <Icon className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="truncate">{action.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Recent Documents & Recent Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-slate-900/75 border border-slate-800/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
            <h2 className="font-semibold text-white">Recent Documents</h2>
            <Link
              to="/documents"
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              View all
            </Link>
          </div>
          <div className="divide-y divide-slate-800/70">
            {loading ? (
              <div className="p-6 text-sm text-slate-500">Loading...</div>
            ) : !data?.recentDocuments.length ? (
              <div className="p-6 text-sm text-slate-500">
                No documents yet. Upload a private document to get started.
              </div>
            ) : (
              data.recentDocuments.map((doc) => (
                <Link
                  key={doc.id}
                  to={`/documents/${doc.id}`}
                  className="flex items-center justify-between px-6 py-3.5 hover:bg-slate-800/40 transition"
                >
                  <div className="min-w-0 pr-4">
                    <p className="text-sm font-medium text-white truncate">
                      {doc.originalFilename}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {formatBytes(doc.fileSize)} • Owner: {doc.owner.name}
                    </p>
                  </div>
                  <span className="text-xs text-slate-500 shrink-0">
                    {new Date(doc.updatedAt).toLocaleDateString()}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/75 border border-slate-800/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
            <h2 className="font-semibold text-white">Recent Audit Events</h2>
            <Link
              to="/audit"
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              Full ledger
            </Link>
          </div>
          <div className="divide-y divide-slate-800/70">
            {loading ? (
              <div className="p-6 text-sm text-slate-500">Loading...</div>
            ) : !data?.recentAuditEvents.length ? (
              <div className="p-6 text-sm text-slate-500">
                No audit events recorded yet.
              </div>
            ) : (
              data.recentAuditEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <AuditActionBadge action={ev.action} />
                      {ev.document && (
                        <span className="text-xs text-slate-300 truncate">
                          {ev.document.originalFilename}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {ev.actor?.email || 'Anonymous'} •{' '}
                      {formatDateTime(ev.timestamp)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
