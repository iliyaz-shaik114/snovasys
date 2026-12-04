import path from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { env } from '../config/env.js';

export interface ValidatedFile {
  safeOriginalFilename: string;
  detectedMimeType: string;
  fileSize: number;
}

interface AllowedSpec {
  mimeTypes: readonly string[];
  isText?: boolean;
}

const ALLOWED_EXTENSIONS: Record<string, AllowedSpec> = {
  '.pdf': { mimeTypes: ['application/pdf'] },
  '.doc': {
    mimeTypes: ['application/msword', 'application/x-cfb'],
  },
  '.docx': {
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
    ],
  },
  '.xls': {
    mimeTypes: ['application/vnd.ms-excel', 'application/x-cfb'],
  },
  '.xlsx': {
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
    ],
  },
  '.txt': { mimeTypes: ['text/plain'], isText: true },
  '.csv': { mimeTypes: ['text/csv', 'text/plain'], isText: true },
  '.png': { mimeTypes: ['image/png'] },
  '.jpg': { mimeTypes: ['image/jpeg'] },
  '.jpeg': { mimeTypes: ['image/jpeg'] },
};

const CANONICAL_MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const DANGEROUS_SIGNATURES: Array<{ bytes: number[]; label: string }> = [
  { bytes: [0x4d, 0x5a], label: 'PE/EXE executable' },
  { bytes: [0x7f, 0x45, 0x4c, 0x46], label: 'ELF executable' },
  { bytes: [0x23, 0x21], label: 'Script shebang' },
];

export function sanitizeOriginalFilename(rawName: string): string {
  // Strip any directory components (both POSIX and Windows separators) and control chars
  const base = path.basename(rawName.replace(/\\/g, '/')).replace(/[\x00-\x1f\x7f]/g, '');
  const collapsed = base.replace(/\s+/g, ' ').trim();
  if (!collapsed || collapsed === '.' || collapsed === '..') {
    return 'document';
  }
  return collapsed.slice(0, 200);
}

function hasDangerousMagic(buffer: Buffer): boolean {
  for (const sig of DANGEROUS_SIGNATURES) {
    if (
      buffer.length >= sig.bytes.length &&
      sig.bytes.every((b, idx) => buffer[idx] === b)
    ) {
      return true;
    }
  }
  return false;
}

function isSafeTextBuffer(buffer: Buffer): boolean {
  // Reject NUL bytes (binary masquerading as .txt/.csv)
  if (buffer.includes(0x00)) {
    return false;
  }
  // Reject if magic bytes identify a binary container/executable
  if (hasDangerousMagic(buffer)) {
    return false;
  }
  return true;
}

export async function validateUploadedFile(file: {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}): Promise<ValidatedFile> {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new FileValidationError('Uploaded file is empty');
  }

  if (file.buffer.length > env.MAX_FILE_SIZE) {
    throw new FileValidationError(
      `File exceeds maximum allowed size of ${env.MAX_FILE_SIZE} bytes`
    );
  }

  const safeOriginalFilename = sanitizeOriginalFilename(file.originalname);
  const ext = path.extname(safeOriginalFilename).toLowerCase();
  const spec = ALLOWED_EXTENSIONS[ext];

  if (!spec) {
    throw new FileValidationError(
      'Unsupported file type. Allowed formats: PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, PNG, JPG'
    );
  }

  if (hasDangerousMagic(file.buffer)) {
    throw new FileValidationError('Executable or script payloads are forbidden');
  }

  const detected = await fileTypeFromBuffer(file.buffer);

  if (spec.isText) {
    if (detected) {
      throw new FileValidationError(
        `File content (${detected.mime}) does not match text extension ${ext}`
      );
    }
    if (!isSafeTextBuffer(file.buffer)) {
      throw new FileValidationError('Binary content is not allowed in text files');
    }
    return {
      safeOriginalFilename,
      detectedMimeType: CANONICAL_MIME_BY_EXT[ext],
      fileSize: file.buffer.length,
    };
  }

  if (!detected) {
    throw new FileValidationError(
      `Unable to verify file signature for ${ext} document`
    );
  }

  if (!spec.mimeTypes.includes(detected.mime)) {
    throw new FileValidationError(
      `MIME-type mismatch: file signature is ${detected.mime}, which does not match ${ext}`
    );
  }

  return {
    safeOriginalFilename,
    detectedMimeType: CANONICAL_MIME_BY_EXT[ext],
    fileSize: file.buffer.length,
  };
}

export class FileValidationError extends Error {
  public readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'FileValidationError';
  }
}
