import React, { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, User } from 'lucide-react';
import { PermissionBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { formatDateTime, getApiErrorMessage } from '../utils/format';

export function ProfilePage() {
  const { user, updateName } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setError(null);
    try {
      await updateName(name);
      setStatus('Profile updated successfully.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to update profile'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout
      title="User Profile"
      subtitle="Account identity, role posture, and active session security"
    >
      <div className="max-w-2xl space-y-6">
        <div className="p-6 rounded-2xl bg-slate-900/75 border border-slate-800 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
                <User className="w-6 h-6 text-blue-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">
                  {user?.name}
                </h2>
                <p className="text-sm text-slate-400">{user?.email}</p>
              </div>
            </div>
            <PermissionBadge permission={user?.role} />
          </div>

          {status && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{status}</span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-400 pt-2">
              <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                <span className="block text-slate-500 mb-1">Account ID</span>
                <span className="font-mono text-slate-200">{user?.id}</span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                <span className="block text-slate-500 mb-1">Member Since</span>
                <span className="text-slate-200">
                  {user?.createdAt ? formatDateTime(user.createdAt) : '—'}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-semibold text-white transition cursor-pointer"
            >
              {saving ? 'Saving...' : 'Update Name'}
            </button>
          </form>
        </div>

        <div className="p-6 rounded-2xl bg-slate-900/75 border border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-white font-semibold">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <span>Active Session Security Controls</span>
          </div>
          <ul className="text-xs text-slate-400 space-y-2">
            <li className="flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5 text-blue-400" />
              Authentication stored solely in an HttpOnly cookie (never
              localStorage).
            </li>
            <li className="flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5 text-blue-400" />
              State-changing requests verified against a server-bound CSRF token.
            </li>
          </ul>
        </div>
      </div>
    </DashboardLayout>
  );
}
