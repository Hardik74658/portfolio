// Refreshes src/data/snapshot.json with the latest saved content before each build,
// so the site still shows current content if Supabase is paused or unreachable.
// Never fails the build: on any problem it keeps the existing snapshot.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

function envFromFiles() {
  const env = {};
  for (const file of ['.env', '.env.production', '.env.local']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

const env = { ...envFromFiles(), ...process.env };
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const out = 'src/data/snapshot.json';

if (!url || !key) {
  console.log('[snapshot] Supabase not configured; keeping existing snapshot.');
  process.exit(0);
}

try {
  const res = await fetch(`${url}/rest/v1/content?key=eq.main&select=data,updated_at`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = await res.json();
  if (!rows.length) {
    console.log('[snapshot] Nothing saved yet; keeping existing snapshot.');
  } else {
    const snap = { data: rows[0].data, updatedAt: new Date(rows[0].updated_at).getTime() };
    writeFileSync(out, JSON.stringify(snap, null, 1));
    console.log(`[snapshot] Updated from content saved ${rows[0].updated_at}.`);
  }
} catch (err) {
  console.log(`[snapshot] Could not reach Supabase (${err.message}); keeping existing snapshot.`);
}
