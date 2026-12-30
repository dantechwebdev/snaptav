import type { Readable } from 'node:stream';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { HttpsProxyAgent } from 'https-proxy-agent';
import type { Config } from './config.js';

export interface Storage {
  configured: boolean;
  presignPut(key: string, contentType: string, size: number, expiresIn: number): Promise<string>;
  presignGet(key: string, opts: { disposition: 'inline' | 'attachment'; filename?: string; contentType?: string; expiresIn: number }): Promise<string>;
  head(key: string): Promise<{ size: number; contentType?: string } | null>;
  getStream(key: string): Promise<Readable>;
  deleteObjects(keys: string[]): Promise<void>;
}

function disposition(kind: 'inline' | 'attachment', filename?: string): string {
  if (!filename) return kind;
  const safe = filename.replace(/["\r\n]/g, '_');
  return `${kind}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export class S3Storage implements Storage {
  configured: boolean;
  private client?: S3Client;
  private bucket: string;
  constructor(cfg: Config['s3']) {
    this.bucket = cfg.bucket || '';
    this.configured = !!(cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
    if (this.configured) {
      const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
      this.client = new S3Client({
        region: cfg.region,
        endpoint: cfg.endpoint,
        forcePathStyle: true,
        credentials: { accessKeyId: cfg.accessKeyId!, secretAccessKey: cfg.secretAccessKey! },
        ...(proxy ? { requestHandler: new NodeHttpHandler({ httpsAgent: new HttpsProxyAgent(proxy), httpAgent: new HttpsProxyAgent(proxy) }) } : {}),
      });
    }
  }
  private c(): S3Client { if (!this.client) throw new Error('storage not configured'); return this.client; }
  async presignPut(key: string, contentType: string, size: number, expiresIn: number) {
    return getSignedUrl(this.c(), new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: size }), { expiresIn });
  }
  async presignGet(key: string, opts: { disposition: 'inline' | 'attachment'; filename?: string; contentType?: string; expiresIn: number }) {
    return getSignedUrl(this.c(), new GetObjectCommand({
      Bucket: this.bucket, Key: key,
      ResponseContentDisposition: disposition(opts.disposition, opts.filename),
      ...(opts.contentType ? { ResponseContentType: opts.contentType } : {}),
    }), { expiresIn: opts.expiresIn });
  }
  async head(key: string) {
    try {
      const r = await this.c().send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(r.ContentLength ?? -1), contentType: r.ContentType };
    } catch (e: any) {
      if (e?.$metadata?.httpStatusCode === 404 || e?.name === 'NotFound' || e?.name === 'NoSuchKey') return null;
      throw e;
    }
  }
  async getStream(key: string): Promise<Readable> {
    const r = await this.c().send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!r.Body) throw new Error('empty object');
    return r.Body as unknown as Readable;
  }
  async deleteObjects(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000);
      if (!chunk.length) continue;
      await this.c().send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true } }));
    }
  }
}

export class UnconfiguredStorage implements Storage {
  configured = false;
  async presignPut(): Promise<string> { throw new Error('storage not configured'); }
  async presignGet(): Promise<string> { throw new Error('storage not configured'); }
  async head() { return null; }
  async getStream(): Promise<Readable> { throw new Error('storage not configured'); }
  async deleteObjects() { /* nothing */ }
}
