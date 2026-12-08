import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Search,
  Share2,
  ShieldOff,
  UserPlus,
} from 'lucide-react';
import { PermissionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api } from '../services/api';
import type { DocumentItem, PermissionLevel, ShareEntry } from '../types';
import { formatDateTime, getApiErrorMessage } from '../utils/format';

interface UserSearchResult {
  id: string;
  name: string;
  email: string;
}

export function ManageSharingPage() {
  const { id } = useParams<{ id: string }>();

  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [shares, setShares] = useState<ShareEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [permissionLevel, setPermissionLevel] = useState<PermissionLevel>('VIEW');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [docRes, sharesRes] = await Promise.all([
        api.get<{ document: DocumentItem }>(`/api/documents/${id}`),
        api.get<{ shares: ShareEntry[] }>(`/api/documents/${id}/shares`),
      ]);
      setDoc(docRes.data.document);
      setShares(sharesRes.data.shares);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load sharing permissions'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const trimmed = emailInput.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.get<{ users: UserSearchResult[] }>(
          `/api/users/search?email=${encodeURIComponent(trimmed)}`
        );
        setSearchResults(res.data.users);
      } catch {
        setSearchResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [emailInput]);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !emailInput.trim()) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await api.post<{ share: ShareEntry }>(
        `/api/documents/${id}/share`,
        {
          email: emailInput.trim(),
          permissionLevel,
        }
      );
      setSuccess(
        `Granted ${permissionLevel} access to ${res.data.share.user.email}`
      );
      setEmailInput('');
      setSearchResults([]);
      await loadData();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to grant access'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (userId: string, email: string) => {
    if (!id) return;
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/api/documents/${id}/share/${userId}`);
      setShares((prev) => prev.filter((s) => s.user.id !== userId));
      setSuccess(`Immediately revoked access for ${email}`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to revoke access'));
    }
  };

  return (
    <DashboardLayout
      title="Manage Document Sharing"
      subtitle={
        doc
          ? `Controlling collaborator access for "${doc.originalFilename}"`
          : 'Owner-only permission management'
      }
      actions={
        id ? (
          <Link
            to={`/documents/${id}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Document</span>
          </Link>
        ) : null
      }
    >
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-sm text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-sm text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {loading ? (
        <div className="p-10 rounded-2xl bg-slate-900/70 border border-slate-800 text-center text-slate-400">
          Loading collaborators...
        </div>
      ) : !doc ? null : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Grant Access Form */}
          <div className="lg:col-span-2 p-6 rounded-2xl bg-slate-900/75 border border-slate-800 h-fit">
            <div className="flex items-center gap-2.5 mb-5">
              <Share2 className="w-5 h-5 text-violet-400" />
              <h2 className="text-lg font-semibold text-white">
                Grant Collaborator Access
              </h2>
            </div>

            <form onSubmit={handleGrant} className="space-y-4">
              <div className="relative">
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Collaborator Email
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Search registered user email..."
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {searchResults.length > 0 && (
                  <div className="mt-1.5 rounded-xl bg-slate-950 border border-slate-700 divide-y divide-slate-800 overflow-hidden shadow-xl">
                    {searchResults.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setEmailInput(u.email);
                          setSearchResults([]);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-slate-800 transition flex items-center justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium text-white">
                            {u.name}
                          </p>
                          <p className="text-xs text-slate-400">{u.email}</p>
                        </div>
                        <span className="text-xs text-blue-400">Select</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Permission Level
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {(['VIEW', 'DOWNLOAD'] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setPermissionLevel(level)}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        permissionLevel === level
                          ? 'bg-blue-600/20 border-blue-500 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-sm font-semibold">{level}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {level === 'VIEW'
                          ? 'Preview only, download blocked'
                          : 'Preview & download original'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-40 text-white font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{submitting ? 'Granting...' : 'Grant Access'}</span>
              </button>
            </form>
          </div>

          {/* Active Collaborators */}
          <div className="lg:col-span-3 rounded-2xl bg-slate-900/75 border border-slate-800 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">
                Active Collaborators ({shares.length})
              </h2>
              <span className="text-xs text-slate-400">
                Revocation is immediate in PostgreSQL
              </span>
            </div>

            <div className="divide-y divide-slate-800/70">
              {shares.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  This document is strictly private. No active collaborators.
                </div>
              ) : (
                shares.map((s) => (
                  <div
                    key={s.id}
                    className="px-6 py-4 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <p className="text-sm font-semibold text-white truncate">
                          {s.user.name}
                        </p>
                        <PermissionBadge permission={s.permissionLevel} />
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 truncate">
                        {s.user.email} • Granted {formatDateTime(s.createdAt)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRevoke(s.user.id, s.user.email)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-300 transition shrink-0 cursor-pointer"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      <span>Revoke</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
