// PROTOTYPE — throwaway Knock probe. Run: node --env-file=.env prototypes/knock-probe.PROTOTYPE.mjs
import Knock, { signUserToken } from "@knocklabs/node";
const knock = new Knock({ apiKey: process.env.KNOCK_API_KEY });
const ch = process.env.KNOCK_FEED_CHANNEL_ID;
const pk = process.env.KNOCK_PUBLIC_API_KEY;
const step = async (name, fn) => { try { console.log("OK  ", name, JSON.stringify(await fn())?.slice(0, 400)); } catch (e) { console.log("FAIL", name, e.status, e.message?.slice(0, 300)); } };

await step("identify u1", () => knock.users.update("probe-1", { name: "Probe One" }));
const tok = await signUserToken("probe-1");
await step("feed probe-1 with token", async () => {
  const r = await fetch(`https://api.knock.app/v1/users/probe-1/feeds/${ch}`, { headers: { Authorization: `Bearer ${pk}`, "X-Knock-User-Token": tok } });
  return [r.status, (await r.json()).meta];
});
await step("feed probe-2 with probe-1's token (expect 401/403)", async () => {
  const r = await fetch(`https://api.knock.app/v1/users/probe-2/feeds/${ch}`, { headers: { Authorization: `Bearer ${pk}`, "X-Knock-User-Token": tok } });
  return r.status;
});
await step("trigger discussion-reply", () => knock.workflows.trigger("discussion-reply", { recipients: ["probe-1"], data: { x: 1 } }));
await step("list prefs", () => knock.users.listPreferences("probe-1"));
