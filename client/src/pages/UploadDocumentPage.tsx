import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FileUp, Lock, ShieldCheck } from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { api } from '../services/api';
import type { DocumentItem } from '../types';
import { formatBytes, getApiErrorMessage } from '../utils/format';

export function UploadDocumentPage() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please select a file to upload.');
      return;
    }

    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await api.post<{ document: DocumentItem }>(
        '/api/documents',
        formData
      );
      navigate(`/documents/${res.data.document.id}`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Document upload failed'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <DashboardLayout
      title="Upload Confidential Document"
      subtitle="All uploads are private by default and stored outside public directories"
    >
      <div className="max-w-2xl mx-auto">
        <div className="p-8 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-xl">
          {error && (
            <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-sm text-rose-300">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <label className="block border-2 border-dashed border-slate-700 hover:border-blue-500/60 rounded-2xl p-10 text-center cursor-pointer bg-slate-950/50 transition">
              <input
                type="file"
                className="hidden"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const selected = e.target.files?.[0] || null;
                  setFile(selected);
                  setError(null);
                }}
              />
              <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-center mb-4">
                <FileUp className="w-7 h-7 text-blue-400" />
              </div>
              {file ? (
                <div>
                  <p className="text-base font-semibold text-white">
                    {file.name}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    {formatBytes(file.size)} • Ready for server-side magic-byte
                    verification
                  </p>
                </div>
              ) : (
                <div>
                  <p className="text-base font-semibold text-white">
                    Click to select a confidential file
                  </p>
                  <p className="text-xs text-slate-400 mt-1.5">
                    Allowed formats: PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, PNG,
                    JPG (max 10 MB)
                  </p>
                </div>
              )}
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-400">
              <div className="flex items-start gap-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <Lock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Private by default: zero collaborators can access until you
                  explicitly share.
                </span>
              </div>
              <div className="flex items-start gap-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  Server inspects file signatures and generates unpredictable
                  storage keys.
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={!file || uploading}
              className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-40 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 transition cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {uploading ? 'Verifying & Storing...' : 'Encrypt & Store Privately'}
              </span>
            </button>
          </form>
        </div>
      </div>
    </DashboardLayout>
  );
}
