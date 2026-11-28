import type { HealthResponse } from '@devflow/shared';
import express from 'express';
import { EnvValidationError, getEnv, type Env } from './config/env.js';

function loadEnvOrExit(): Env {
  try {
    return getEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const env = loadEnvOrExit();

// Minimal bootstrap for milestone 1. The full app factory (security headers,
// CORS, error handling, routes) arrives with the API foundation milestone.
const app = express();
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => {
  const body: HealthResponse = { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  res.json(body);
});

app.listen(env.API_PORT, () => {
  console.info(`DevFlow API listening on http://localhost:${env.API_PORT} (${env.NODE_ENV})`);
});
