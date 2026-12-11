// Writes seed/planner.json from src/model/seed.ts (the same sample data the
// app's "Create with sample data" button uses).
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { seedPlanner } = await server.ssrLoadModule('/src/model/seed.ts');
  mkdirSync('seed', { recursive: true });
  writeFileSync('seed/planner.json', JSON.stringify(seedPlanner(), null, 2) + '\n');
  console.log('Wrote seed/planner.json');
} finally {
  await server.close();
}
