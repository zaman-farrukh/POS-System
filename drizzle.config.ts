import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

/**
 * Resolves the live Electron `userData` SQLite database path so
 * `npm run db:studio` opens the same database used by the running POS app.
 * Override anytime with the `POS_DB_PATH` environment variable.
 */
function resolveLiveDbPath(): string {
  if (process.env.POS_DB_PATH) {
    return process.env.POS_DB_PATH;
  }

  const appName = 'pakistan-retail-pos';
  switch (process.platform) {
    case 'win32':
      return path.join(
        process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
        appName,
        'pos-local.db'
      );
    case 'darwin':
      return path.join(
        os.homedir(),
        'Library',
        'Application Support',
        appName,
        'pos-local.db'
      );
    default:
      return path.join(
        process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'),
        appName,
        'pos-local.db'
      );
  }
}

export default defineConfig({
  schema: './electron/db/schema.ts',
  out: './electron/db/migrations',
  dialect: 'sqlite',
  dbCredentials: {
    url: resolveLiveDbPath(),
  },
});
