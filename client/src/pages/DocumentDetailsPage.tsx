import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  FileText,
  History,
  Lock,
  Share2,
  Trash2,
} from 'lucide-react';
import { PermissionBadge } from '../components/StatusBadge';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api, getDocumentStreamUrl } from '../services/api';
import type { DocumentItem } from '../types';
import { formatBytes, formatDateTime, getApiErrorMessage } from '../utils/format';

export function DocumentDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    let objectUrl: string | null = null;

    async function load() {
      setLoading(true);
      setError(null);
      setPreviewError(null);
      setPreviewUrl(null);
      setTextPreview(null);

      try {
        const res = await api.get<{ document: DocumentItem }>(`/api/documents/${id}`);
        if (!active) return;
        const loadedDoc = res.data.document;
        setDoc(loadedDoc);

        setPreviewLoading(true);
        const viewRes = await fetch(getDocumentStreamUrl(loadedDoc.id, 'view'), {
          credentials: 'include',
        });

        if (!viewRes.ok) {
          const payload = await viewRes.json().catch(() => ({}));
          if (active) {
            setPreviewError(payload.error || `Access denied (HTTP ${viewRes.status})`);
          }
          return;
        }

        if (loadedDoc.mimeType.startsWith('text/')) {
          const text = await viewRes.text();
          if (active) setTextPreview(text);
        } else {
          const blob = await viewRes.blob();
          objectUrl = URL.createObjectURL(blob);
          if (active) setPreviewUrl(objectUrl);
        }
      } catch (err) {
        if (active) {
          setError(getApiErrorMessage(err, 'Unable to load document'));
        }
      } finally {
        if (active) {
          setLoading(false);
          setPreviewLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [id]);

  const handleDownload = async () => {
    if (!doc) return;
    setDownloading(true);
    setPreviewError(null);
    try {
      const res = await fetch(getDocumentStreamUrl(doc.id, 'download'), {
        credentials: 'include',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        setPreviewError(payload.error || `Download denied (HTTP ${res.status})`);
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
      setPreviewError(getApiErrorMessage(err, 'Download failed'));
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async () => {
    if (!doc) return;
    if (!window.confirm(`Delete "${doc.originalFilename}" permanently?`)) {
      return;
    }
    try {
      await api.delete(`/api/documents/${doc.id}`);
      navigate('/documents');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Delete failed'));
    }
  };

  const canDownload =
    doc?.effectivePermission === 'OWNER' ||
    doc?.effectivePermission === 'DOWNLOAD';

  const canManage =
    doc?.effectivePermission === 'OWNER' ||
    doc?.effectivePermission === 'ADMIN';

  return (
    <DashboardLayout
      title={doc?.originalFilename || 'Document Details'}
      subtitle="Authenticated server-streamed document viewer"
      actions={
        <Link
          to="/documents"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </Link>
      }
    >
      {loading ? (
        <div className="p-10 rounded-2xl bg-slate-900/70 border border-slate-800 text-center text-slate-400">
          Authorizing document access...
        </div>
      ) : error || !doc ? (
        <div className="p-8 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-center">
          <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto mb-3" />
          <h2 className="text-lg font-semibold text-white">Access Denied</h2>
          <p className="text-sm text-rose-300 mt-1">
            {error || 'You do not have permission to view this document.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Metadata Card */}
          <div className="p-6 rounded-2xl bg-slate-900/75 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-3 flex-wrap">
                <FileText className="w-5 h-5 text-blue-400" />
                <h2 className="text-lg font-semibold text-white">
                  {doc.originalFilename}
                </h2>
                <PermissionBadge permission={doc.effectivePermission} />
              </div>
              <div className="text-xs text-slate-400 flex flex-wrap gap-x-5 gap-y-1">
                <span>Owner: {doc.owner.name} ({doc.owner.email})</span>
                <span>Type: {doc.mimeType}</span>
                <span>Size: {formatBytes(doc.fileSize)}</span>
                <span>Uploaded: {formatDateTime(doc.createdAt)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canDownload ? (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownload}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-semibold text-white transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{downloading ? 'Downloading...' : 'Download Original'}</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  <span>VIEW-only (Downloads disabled)</span>
                </div>
              )}

              {canManage && (
                <>
                  <Link
                    to={`/documents/${doc.id}/share`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/35 text-sm font-semibold text-violet-200 transition"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Manage Sharing</span>
                  </Link>
                  <Link
                    to={`/audit?documentId=${doc.id}`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200 transition"
                  >
                    <History className="w-4 h-4" />
                    <span>Audit Trail</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-sm font-medium text-rose-300 transition cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Preview Container */}
          <div className="rounded-2xl bg-slate-900/75 border border-slate-800 overflow-hidden">
            <div className="px-6 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-semibold text-white">
                Secure Inline Preview
              </span>
              <span className="text-xs text-slate-400">
                Streamed via authenticated proxy (no public URL)
              </span>
            </div>

            <div className="p-6">
              {previewLoading ? (
                <div className="py-16 text-center text-sm text-slate-400">
                  Streaming verified document bytes...
                </div>
              ) : previewError ? (
                <div className="py-12 text-center text-sm text-rose-300">
                  {previewError}
                </div>
              ) : textPreview !== null ? (
                <pre className="p-5 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-slate-200 overflow-x-auto max-h-[600px] whitespace-pre-wrap font-mono">
                  {textPreview}
                </pre>
              ) : previewUrl && doc.mimeType === 'application/pdf' ? (
                <iframe
                  title={doc.originalFilename}
                  src={previewUrl}
                  className="w-full h-[650px] rounded-xl border border-slate-800 bg-white"
                />
              ) : previewUrl && doc.mimeType.startsWith('image/') ? (
                <div className="flex justify-center bg-slate-950 p-4 rounded-xl border border-slate-800">
                  <img
                    src={previewUrl}
                    alt={doc.originalFilename}
                    className="max-h-[600px] rounded-lg object-contain"
                  />
                </div>
              ) : (
                <div className="py-12 text-center text-sm text-slate-400">
                  Inline browser rendering is unavailable for{' '}
                  <span className="font-mono text-slate-200">{doc.mimeType}</span>.
                  {canDownload
                    ? ' Use the Download Original button above.'
                    : ' Contact the document owner for DOWNLOAD permission.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
