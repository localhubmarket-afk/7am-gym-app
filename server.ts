import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import geminiHandler from './api/gemini.js';
import nutritionHandler from './api/nutrition.js';
import stateHandler from './api/state.js';
import biometricsHandler from './api/biometrics.js';
import authLeadHandler from './api/auth-lead.js';
import deleteAccountHandler from './api/delete-account.js';
import importPlanHandler from './api/import-plan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function parseRequestBody(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw || '{}');
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use(express.text({ type: 'text/plain', limit: '15mb' }));

  // Mount server-side Gemini API endpoints (Plain-Language Coach, Low-Spoons Triage, General)
  app.post('/api/gemini/coach-explain', (req, res) => {
    const body = parseRequestBody(req.body);
    req.body = { ...body, action: 'coach_explain' };
    return geminiHandler(req, res);
  });

  app.post('/api/gemini/low-spoons-triage', (req, res) => {
    const body = parseRequestBody(req.body);
    req.body = { ...body, action: 'low_spoons_triage' };
    return geminiHandler(req, res);
  });

  app.post('/api/gemini/nutrition-plan', (req, res) => {
    const body = parseRequestBody(req.body);
    req.body = { ...body, action: 'nutrition_plan' };
    return geminiHandler(req, res);
  });

  app.all('/api/nutrition', (req, res) => nutritionHandler(req, res));
  app.all('/api/gemini', (req, res) => geminiHandler(req, res));
  app.all('/api/state', (req, res) => stateHandler(req, res));
  app.all('/api/biometrics', (req, res) => biometricsHandler(req, res));
  app.all('/api/auth-lead', (req, res) => authLeadHandler(req, res));
  app.all('/api/delete-account', (req, res) => deleteAccountHandler(req, res));
  app.all('/api/import-plan', (req, res) => importPlanHandler(req, res));

  let viteInstance: { close: () => Promise<void> } | null = null;

  if (!isProduction) {
    // Initialize Vite asynchronously while binding port 3000 immediately.
    // Disabling ws prevents Vite 5 from binding a stray WebSocket server on port 24678.
    const viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true, hmr: false, ws: false },
          appType: 'spa'
        })
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      });

    viteReadyPromise.catch((err) => {
      console.error('Vite middleware initialization failed:', err);
    });

    app.use((req, res, next) => {
      viteReadyPromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`7AM Budget Gym server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      if (viteInstance) {
        viteInstance.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
