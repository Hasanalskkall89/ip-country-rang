import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import unzipper from 'unzipper';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '..', process.env.IP_DATA_DIR ?? 'data');

const DATASETS = [
  {
    label: 'IPv4',
    zipUrl: process.env.IP2LOCATION_V4_ZIP_URL ??
      'https://download.ip2location.com/lite/IP2LOCATION-LITE-DB1.CSV.ZIP',
    csvName: process.env.IP2LOCATION_V4_CSV_NAME ?? 'IP2LOCATION-LITE-DB1.CSV',
  },
  {
    label: 'IPv6',
    zipUrl: process.env.IP2LOCATION_V6_ZIP_URL ??
      'https://download.ip2location.com/lite/IP2LOCATION-LITE-DB1.IPV6.CSV.ZIP',
    csvName: process.env.IP2LOCATION_V6_CSV_NAME ?? 'IP2LOCATION-LITE-DB1.IPV6.CSV',
  },
];

async function ensureDir(dirPath) {
  await fs.promises.mkdir(dirPath, { recursive: true });
}

async function downloadFile(url, destination) {
  const response = await fetch(url);

  if (!response.ok || !response.body) {
    throw new Error(`Failed to download file: ${response.status} ${response.statusText}`);
  }

  await pipeline(response.body, fs.createWriteStream(destination));
}

async function extractCsv(zipPath, entryName, outputPath) {
  const directory = await unzipper.Open.file(zipPath);

  const candidate =
    directory.files.find((file) => !file.path.endsWith('/') && file.path === entryName) ??
    directory.files.find((file) => !file.path.endsWith('/') && file.path.toLowerCase().endsWith('.csv'));

  if (!candidate) {
    throw new Error('Could not locate a CSV file inside the downloaded archive.');
  }

  await pipeline(candidate.stream(), fs.createWriteStream(outputPath));
}

async function previewCsv(filePath, lineCount = 5) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 64 * 1024 });
  let buffer = '';

  for await (const chunk of stream) {
    buffer += chunk;
    const rows = buffer.split(/\r?\n/);

    if (rows.length >= lineCount) {
      return rows.slice(0, lineCount).join('\n');
    }
  }

  return buffer;
}

async function handleDataset(dataset) {
  const { label, zipUrl, csvName } = dataset;
  const zipFilename = path.basename(new URL(zipUrl).pathname || `${csvName}.zip`);
  const zipPath = path.join(DATA_DIR, zipFilename);
  const csvPath = path.join(DATA_DIR, csvName);

  console.log(`[${label}] Downloading dataset from ${zipUrl}`);
  await downloadFile(zipUrl, zipPath);
  console.log(`[${label}] Saved archive to ${zipPath}`);

  const tempCsvPath = `${csvPath}.tmp`;
  console.log(`[${label}] Extracting CSV payload…`);
  await extractCsv(zipPath, csvName, tempCsvPath);
  await fs.promises.rename(tempCsvPath, csvPath);
  await fs.promises.unlink(zipPath).catch(() => {});

  console.log(`[${label}] CSV ready at ${csvPath}`);
  const preview = await previewCsv(csvPath, 5);
  console.log(`[${label}] --- CSV Preview (first lines) ---`);
  console.log(preview);
  console.log(`[${label}] --------------------------------`);
}

async function main() {
  await ensureDir(DATA_DIR);

  for (const dataset of DATASETS) {
    try {
      await handleDataset(dataset);
    } catch (error) {
      console.error(`[${dataset.label}] Failed:`, error);
      throw error;
    }
  }
}

main().catch((error) => {
  console.error('Failed to download or extract the dataset:', error);
  process.exitCode = 1;
});
