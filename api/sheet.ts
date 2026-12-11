import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { BackendResult } from '../server/neonBackend.js';

/**
 * Single entry point for the frontend (src/lib/api.ts).
 *
 * Backend selection (server-side env var DATA_BACKEND):
 *   - "neon"            -> Neon Postgres implementation (server/neonBackend.ts)
 *   - unset / anything  -> Google Apps Script proxy (sheetHandler below, unchanged)
 * Read-only override: GET ...&backend=neon forces Neon for that read. Never honoured on POST/writes.
 * GET JSON responses carry a top-level "_backend": "neon" | "sheet" field (ignored by the frontend).
 */
export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const envNeon = process.env.DATA_BACKEND === 'neon';
  const readOverride = req.method === 'GET' && firstQueryValue(req.query.backend) === 'neon';

  if (envNeon || readOverride) {
    await neonHandler(req, res);
  } else {
    await sheetHandler(req, res);
  }
}

function firstQueryValue(v: string | string[] | undefined): string | undefined {
  if (Array.isArray(v)) return v[0];
  return v;
}

function sendResult(res: VercelResponse, result: BackendResult, isRead: boolean): void {
  const body = isRead ? { ...result.body, _backend: 'neon' } : result.body;
  res.status(result.status).json(body);
}

async function readRawBody(req: VercelRequest): Promise<string> {
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve());
    req.on('error', reject);
  });
  return Buffer.concat(chunks).toString('utf-8');
}

async function neonHandler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const isRead = req.method === 'GET';
  try {
    // Loaded lazily so the default sheet path never depends on the Neon module or driver.
    const { neonGetBase, neonGetLogs, neonSaveDay } = await import('../server/neonBackend.js');
    if (req.method === 'GET') {
      // Mirrors the Apps Script doGet: no action -> base; unknown action -> ok:false with HTTP 200.
      const action = firstQueryValue(req.query.action);
      if (action === undefined || action === '' || action === 'base') {
        sendResult(res, await neonGetBase(), isRead);
      } else if (action === 'log') {
        const from = firstQueryValue(req.query.from) || undefined;
        const to = firstQueryValue(req.query.to) || undefined;
        sendResult(res, await neonGetLogs(from, to), isRead);
      } else {
        sendResult(res, { status: 200, body: { ok: false, error: `unknown action: ${action}` } }, isRead);
      }
    } else if (req.method === 'POST') {
      const raw = await readRawBody(req);
      let payload: unknown;
      try {
        payload = JSON.parse(raw);
      } catch {
        res.status(400).json({ ok: false, error: 'Invalid JSON body' });
        return;
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        res.status(400).json({ ok: false, error: 'Invalid JSON body' });
        return;
      }
      const body = payload as Record<string, unknown>;
      if (body.action === 'saveDay') {
        sendResult(res, await neonSaveDay(body), false);
      } else {
        res.status(200).json({ ok: false, error: `unknown action: ${String(body.action)}` });
      }
    } else {
      res.status(405).json({ ok: false, error: 'Method not allowed' });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('[neon] request failed:', errorMessage);
    const body: Record<string, unknown> = { ok: false, error: errorMessage };
    if (isRead) body._backend = 'neon';
    res.status(500).json(body);
  }
}

async function sheetHandler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const appsScriptUrl = process.env.APPS_SCRIPT_URL;
  const appsScriptToken = process.env.APPS_SCRIPT_TOKEN;

  if (!appsScriptUrl || !appsScriptToken) {
    res.status(500).json({
      ok: false,
      error: 'Server configuration error: missing Apps Script credentials',
    });
    return;
  }

  try {
    if (req.method === 'GET') {
      // Forward GET request with query parameters
      const { action, from, to } = req.query;
      const url = new URL(appsScriptUrl);
      url.searchParams.append('token', appsScriptToken);
      if (action) url.searchParams.append('action', String(action));
      if (from) url.searchParams.append('from', String(from));
      if (to) url.searchParams.append('to', String(to));

      const response = await fetch(url.toString(), { redirect: 'follow' });
      const data = await response.json();
      const tagged =
        data && typeof data === 'object' && !Array.isArray(data) ? { ...data, _backend: 'sheet' } : data;
      res.status(response.status).json(tagged);
    } else if (req.method === 'POST') {
      // Forward POST request with text/plain content type
      const url = new URL(appsScriptUrl);
      url.searchParams.append('token', appsScriptToken);

      let body: string;
      if (typeof req.body === 'string') {
        // Body is already a string (raw request)
        body = req.body;
        console.log(`[POST] body is string, length: ${body.length}`);
      } else if (req.body && typeof req.body === 'object') {
        // Body is an object (pre-parsed by Vercel)
        body = JSON.stringify(req.body);
        console.log(`[POST] body is object, stringified length: ${body.length}`);
      } else {
        // Body is undefined or other — read raw stream
        console.log(`[POST] body is undefined/other (${typeof req.body}), reading raw stream`);
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve, reject) => {
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
          req.on('end', () => resolve());
          req.on('error', reject);
        });
        body = Buffer.concat(chunks).toString('utf-8');
        console.log(`[POST] raw stream read, length: ${body.length}`);
      }

      const response = await fetch(url.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body,
        redirect: 'follow',
      });

      const data = await response.json();
      res.status(response.status).json(data);
    } else {
      res.status(405).json({ ok: false, error: 'Method not allowed' });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    res.status(502).json({
      ok: false,
      error: errorMessage,
    });
  }
}
