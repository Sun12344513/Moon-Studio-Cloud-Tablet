import { useRef, useState } from 'react';
import {
  Download,
  FileCheck2,
  FolderOpen,
  PackageCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes, MAX_UPLOAD_SIZE_BYTES } from '../lib/guestPolicy.ts';
import type { UploadedFileRecord } from '../lib/types.ts';

interface ActiveUpload {
  id: string;
  name: string;
  progress: number;
  xhr: XMLHttpRequest;
}

interface FileManagerViewProps {
  files: UploadedFileRecord[];
  token: string | null;
  onRefresh: () => Promise<void>;
  onFileUploaded: (record: UploadedFileRecord) => void;
  onDeleteFile: (fileId: string) => Promise<void>;
  onInstallApk: (fileId: string) => Promise<{ ok: boolean; message?: string }>;
  onToast: (title: string, variant?: 'info' | 'success' | 'warning' | 'error', message?: string) => void;
}

export function FileManagerView({
  files,
  token,
  onRefresh,
  onFileUploaded,
  onDeleteFile,
  onInstallApk,
  onToast,
}: FileManagerViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [activeUploads, setActiveUploads] = useState<ActiveUpload[]>([]);
  const [installingId, setInstallingId] = useState<string | null>(null);

  const uploadSingleFile = (file: File) => {
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      onToast(
        'File exceeds size limit',
        'error',
        `${file.name} is ${formatBytes(file.size)}. Maximum allowed size is 50 MB.`
      );
      return;
    }

    const uploadId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);

    xhr.open('POST', '/api/files/upload', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'MoonStudio');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable) return;
      const pct = Math.round((evt.loaded / evt.total) * 100);
      setActiveUploads((prev) =>
        prev.map((u) => (u.id === uploadId ? { ...u, progress: pct } : u))
      );
    };

    xhr.onload = async () => {
      setActiveUploads((prev) => prev.filter((u) => u.id !== uploadId));
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed.file) {
            onFileUploaded(parsed.file);
          }
        } catch {
          // Fallback to full refresh
        }
        onToast('File uploaded', 'success', `${file.name} verified and stored in your isolated workspace.`);
        await onRefresh();
      } else {
        let message = 'Upload validation failed.';
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed.message) message = parsed.message;
        } catch {
          // Use default message
        }
        onToast('Upload rejected', 'error', message);
      }
    };

    xhr.onerror = () => {
      setActiveUploads((prev) => prev.filter((u) => u.id !== uploadId));
      onToast('Upload failed', 'error', `Network error while transferring ${file.name}.`);
    };

    xhr.onabort = () => {
      setActiveUploads((prev) => prev.filter((u) => u.id !== uploadId));
      onToast('Upload cancelled', 'info', `Cancelled transfer of ${file.name}.`);
    };

    setActiveUploads((prev) => [...prev, { id: uploadId, name: file.name, progress: 0, xhr }]);
    xhr.send(formData);
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    Array.from(fileList).forEach(uploadSingleFile);
  };

  const handleDownload = async (file: UploadedFileRecord) => {
    try {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/files/${encodeURIComponent(file.fileId)}/download`, {
        headers,
        credentials: 'include',
      });
      if (!res.ok) {
        onToast('Download failed', 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      onToast('Download error', 'error');
    }
  };

  const handleApkInstall = async (fileId: string) => {
    setInstallingId(fileId);
    try {
      await onInstallApk(fileId);
    } finally {
      setInstallingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">File Manager &amp; APK Transfer</h1>
          <p className="text-sm text-[#8B97AB] mt-1">
            Isolated per-guest file vault with server-side magic-byte inspection and Android APK deployment.
          </p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Select Files</span>
        </button>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
          dragActive
            ? 'border-[#2F8BFF] bg-[#2F8BFF]/10'
            : 'border-[#24314B] bg-[#0D1424] hover:border-[#34486E]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
          aria-label="Upload files to Moon Studio workspace"
        />
        <div className="w-12 h-12 rounded-2xl bg-[#121C30] border border-[#24314B] flex items-center justify-center mx-auto mb-3">
          <FolderOpen className="w-5 h-5 text-[#2F8BFF]" />
        </div>
        <p className="text-sm font-medium text-[#F5F7FB]">
          Drag and drop files here, or{' '}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="text-[#63A5FF] hover:underline"
          >
            browse your computer
          </button>
        </p>
        <p className="text-xs text-[#8B97AB] mt-1.5">
          Supported formats: APK, ZIP, PDF, TXT, PNG, JPG, MP4, JSON, LOG · Max 50 MB per file · Magic-byte verified
        </p>
      </div>

      {/* Active Upload Progress Bars */}
      {activeUploads.length > 0 && (
        <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 space-y-3">
          <h2 className="text-xs font-semibold text-[#F5F7FB]">Active Transfers</h2>
          {activeUploads.map((up) => (
            <div key={up.id} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#F5F7FB] truncate">{up.name}</span>
                <div className="flex items-center gap-3">
                  <span className="font-mono tabular-nums text-[#63A5FF]">{up.progress}%</span>
                  <button
                    type="button"
                    onClick={() => up.xhr.abort()}
                    aria-label={`Cancel upload ${up.name}`}
                    className="text-[#FF7B8C] hover:text-[#F5F7FB] inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </div>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#070B14] overflow-hidden">
                <div
                  className="h-full bg-[#2F8BFF] transition-all duration-150"
                  style={{ width: `${up.progress}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Upload History & File Table */}
      <div className="rounded-2xl border border-[#24314B] bg-[#121C30] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#24314B] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F5F7FB]">Workspace Files</h2>
          <span className="text-xs font-mono tabular-nums text-[#8B97AB]">{files.length} files</span>
        </div>

        {files.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileCheck2 className="w-7 h-7 text-[#8B97AB] mx-auto opacity-70" />
            <p className="text-sm font-medium text-[#F5F7FB]">No files uploaded yet</p>
            <p className="text-xs text-[#8B97AB]">
              Files uploaded here are confined strictly to your guest account and purged upon 30-day expiration.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#24314B] text-[11px] text-[#8B97AB] uppercase tracking-wider bg-[#0D1424]">
                  <th className="py-3 px-5 font-medium">File Name</th>
                  <th className="py-3 px-4 font-medium">Detected Type</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-4 font-medium">Uploaded</th>
                  <th className="py-3 px-4 font-medium">Android Status</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#24314B] text-xs">
                {files.map((file) => {
                  const isApk = file.originalName.toLowerCase().endsWith('.apk');
                  return (
                    <tr key={file.fileId} className="hover:bg-[#0D1424]/60 transition-colors">
                      <td className="py-3 px-5 font-medium text-[#F5F7FB] max-w-[220px] truncate">
                        {file.originalName}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#8B97AB]">{file.detectedType}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#F5F7FB] text-right">
                        {formatBytes(file.sizeBytes)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#8B97AB]">
                        {new Date(file.uploadedAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-[#8B97AB]">
                        {isApk ? (
                          <span
                            title={file.lastInstallMessage}
                            className={
                              file.lastInstallStatus === 'installed'
                                ? 'text-[#42D6A0]'
                                : file.lastInstallStatus === 'failed'
                                ? 'text-[#FF7B8C]'
                                : 'text-[#63A5FF]'
                            }
                          >
                            {file.lastInstallStatus === 'installed'
                              ? 'Installed on Android'
                              : file.lastInstallStatus === 'failed'
                              ? 'Install deferred / failed'
                              : file.apkVerified
                              ? 'APK Manifest Verified'
                              : 'Manifest missing'}
                          </span>
                        ) : (
                          <span>Stored</span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {isApk && (
                            <button
                              type="button"
                              onClick={() => handleApkInstall(file.fileId)}
                              disabled={installingId === file.fileId}
                              className="px-2.5 py-1 rounded-lg bg-[#2F8BFF]/15 hover:bg-[#2F8BFF]/25 border border-[#2F8BFF]/40 text-[#63A5FF] font-medium inline-flex items-center gap-1 transition-colors"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              <span>{installingId === file.fileId ? 'Installing...' : 'Install APK'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDownload(file)}
                            aria-label={`Download ${file.originalName}`}
                            className="p-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-[#F5F7FB] transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFile(file.fileId)}
                            aria-label={`Delete ${file.originalName}`}
                            className="p-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#FF7B8C]/15 text-[#FF7B8C] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
