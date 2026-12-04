// PROTOTYPE — verifies the Knock dashboard setup for the Knock spike. Used by
// scripts/setup-knock-spike.sh. Each run uses a fresh throwaway recipient.
//   node --env-file=.env prototypes/knock-check.PROTOTYPE.mjs workflow discussion-reply
//   node --env-file=.env prototypes/knock-check.PROTOTYPE.mjs workflow new-enrollment
//   node --env-file=.env prototypes/knock-check.PROTOTYPE.mjs default-off
import Knock, { signUserToken } from "@knocklabs/node";

const knock = new Knock({ apiKey: process.env.KNOCK_API_KEY });
const ch = process.env.KNOCK_FEED_CHANNEL_ID;
const pk = process.env.KNOCK_PUBLIC_API_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function freshUser() {
  const id = `wizard-check-${Date.now()}`;
  await knock.users.update(id, { name: "Wizard Check" });
  return id;
}

// Poll the user's feed (pk + signed token, as the browser does) for an item from `key`.
async function feedHas(userId, key, tries = 6) {
  const token = await signUserToken(userId);
  for (let i = 0; i < tries; i++) {
    await sleep(1500);
    const r = await fetch(`https://api.knock.app/v1/users/${userId}/feeds/${ch}`, {
      headers: { Authorization: `Bearer ${pk}`, "X-Knock-User-Token": token },
    });
    if (!r.ok) throw new Error(`feed read failed: HTTP ${r.status}`);
    const body = await r.json();
    if (body.entries.some((e) => e.source?.key === key)) return true;
  }
  return false;
}

async function trigger(key, userId) {
  try {
    await knock.workflows.trigger(key, {
      recipients: [userId],
      actor: userId,
      data: { excerpt: "Wizard check", url: "/", course_title: "Wizard Course", student_name: "Wizard Student" },
    });
  } catch (e) {
    if (e.status === 404) fail(`workflow "${key}" isn't committed to this environment yet.`);
    throw e;
  }
}

function fail(msg) {
  console.log(`✗ ${msg}`);
  process.exit(1);
}

const [mode, key] = process.argv.slice(2);

if (mode === "workflow") {
  const u = await freshUser();
  // Opt this recipient in explicitly, so the check doesn't depend on the default-off setting.
  await knock.users.setPreferences(u, "default", {
    categories: { enrollment: { channel_types: { in_app_feed: true } }, discussion: { channel_types: { in_app_feed: true } } },
  });
  await trigger(key, u);
  if (!(await feedHas(u, key)))
    fail(`"${key}" triggered but nothing reached the feed. Does it have an In-app feed step on channel ${ch}, and is it committed?`);
  console.log(`✓ "${key}" reached a signed-token feed.`);
} else if (mode === "default-off") {
  const u = await freshUser();
  await trigger("new-enrollment", u);
  if (await feedHas(u, "new-enrollment", 4))
    fail(`a recipient with no preferences still got "new-enrollment": the environment default doesn't turn category "enrollment" off.`);
  console.log(`✓ off by default: a recipient with no preferences got nothing.`);
  await knock.users.setPreferences(u, "default", {
    categories: { enrollment: { channel_types: { in_app_feed: true } } },
  });
  await trigger("new-enrollment", u);
  if (!(await feedHas(u, "new-enrollment")))
    fail(`after opting in, "new-enrollment" still didn't arrive. Is the default perhaps set on the workflow rather than the category?`);
  console.log(`✓ opt-in works: after opting in, the recipient got it.`);
} else {
  fail("usage: workflow <key> | default-off");
}
