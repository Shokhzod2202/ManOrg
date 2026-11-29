import { Controller, Get, Headers, Param, Res } from '@nestjs/common';
import { type Response } from 'express';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { Public } from '../common/request-context';
import { ZodQuery } from '../common/zod';
import { CONTENT_TYPES, parseKey } from './storage-keys';
import { StorageService, verifyFileSignature } from './storage.service';

const signedQuery = z.object({
  expires: z.coerce.number().int(),
  signature: z.string().min(10).max(200),
});

/**
 * Serves stored files for the local driver. The link itself is the credential: it names one file
 * and expires (SIGNED_URL_TTL_SECONDS), like a presigned S3 link. Production uses S3 links instead.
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
  ): Promise<void> {
    const parsed = parseKey(key);
    if (!parsed || !verifyFileSignature(key, query.expires, query.signature)) {
      throw Errors.notFound('File');
    }
    const body = await this.storage.readLocal(key);
    if (!body) throw Errors.notFound('File');
    const headers = {
      'Content-Type': CONTENT_TYPES[parsed.ext],
      'Cache-Control': 'private, max-age=60',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
    };
    // Decided 2026-11-30: parts of a file (HTTP Range), which phones need to play videos.
    const part = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    if (part && (part[1] || part[2])) {
      const size = body.length;
      let start = part[1] ? Number(part[1]) : size - Number(part[2]);
      let end = part[1] && part[2] ? Number(part[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        res
          .status(416)
          .set({ 'Content-Range': `bytes */${size}` })
          .end();
        return;
      }
      res
        .status(206)
        .set({ ...headers, 'Content-Range': `bytes ${start}-${end}/${size}` })
        .send(body.subarray(start, end + 1));
      return;
    }
    res.status(200).set(headers).send(body);
  }
}
