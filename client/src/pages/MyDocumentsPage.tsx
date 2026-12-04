import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Eye,
  FileText,
  History,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { PermissionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api } from '../services/api';
import type { DocumentItem } from '../types';
import { formatBytes, formatDateTime, getApiErrorMessage } from '../utils/format';

export function MyDocumentsPage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ documents: DocumentItem[] }>('/api/documents/owned');
      setDocuments(res.data.documents);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load documents'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleDelete = async (doc: DocumentItem) => {
    if (
      !window.confirm(
        `Permanently delete "${doc.originalFilename}" and revoke all collaborator access?`
      )
    ) {
      return;
    }
    setDeletingId(doc.id);
    try {
      await api.delete(`/api/documents/${doc.id}`);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete document'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <DashboardLayout
      title="My Documents"
      subtitle="Private documents you own — restricted by default until explicitly shared"
      actions={
        <Link
          to="/upload"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-sm font-semibold text-white transition"
        >
          <Upload className="w-4 h-4" />
          <span>Upload</span>
        </Link>
      }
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
                <th className="py-3.5 px-5 font-semibold">Type</th>
                <th className="py-3.5 px-5 font-semibold">Size</th>
                <th className="py-3.5 px-5 font-semibold">Collaborators</th>
                <th className="py-3.5 px-5 font-semibold">Uploaded</th>
                <th className="py-3.5 px-5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading owned documents...
                  </td>
                </tr>
              ) : documents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    <FileText className="w-8 h-8 mx-auto mb-2 text-slate-600" />
                    <p>You have not uploaded any documents yet.</p>
                    <Link
                      to="/upload"
                      className="inline-block mt-3 text-blue-400 hover:text-blue-300 font-medium"
                    >
                      Upload your first confidential document
                    </Link>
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
                    <td className="py-3.5 px-5 text-slate-400 font-mono text-xs">
                      {doc.mimeType}
                    </td>
                    <td className="py-3.5 px-5 text-slate-300">
                      {formatBytes(doc.fileSize)}
                    </td>
                    <td className="py-3.5 px-5">
                      {doc.activeCollaborators && doc.activeCollaborators > 0 ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-500/15 text-blue-300 border border-blue-500/30">
                          {doc.activeCollaborators} shared
                        </span>
                      ) : (
                        <PermissionBadge permission="OWNER" />
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-slate-400 text-xs">
                      {formatDateTime(doc.createdAt)}
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          to={`/documents/${doc.id}`}
                          title="View Details"
                          className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                        <Link
                          to={`/documents/${doc.id}/share`}
                          title="Manage Sharing"
                          className="p-2 rounded-lg text-slate-300 hover:text-violet-300 hover:bg-violet-500/10 transition"
                        >
                          <Share2 className="w-4 h-4" />
                        </Link>
                        <Link
                          to={`/audit?documentId=${doc.id}`}
                          title="Document Audit Trail"
                          className="p-2 rounded-lg text-slate-300 hover:text-blue-300 hover:bg-blue-500/10 transition"
                        >
                          <History className="w-4 h-4" />
                        </Link>
                        <button
                          type="button"
                          disabled={deletingId === doc.id}
                          onClick={() => handleDelete(doc)}
                          title="Delete Document"
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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
