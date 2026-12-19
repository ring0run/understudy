import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { z } from 'zod';
import { root } from './config';
import { Problem, report, requireThat } from './infra';
import type { Lab } from './lab';

const create = z
  .object({
    name: z.string().trim().min(1).max(60),
    digest: z.string().length(64),
    models: z.array(z.string()).max(4),
    blind: z.boolean(),
    practice: z.boolean(),
    org: z.string().optional(),
  })
  .strict();
const action = z
  .object({
    id: z.string(),
    action: z.enum(['ask', 'stop', 'favorite', 'blind', 'archive', 'sleep', 'wake', 'reset', 'refresh']),
    target: z.enum(['A', 'B', 'C', 'D', 'all']).optional(),
    input: z.string().max(4000).optional(),
  })
  .strict();
const followUp = action
  .pick({ id: true })
  .extend({
    org: z.string().optional(),
    target: z.enum(['A', 'B', 'C', 'D', 'all']),
    input: z.string().trim().min(1).max(4000),
  })
  .strict();
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
export function server(lab: Lab) {
  const app = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader('Content-Type', 'application/json');
    const { host, origin } = req.headers;
    const port = req.socket.localPort;
    if (
      ![`localhost:${port}`, `127.0.0.1:${port}`].includes(host || '') ||
      (origin && origin !== `http://${host}`) ||
      (req.headers['sec-fetch-site'] === 'cross-site' && req.url?.startsWith('/api/'))
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      const url = req.url ?? '';
      if (req.method === 'GET') {
        if (url === '/api/state') {
          res.end(JSON.stringify(lab.catalog()));
          return;
        }
        const path = url === '/' ? '/index.html' : url;
        if (
          (path === '/index.html' || path === '/icon.svg' || /^\/assets\/[\w.-]+$/.test(path)) &&
          mime[extname(path)]
        ) {
          const content = readFileSync(join(root, 'dist/web', path));
          res.setHeader('Content-Type', mime[extname(path)]);
          res.end(content);
          return;
        }
        res.writeHead(404).end();
        return;
      }
      requireThat(
        req.method === 'POST' &&
          req.headers['x-understudy'] === '1' &&
          req.headers['content-type'] === 'application/json',
        'Invalid request.',
      );
      let body = '';
      req.setEncoding('utf8');
      for await (const data of req) {
        body += data;
        requireThat(body.length <= 24576, 'Request too large.');
      }
      if (url === '/api/create') {
        const c = create.parse(JSON.parse(body));
        requireThat(c.practice || c.org === lab.cfg.orgId, 'Review the current organization.');
        const id = lab.create(c.name, c.digest, c.models, c.blind, c.practice);
        res.end(JSON.stringify({ id }));
        return;
      }
      if (url === '/api/continue') {
        const c = followUp.parse(JSON.parse(body));
        const id = lab.resume(c.id, c.org, c.target, c.input);
        res.end(JSON.stringify({ id }));
        return;
      }
      if (url === '/api/action') {
        const a = action.parse(JSON.parse(body));
        lab.act(a.id, a.action, a.target, a.input);
        res.end('{}');
        return;
      }
      res.writeHead(404).end();
    } catch (err) {
      res.writeHead(400).end(
        JSON.stringify({
          error: err instanceof Problem ? report(err) : 'Invalid request or missing build.',
        }),
      );
    }
  });
  return app;
}
