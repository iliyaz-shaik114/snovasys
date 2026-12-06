import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

export interface StorageAdapter {
  save(storageKey: string, buffer: Buffer, mimeType: string): Promise<void>;
  readStream(storageKey: string): Promise<Readable>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}

const VALID_STORAGE_KEY = /^[a-f0-9]{64}$/;

function assertValidStorageKey(storageKey: string): void {
  if (!VALID_STORAGE_KEY.test(storageKey)) {
    throw new Error('Invalid storage key format');
  }
}

export class LocalPrivateStorage implements StorageAdapter {
  private readonly baseDir: string;

  constructor(baseDir: string = env.storageDir) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(storageKey: string): string {
    assertValidStorageKey(storageKey);
    const resolved = path.resolve(this.baseDir, storageKey);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new Error('Path traversal detected');
    }
    return resolved;
  }

  async save(storageKey: string, buffer: Buffer): Promise<void> {
    await fsPromises.mkdir(this.baseDir, { recursive: true });
    const targetPath = this.resolveSafePath(storageKey);
    await fsPromises.writeFile(targetPath, buffer, { mode: 0o600, flag: 'wx' });
  }

  async readStream(storageKey: string): Promise<Readable> {
    const targetPath = this.resolveSafePath(storageKey);
    await fsPromises.access(targetPath, fs.constants.R_OK);
    return fs.createReadStream(targetPath);
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fsPromises.unlink(targetPath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fsPromises.access(targetPath, fs.constants.R_OK);
      return true;
    } catch {
      return false;
    }
  }
}

export class S3PrivateStorage implements StorageAdapter {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    if (!env.STORAGE_BUCKET || !env.STORAGE_ACCESS_KEY || !env.STORAGE_SECRET_KEY) {
      throw new Error(
        'S3 storage selected but STORAGE_BUCKET, STORAGE_ACCESS_KEY, or STORAGE_SECRET_KEY is missing'
      );
    }
    this.bucket = env.STORAGE_BUCKET;
    this.client = new S3Client({
      region: env.STORAGE_REGION,
      ...(env.STORAGE_ENDPOINT
        ? { endpoint: env.STORAGE_ENDPOINT, forcePathStyle: true }
        : {}),
      credentials: {
        accessKeyId: env.STORAGE_ACCESS_KEY,
        secretAccessKey: env.STORAGE_SECRET_KEY,
      },
    });
  }

  async save(storageKey: string, buffer: Buffer, mimeType: string): Promise<void> {
    assertValidStorageKey(storageKey);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: `private/${storageKey}`,
        Body: buffer,
        ContentType: mimeType,
        ACL: 'private',
      })
    );
  }

  async readStream(storageKey: string): Promise<Readable> {
    assertValidStorageKey(storageKey);
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: `private/${storageKey}`,
      })
    );
    if (!response.Body) {
      throw new Error('Empty S3 object stream');
    }
    return response.Body as Readable;
  }

  async delete(storageKey: string): Promise<void> {
    assertValidStorageKey(storageKey);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: `private/${storageKey}`,
      })
    );
  }

  async exists(storageKey: string): Promise<boolean> {
    assertValidStorageKey(storageKey);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: `private/${storageKey}`,
        })
      );
      return true;
    } catch {
      return false;
    }
  }
}

export function createStorageAdapter(): StorageAdapter {
  if (env.STORAGE_PROVIDER === 's3') {
    return new S3PrivateStorage();
  }
  return new LocalPrivateStorage();
}

export const storageAdapter: StorageAdapter = createStorageAdapter();
