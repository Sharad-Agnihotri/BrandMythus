import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { pathToFileURL } from 'node:url';
import { createWanRouter } from './router.ts';
import type { WanEngineConfig } from './types.ts';

export function startWanServer(options?: {
  port?: number;
  mountPath?: string;
  engineConfig?: WanEngineConfig;
}) {
  const app = express();
  const port = Number(options?.port || process.env.WAN_PORT || process.env.PORT || 3002);
  const mountPath = options?.mountPath || '/api/reels';

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'wan-2.1-backend' });
  });

  app.use(
    mountPath,
    createWanRouter({
      mediaBasePath: `${mountPath}/media`,
      ...(options?.engineConfig ?? {}),
    })
  );

  return app.listen(port, () => {
    console.log(`Wan 2.1 Backend listening on http://localhost:${port}${mountPath}`);
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startWanServer();
}
