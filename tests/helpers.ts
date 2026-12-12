import http from 'http';
import type { AddressInfo } from 'net';
import type { Express } from 'express';

/** Serves the real Express app on an ephemeral port. */
export async function startServer(app: Express) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  async function request(
    method: string,
    path: string,
    { token, json, body, headers = {} }: {
      token?: string;
      json?: unknown;
      body?: string | Buffer;
      headers?: Record<string, string>;
    } = {}
  ) {
    const h: Record<string, string> = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    let payload: string | undefined = Buffer.isBuffer(body) ? body.toString("utf8") : body;
    if (json !== undefined) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(json);
    }
    const res = await fetch(base + path, { method, headers: h, body: payload });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, contentType: res.headers.get('content-type') || '', data };
  }

  return {
    base,
    request,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
