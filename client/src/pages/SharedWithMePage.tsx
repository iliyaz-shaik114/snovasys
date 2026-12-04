import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, FileText, Users } from 'lucide-react';
import { PermissionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api, getDocumentStreamUrl } from '../services/api';
import type { DocumentItem } from '../types';
import { formatBytes, formatDateTime, getApiErrorMessage } from '../utils/format';

export function SharedWithMePage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleDownload = async (doc: DocumentItem) => {
    setDownloadingId(doc.id);
    setError(null);
    try {
      const res = await fetch(getDocumentStreamUrl(doc.id, 'download'), {
        credentials: 'include',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        setError(payload.error || `Download denied (HTTP ${res.status})`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.originalFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Download failed'));
    } finally {
      setDownloadingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    api
      .get<{ documents: DocumentItem[] }>('/api/documents/shared-with-me')
      .then((res) => {
        if (active) setDocuments(res.data.documents);
      })
      .catch((err) => {
        if (active) setError(getApiErrorMessage(err, 'Failed to load shared documents'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <DashboardLayout
      title="Shared With Me"
      subtitle="Documents collaborators have explicitly granted you VIEW or DOWNLOAD access to"
    >
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="rounded-2xl bg-slate-900/75 border border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400 bg-slate-950/40">
                <th className="py-3.5 px-5 font-semibold">Document</th>
                <th className="py-3.5 px-5 font-semibold">Owner</th>
                <th className="py-3.5 px-5 font-semibold">Permission</th>
                <th className="py-3.5 px-5 font-semibold">Size</th>
                <th className="py-3.5 px-5 font-semibold">Shared On</th>
                <th className="py-3.5 px-5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading shared documents...
                  </td>
                </tr>
              ) : documents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    <Users className="w-8 h-8 mx-auto mb-2 text-slate-600" />
                    <p>No active documents have been shared with you.</p>
                  </td>
                </tr>
              ) : (
                documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3.5 px-5 font-medium text-white">
                      <div className="flex items-center gap-2.5">
                        <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                        <span className="truncate max-w-xs">
                          {doc.originalFilename}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-5 text-slate-300">
                      <div>{doc.owner.name}</div>
                      <div className="text-xs text-slate-500">{doc.owner.email}</div>
                    </td>
                    <td className="py-3.5 px-5">
                      <PermissionBadge permission={doc.effectivePermission} />
                    </td>
                    <td className="py-3.5 px-5 text-slate-300">
                      {formatBytes(doc.fileSize)}
                    </td>
                    <td className="py-3.5 px-5 text-slate-400 text-xs">
                      {formatDateTime(doc.sharedAt || doc.createdAt)}
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          to={`/documents/${doc.id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview</span>
                        </Link>
                        {doc.effectivePermission === 'DOWNLOAD' && (
                          <button
                            type="button"
                            disabled={downloadingId === doc.id}
                            onClick={() => handleDownload(doc)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-xs font-medium text-blue-300 disabled:opacity-50 transition cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {downloadingId === doc.id ? 'Downloading...' : 'Download'}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}
