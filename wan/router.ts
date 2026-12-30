import { Router } from 'express';
import { createWanEngine } from './engine.ts';
import type {
  WanBlueprintRequest,
  WanEngineConfig,
  WanGenerateRequest,
} from './types.ts';

export function createWanRouter(config: WanEngineConfig = {}): Router {
  const router = Router();
  const engine = createWanEngine(config);

  router.get('/status', async (_req, res) => {
    try {
      const status = await engine.getStatus();
      res.json(status);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Status check failed';
      res.status(500).json({ error: message });
    }
  });

  router.post('/blueprint', async (req, res) => {
    try {
      const body = req.body as Partial<WanBlueprintRequest>;
      if (!body?.brand?.name) {
        res.status(400).json({ error: 'Missing required field: brand.name' });
        return;
      }

      const blueprint = await engine.generateBlueprint({
        brand: body.brand,
        concept: body.concept,
        sceneCount: body.sceneCount,
        aspectRatio: body.aspectRatio,
      });

      res.json({ blueprint });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed generating Wan 2.1 blueprint';
      res.status(500).json({ error: message });
    }
  });

  router.post('/generate', async (req, res) => {
    try {
      const body = req.body as Partial<WanGenerateRequest>;
      if (!body?.brand?.name) {
        res.status(400).json({ error: 'Missing required field: brand.name' });
        return;
      }

      const job = await engine.startJob({
        brand: body.brand,
        concept: body.concept,
        sceneCount: body.sceneCount,
        aspectRatio: body.aspectRatio,
        requestedMode: body.requestedMode,
        customBlueprint: body.customBlueprint,
        steps: body.steps,
        framesPerScene: body.framesPerScene,
        fps: body.fps,
        seed: body.seed,
      });

      res.status(202).json({ job });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed queuing Wan 2.1 job';
      res.status(500).json({ error: message });
    }
  });

  router.get('/jobs', (_req, res) => {
    res.json({ jobs: engine.listJobs() });
  });

  router.get('/jobs/:jobId', (req, res) => {
    const job = engine.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Wan 2.1 job not found.' });
      return;
    }
    res.json({ job });
  });

  router.delete('/jobs/:jobId', (req, res) => {
    const deleted = engine.deleteJob(req.params.jobId);
    if (!deleted) {
      res.status(404).json({ error: 'Wan 2.1 job not found.' });
      return;
    }
    res.json({ ok: true, id: req.params.jobId });
  });

  router.get('/media/:filename', (req, res) => {
    const filePath = engine.resolveMediaFile(req.params.filename);
    if (!filePath) {
      res.status(404).json({ error: 'Video file not found.' });
      return;
    }
    res.sendFile(filePath);
  });

  return router;
}
