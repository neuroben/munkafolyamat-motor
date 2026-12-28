import { directusClient, seedDemo } from './university-demo/lib.mjs';

if (process.argv.includes('--help')) {
  console.log('Usage: node scripts/seed-university-demo.mjs\nSeeds the local Directus from scripts/university-demo/. Reads admin credentials from .env.\nOptional: DIRECTUS_DIRECT_URL, DIRECTUS_ADMIN_EMAIL, DIRECTUS_ADMIN_PASSWORD.');
} else {
  try {
    const result = await seedDemo(await directusClient());
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
  } catch (error) {
    console.error(`[university-demo] ${error.message}`);
    process.exitCode = 1;
  }
}
