#!/usr/bin/env node
import { lookupIpCountry } from './ipLocator.js';

async function main() {
  const [, , ipArg, csvPathV4Arg, csvPathV6Arg] = process.argv;

  if (!ipArg) {
    console.error('Usage: node src/cli.js <ip-address> [csv-path]');
    process.exit(1);
  }

  try {
    const result = await lookupIpCountry(ipArg, {
      csvPathV4: csvPathV4Arg,
      csvPathV6: csvPathV6Arg,
    });
    if (!result) {
      console.log(JSON.stringify({ ip: ipArg, found: false }));
      return;
    }

    console.log(
      JSON.stringify(
        {
          ip: ipArg,
          found: true,
          ipVersion: result.ipVersion,
          countryCode: result.countryCode,
          countryName: result.countryName,
          rangeStart: result.rangeStart,
          rangeEnd: result.rangeEnd,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error('Lookup failed:', error.message);
    process.exitCode = 1;
  }
}

main();
