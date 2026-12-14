import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { Controller, Get, Headers, Param, Res } from '@nestjs/common';
import { type Response } from 'express';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { Public } from '../common/request-context';
import { ZodQuery } from '../common/zod';
import { CONTENT_TYPES, imageCacheControl, parseKey } from './storage-keys';
import { StorageService, verifyFileSignature } from './storage.service';

const signedQuery = z.object({
  expires: z.coerce.number().int(),
  signature: z.string().min(10).max(200),
});

/**
 * Serves stored files for the local driver. The link itself is the credential: it names one file
 * and expires (SIGNED_URL_TTL_SECONDS), like a presigned S3 link. Production uses S3 links instead.
 *
 * Decided 2026-12-14: the bytes are streamed, not read into memory. An image never changes (every
 * upload gets a new key), so its response is `public, max-age=31536000, immutable` with an ETag
 * and Last-Modified. Other files keep the shorter private cache from issue #13.
 */
@Public()
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Get(':key')
  async get(
    @Param('key') key: string,
    @ZodQuery(signedQuery) query: z.infer<typeof signedQuery>,
    @Res() res: Response,
    @Headers('range') range?: string,
    @Headers('if-none-match') ifNoneMatch?: string,
  ): Promise<void> {
    const parsed = parseKey(key);
    if (!parsed || !verifyFileSignature(key, query.expires, query.signature)) {
      throw Errors.notFound('File');
    }
    const file = await this.storage.localStat(key);
    if (!file) throw Errors.notFound('File');
    const etag = `"${createHash('sha256').update(key).digest('base64url').slice(0, 27)}"`;
    const headers: Record<string, string> = {
      'Content-Type': CONTENT_TYPES[parsed.ext],
      'Cache-Control': imageCacheControl(parsed.ext, query.expires),
      ETag: etag,
      'Last-Modified': file.mtime.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
    };
    if (ifNoneMatch && ifNoneMatch.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
      res.status(304).set(headers).end();
      return;
    }
    // Decided 2026-11-30: parts of a file (HTTP Range), which phones need to play videos.
    const part = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    let start = 0;
    let end = file.size - 1;
    let status = 200;
    if (part && (part[1] || part[2])) {
      const size = file.size;
      start = part[1] ? Number(part[1]) : size - Number(part[2]);
      end = part[1] && part[2] ? Number(part[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        res
          .status(416)
          .set({ 'Content-Range': `bytes */${size}` })
          .end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    const length = end - start + 1;
    headers['Content-Length'] = String(length);
    const stream = createReadStream(file.filePath, status === 206 ? { start, end } : undefined);
    await new Promise<void>((resolve) => {
      stream.on('error', () => {
        stream.destroy();
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
        resolve();
      });
      res.on('finish', () => resolve());
      res.on('close', () => resolve());
      res.status(status).set(headers);
      stream.pipe(res);
    });
  }
}
