import { type INestApplication } from '@nestjs/common';
import { HttpExceptionFilter } from './common/http-exception.filter';

/** Reads the body once and keeps the exact bytes. Later parsers see `_body` and leave it alone. */
function captureRawBody(
  req: {
    _body?: boolean;
    body?: unknown;
    rawBody?: Buffer;
    on: (ev: string, cb: (arg?: Buffer) => void) => void;
  },
  _res: unknown,
  next: () => void,
): void {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let tooBig = false;
  req.on('data', (chunk) => {
    if (!chunk || tooBig) return;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buf.length;
    // Past this, the service rejects the message. Stop keeping the bytes.
    if (bytes > 16_384) {
      tooBig = true;
      chunks.length = 0;
      return;
    }
    chunks.push(buf);
  });
  req.on('end', () => {
    const buf = tooBig ? Buffer.alloc(8001) : Buffer.concat(chunks);
    req.rawBody = buf;
    req.body = buf.toString('utf8');
    req._body = true;
    next();
  });
}

/** Shared by main.ts and the integration tests so both run the same app. */
export function configureApp(app: INestApplication): void {
  // The web server forwards /api/v1 (and sign-in) here; trust only that hop for the client IP,
  // so rate limits count real people, not the web server (TRUST_PROXY, default loopback).
  (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set(
    'trust proxy',
    process.env.TRUST_PROXY ?? 'loopback',
  );
  app.setGlobalPrefix('api/v1');
  // The bank-sms webhook accepts a raw SMS (text) or JSON. Keep the exact bytes for the HMAC
  // and for the stored message. Limited to this path so other uploads are unchanged.
  app.use('/api/v1/bank-sms', captureRawBody);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',') ?? ['http://localhost:3000'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'X-Organization-Id',
      'If-Match',
      'Idempotency-Key',
      'X-Bank-Sms-Token',
      'X-Bank-Sms-Signature',
    ],
    exposedHeaders: ['ETag'],
  });
  app.enableShutdownHooks();
}
