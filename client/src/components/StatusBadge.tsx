import type { EffectivePermission } from '../types';

export function PermissionBadge({ permission }: { permission?: EffectivePermission | string }) {
  const styles: Record<string, string> = {
    OWNER: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    ADMIN: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    DOWNLOAD: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    VIEW: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  };
  const label = permission || 'VIEW';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        styles[label] || 'bg-slate-800 text-slate-300 border-slate-700'
      }`}
    >
      {label}
    </span>
  );
}

export function AuditActionBadge({ action }: { action: string }) {
  let cls = 'bg-slate-800 text-slate-300 border-slate-700';
  if (action.includes('DENIED') || action.includes('FAILED')) {
    cls = 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  } else if (action.includes('REVOKE') || action.includes('DELETE')) {
    cls = 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  } else if (action.includes('SHARE') || action.includes('ADMIN')) {
    cls = 'bg-violet-500/15 text-violet-300 border-violet-500/30';
  } else if (action.includes('UPLOAD') || action.includes('REGISTER')) {
    cls = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  } else if (action.includes('VIEW') || action.includes('DOWNLOAD') || action.includes('LOGIN')) {
    cls = 'bg-blue-500/15 text-blue-300 border-blue-500/30';
  }

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-mono font-medium border ${cls}`}
    >
      {action}
    </span>
  );
}
