import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_V4_CSV_PATH = process.env.IP_DATA_V4_FILE
  ? path.resolve(process.env.IP_DATA_V4_FILE)
  : path.resolve(__dirname, '..', 'data', 'IP2LOCATION-LITE-DB1.CSV');

const DEFAULT_V6_CSV_PATH = process.env.IP_DATA_V6_FILE
  ? path.resolve(process.env.IP_DATA_V6_FILE)
  : path.resolve(__dirname, '..', 'data', 'IP2LOCATION-LITE-DB1.IPV6.CSV');

const datasetCache = new Map();

function detectIpVersion(ip) {
  if (ip.includes(':')) {
    return 6;
  }
  if (ip.includes('.')) {
    return 4;
  }
  return null;
}

function formatRange(range, version) {
  if (version === 4) {
    return {
      rangeStart: Number(range.start),
      rangeEnd: Number(range.end),
    };
  }

  return {
    rangeStart: range.start.toString(),
    rangeEnd: range.end.toString(),
  };
}

function ipv4ToInteger(ip, { asBigInt = false } = {}) {
  const octets = ip.trim().split('.');
  if (octets.length !== 4) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }

  const result = octets.reduce((acc, octetStr) => {
    if (octetStr === '') {
      throw new Error(`Invalid IPv4 address: ${ip}`);
    }
    const octet = Number(octetStr);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      throw new Error(`Invalid IPv4 segment "${octetStr}" in ${ip}`);
    }
    return (acc << 8n) + BigInt(octet);
  }, 0n);

  return asBigInt ? result : Number(result);
}

function ipv6ToBigInt(ip) {
  const normalized = ip.toLowerCase();
  const parts = normalized.split('::');

  if (parts.length > 2) {
    throw new Error(`Invalid IPv6 address: ${ip}`);
  }

  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts[1] ? parts[1].split(':') : [];

  const missing = 8 - (head.filter(Boolean).length + tail.filter(Boolean).length);
  if (missing < 0) {
    throw new Error(`Invalid IPv6 address: ${ip}`);
  }

  const segments = [...head, ...Array(missing).fill('0'), ...tail].map((segment) =>
    segment === '' ? '0' : segment,
  );

  if (segments.length !== 8) {
    throw new Error(`Invalid IPv6 address: ${ip}`);
  }

  return segments.reduce((acc, segment) => {
    const value = BigInt(`0x${segment.padStart(4, '0')}`);
    return (acc << 16n) + value;
  }, 0n);
}

function parseCsvLine(line, { asBigInt = false } = {}) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }
  if (trimmed.length < 2 || trimmed[0] !== '"') {
    throw new Error(`Unexpected CSV format: ${line}`);
  }

  const payload = trimmed.slice(1, -1); // remove outer quotes
  const parts = payload.split('","');
  if (parts.length < 4) {
    throw new Error(`Unexpected CSV fields in line: ${line}`);
  }

  const [startStr, endStr, code, name] = parts;

  let start;
  let end;
  if (asBigInt) {
    try {
      start = BigInt(startStr);
      end = BigInt(endStr);
    } catch {
      throw new Error(`Invalid numeric range in line: ${line}`);
    }
  } else {
    start = Number(startStr);
    end = Number(endStr);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new Error(`Invalid numeric range in line: ${line}`);
    }
  }

  return {
    start,
    end,
    countryCode: code === '-' ? null : code,
    countryName: name === '-' ? null : name,
  };
}

async function loadRanges(csvPath, { asBigInt = false } = {}) {
  const resolvedPath = path.resolve(csvPath);
  const cacheKey = `${resolvedPath}:${asBigInt ? 'bigint' : 'number'}`;
  const stats = await fs.promises.stat(resolvedPath);
  const cached = datasetCache.get(cacheKey);
  if (cached && cached.mtimeMs === stats.mtimeMs) {
    return cached.ranges;
  }

  const ranges = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(resolvedPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    const parsed = parseCsvLine(line, { asBigInt });
    if (parsed) {
      ranges.push(parsed);
    }
  }

  datasetCache.set(cacheKey, { ranges, mtimeMs: stats.mtimeMs });
  return ranges;
}

function findRange(ranges, target) {
  let low = 0;
  let high = ranges.length - 1;

  while (low <= high) {
    const mid = low + Math.floor((high - low) / 2);
    const range = ranges[mid];

    if (target < range.start) {
      high = mid - 1;
    } else if (target > range.end) {
      low = mid + 1;
    } else {
      return range;
    }
  }

  return null;
}

export async function lookupIpCountry(
  ip,
  {
    csvPathV4 = DEFAULT_V4_CSV_PATH,
    csvPathV6 = DEFAULT_V6_CSV_PATH,
    defaultVersion = 4,
  } = {},
) {
  if (!ip) {
    throw new Error('IP address is required');
  }

  const version = detectIpVersion(ip) ?? defaultVersion;
  if (version !== 4 && version !== 6) {
    throw new Error('Unsupported IP version.');
  }

  if (version === 6) {
    const ipInteger = ipv6ToBigInt(ip);
    const ranges = await loadRanges(csvPathV6, { asBigInt: true });
    const range = findRange(ranges, ipInteger);

    if (!range) {
      return null;
    }

    return {
      ipVersion: version,
      countryCode: range.countryCode,
      countryName: range.countryName,
      ...formatRange(range, version),
    };
  }

  const ipInteger = ipv4ToInteger(ip, { asBigInt: true });
  const ranges = await loadRanges(csvPathV4, { asBigInt: true });
  const range = findRange(ranges, ipInteger);

  if (!range) {
    return null;
  }

  return {
    ipVersion: version,
    countryCode: range.countryCode,
    countryName: range.countryName,
    ...formatRange(range, version),
  };
}

export { DEFAULT_V4_CSV_PATH, DEFAULT_V6_CSV_PATH };
