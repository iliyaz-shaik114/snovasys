import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  FileLock2,
  History,
  KeyRound,
  Lock,
  ShieldCheck,
  ZapOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-500/25">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <span className="text-lg font-bold tracking-tight text-white">
              TrustVault
            </span>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <Link
                to="/dashboard"
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition"
              >
                Open Vault Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-900 transition"
                >
                  Log In
                </Link>
                <Link
                  to="/signup"
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="relative overflow-hidden py-20 sm:py-28 px-6">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/25 via-slate-950 to-slate-950 pointer-events-none" />
          <div className="max-w-5xl mx-auto text-center relative z-10">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-semibold uppercase tracking-wider mb-6">
              <Lock className="w-3.5 h-3.5" />
              Zero-Trust Document Sharing & Tamper-Evident Audit
            </div>

            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-white leading-tight">
              Confidential documents,{' '}
              <span className="bg-gradient-to-r from-blue-400 to-violet-400 bg-clip-text text-transparent">
                enforced at every byte.
              </span>
            </h1>

            <p className="mt-6 text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
              TrustVault stores sensitive files privately behind server-side
              PostgreSQL authorization, streams previews without public URLs,
              revokes collaborator access in real time, and seals every action
              in a hash-chained audit ledger.
            </p>

            <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                to={user ? '/dashboard' : '/signup'}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-semibold shadow-lg shadow-blue-600/25 transition"
              >
                <span>{user ? 'Go to Dashboard' : 'Create Secure Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold transition"
              >
                Sign In to Vault
              </Link>
            </div>
          </div>
        </section>

        {/* Architecture Pillars */}
        <section className="max-w-7xl mx-auto px-6 pb-24">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: FileLock2,
                title: 'Private by Default',
                desc: 'Files are validated by magic bytes, assigned unpredictable storage keys, and never exposed via static or public URLs.',
              },
              {
                icon: KeyRound,
                title: 'Server-Side AuthZ Gate',
                desc: 'Every view, download, share, and delete request passes through authorizeDocumentAccess() against live PostgreSQL state.',
              },
              {
                icon: ZapOff,
                title: 'Immediate Revocation',
                desc: 'Revoking a collaborator updates PostgreSQL immediately—all subsequent view, download, and URL requests fail with HTTP 403.',
              },
              {
                icon: Eye,
                title: 'Granular VIEW vs DOWNLOAD',
                desc: 'Grant preview-only VIEW access that streams inline while blocking raw download endpoints, or full DOWNLOAD access.',
              },
              {
                icon: History,
                title: 'Hash-Chained Audit Ledger',
                desc: 'Every security event is recorded transactionally with SHA-256 hash chaining and protected by PostgreSQL append-only triggers.',
              },
              {
                icon: CheckCircle2,
                title: 'Hardened Session Security',
                desc: 'Argon2id password hashing, HttpOnly SameSite cookies, CSRF synchronization tokens, and login rate-limiting.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-blue-500/40 transition"
                >
                  <div className="w-11 h-11 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5 text-blue-400" />
                  </div>
                  <h3 className="text-lg font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800/80 py-6 px-6 text-center text-xs text-slate-500">
        TrustVault Enterprise Document Security Platform — Server-Side
        Authorization & Tamper-Evident Audit
      </footer>
    </div>
  );
}
