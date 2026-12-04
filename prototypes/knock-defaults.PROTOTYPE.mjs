// PROTOTYPE — sets the Knock environment's default preference set so category
// "enrollment" is off (opt-in). Uses the Management API with a service token.
//   node --env-file=.env prototypes/knock-defaults.PROTOTYPE.mjs [environment-slug]
const token = process.env.KNOCK_SERVICE_TOKEN;
const slug = process.argv[2] || process.env.KNOCK_ENVIRONMENT_SLUG || "development";
const base = "https://control.knock.app/v1";
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

function fail(msg) {
  console.log(`✗ ${msg}`);
  process.exit(1);
}
if (!token) fail("KNOCK_SERVICE_TOKEN is not set.");

async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}

const got = await call("GET", `/environments/${slug}/defaults`);
if (got.status === 404) {
  const envs = await call("GET", "/environments");
  const slugs = Array.isArray(envs.json?.entries) ? envs.json.entries.map((e) => e.slug).join(", ") : JSON.stringify(envs.json);
  fail(`no environment "${slug}". Environments this token sees: ${slugs}`);
}
if (got.status === 401) fail("the service token was rejected (401): expired or mistyped?");
if (got.status === 403) fail('the token lacks access (403): give it "Environment defaults: Read, Manage" on this environment.');
if (got.status !== 200) fail(`GET defaults → HTTP ${got.status}: ${JSON.stringify(got.json)}`);

// PUT replaces the whole set, so merge into whatever is already there.
const current = got.json.preference_set ?? {};
const next = {
  ...current,
  categories: {
    ...(current.categories ?? {}),
    enrollment: { channel_types: { in_app_feed: false, email: false } },
  },
};
console.log(`  current defaults (${slug}): ${JSON.stringify(current)}`);
const put = await call("PUT", `/environments/${slug}/defaults`, { preference_set: next });
if (put.status === 403) fail('the token can read but not write (403): give it "Environment defaults: Manage".');
if (put.status !== 200) fail(`PUT defaults → HTTP ${put.status}: ${JSON.stringify(put.json)}`);
console.log(`✓ defaults (${slug}) now: ${JSON.stringify(put.json.preference_set)}`);
