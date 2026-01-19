import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { execFile } from 'child_process';
import express from 'express';
import cron from 'node-cron';

import {
  lookupIpCountry,
  DEFAULT_V4_CSV_PATH,
  DEFAULT_V6_CSV_PATH,
} from './ipLocator.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DOWNLOAD_SCRIPT = path.resolve(__dirname, '..', 'scripts', 'downloadIp2Location.js');
const CSV_PATH_V4 = process.env.IP_DATA_V4_FILE
  ? path.resolve(process.env.IP_DATA_V4_FILE)
  : process.env.IP_DATA_FILE
    ? path.resolve(process.env.IP_DATA_FILE)
    : DEFAULT_V4_CSV_PATH;

const CSV_PATH_V6 = process.env.IP_DATA_V6_FILE
  ? path.resolve(process.env.IP_DATA_V6_FILE)
  : DEFAULT_V6_CSV_PATH;
const CRON_SCHEDULE = process.env.IP_DATA_CRON || '0 0 1 * *'; // midnight, first day of each month

let downloadPromise = null;

async function runDownloader() {
  if (downloadPromise) {
    return downloadPromise;
  }

  console.log('[ip-range] Starting dataset refresh…');
  downloadPromise = execFileAsync(process.execPath, [DOWNLOAD_SCRIPT], {
    env: process.env,
    cwd: path.resolve(__dirname, '..'),
  })
    .then(({ stdout, stderr }) => {
      if (stdout) console.log(stdout.trim());
      if (stderr) console.error(stderr.trim());
      console.log('[ip-range] Dataset refresh completed.');
    })
    .catch((error) => {
      console.error('[ip-range] Dataset refresh failed:', error);
      throw error;
    })
    .finally(() => {
      downloadPromise = null;
    });

  return downloadPromise;
}

async function ensureFileReadable(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function ensureDatasetReady() {
  const hasV4 = await ensureFileReadable(CSV_PATH_V4);
  const hasV6 = await ensureFileReadable(CSV_PATH_V6);

  if (hasV4 && hasV6) {
    return;
  }

  console.warn('[ip-range] Dataset missing, triggering initial download…');
  await runDownloader();
}

async function warmCache() {
  try {
    await lookupIpCountry('0.0.0.0', { csvPathV4: CSV_PATH_V4, csvPathV6: CSV_PATH_V6 });
    await lookupIpCountry('::1', { csvPathV4: CSV_PATH_V4, csvPathV6: CSV_PATH_V6, defaultVersion: 6 });
  } catch (error) {
    console.warn('[ip-range] Cache warm-up skipped:', error.message);
  }
}

function scheduleCronJob() {
  cron.schedule(
    CRON_SCHEDULE,
    () => {
      console.log(`[ip-range] Cron triggered (${CRON_SCHEDULE}).`);
      runDownloader().catch(() => {});
    },
    {
      timezone: process.env.IP_DATA_TIMEZONE || 'UTC',
    },
  );
  console.log(`[ip-range] Cron job scheduled: ${CRON_SCHEDULE} (${process.env.IP_DATA_TIMEZONE || 'UTC'})`);
}

const app = express();
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    datasets: {
      ipv4: path.basename(CSV_PATH_V4),
      ipv6: path.basename(CSV_PATH_V6),
    },
  });
});

app.post('/lookup', async (req, res) => {
  const { ip, version } = req.body ?? {};
  if (!ip) {
    return res.status(400).json({ error: 'Missing "ip" in request body.' });
  }

  try {
    const result = await lookupIpCountry(ip, {
      csvPathV4: CSV_PATH_V4,
      csvPathV6: CSV_PATH_V6,
      defaultVersion: version ?? undefined,
    });

    if (!result) {
      return res.status(404).json({ ip, found: false });
    }

    return res.json({
      ip,
      found: true,
      ...result,
    });
  } catch (error) {
    console.error('[ip-range] Lookup error:', error);
    return res.status(500).json({ error: 'Lookup failed.' });
  }
});

async function bootstrap() {
  await ensureDatasetReady();
  await warmCache();
  scheduleCronJob();

  app.listen(PORT, () => {
    console.log(`[ip-range] Server listening on port ${PORT}`);
  });
}

bootstrap().catch((error) => {
  console.error('[ip-range] Failed to start server:', error);
  process.exit(1);
});
