// PROTOTYPE — throwaway Knock spike for "Does Knock hold up against Cadence?".
// Visit /prototype/knock, switch users in the DevUI panel, and watch the state dump.
import { useEffect, useRef, useState } from "react";
import { data, useFetcher } from "react-router";
import type { Route } from "./+types/prototype.knock";
import { getCurrentUserId } from "~/lib/session";
import {
  FEED_CHANNEL_ID,
  PUBLIC_API_KEY,
  identify,
  knock,
  recipientId,
  signToken,
} from "~/lib/knock.PROTOTYPE.server";

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) throw data("Select a user from the DevUI panel", { status: 401 });
  await identify(userId);
  return {
    cadenceUserId: userId,
    knockUserId: recipientId(userId),
    userToken: await signToken(userId),
    publicApiKey: PUBLIC_API_KEY,
    feedChannelId: FEED_CHANNEL_ID,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) throw data("Select a user", { status: 401 });
  const form = await request.formData();
  const intent = form.get("intent");
  try {
    if (intent === "trigger-enrollment") {
      // Pretend a student just enrolled in one of my courses (I'm the Instructor).
      const r = await knock.workflows.trigger("new-enrollment", {
        recipients: [recipientId(userId)],
        data: { course_title: "Prototype Course", student_name: "A. Student" },
      });
      return { intent, result: r };
    }
    if (intent === "server-prefs") {
      return { intent, result: await knock.users.getPreferences(recipientId(userId), "default") };
    }
    if (intent === "recent-messages") {
      // Shows per-message status, incl. ones suppressed by preferences.
      const page = await knock.users.listMessages(recipientId(userId), { page_size: 10 } as never);
      return {
        intent,
        result: page.getPaginatedItems().map((m) => ({
          workflow: m.source?.key,
          channel: m.channel_id,
          status: m.status,
          engagement: m.engagement_statuses,
          inserted_at: m.inserted_at,
        })),
      };
    }
  } catch (e) {
    return { intent, error: String(e) };
  }
  return { intent, error: "unknown intent" };
}

type Log = { at: string; what: string; detail?: unknown };

export default function KnockPrototype({ loaderData }: Route.ComponentProps) {
  const { knockUserId, userToken, publicApiKey, feedChannelId, cadenceUserId } = loaderData;
  const [state, setState] = useState<any>(null);
  const [prefs, setPrefs] = useState<any>(null);
  const [log, setLog] = useState<Log[]>([]);
  const ref = useRef<{ knock: any; feed: any } | null>(null);
  const fetcher = useFetcher<typeof action>();

  const push = (what: string, detail?: unknown) =>
    setLog((l) => [{ at: new Date().toLocaleTimeString(), what, detail }, ...l].slice(0, 30));

  // Re-authenticate whenever the DevUI-selected user changes.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { default: Knock } = await import("@knocklabs/client");
      const k = new Knock(publicApiKey);
      k.authenticate(knockUserId, userToken);
      const feed = k.feeds.initialize(feedChannelId, { archived: "exclude" });
      feed.store.subscribe((s: any) => !cancelled && setState({ items: s.items, metadata: s.metadata }));
      feed.listenForUpdates();
      feed.on("items.received.realtime", (p: any) => push("realtime: new item", p.items.map((i: any) => i.source.key)));
      ref.current = { knock: k, feed };
      push(`authenticated as ${knockUserId}`);
      await feed.fetch();
      setPrefs(await k.user.getPreferences());
    })().catch((e) => push("ERROR", String(e)));
    return () => {
      cancelled = true;
      ref.current?.feed.teardown();
      ref.current?.knock.teardown();
      ref.current = null;
    };
  }, [knockUserId, userToken]);

  const run = async (what: string, fn: () => Promise<unknown>) => {
    try {
      push(what, await fn());
    } catch (e) {
      push(`${what} FAILED`, String(e));
    }
  };
  const feed = () => ref.current!.feed;
  const k = () => ref.current!.knock;

  const setEnrollment = (on: boolean) =>
    run(`set enrollment in_app_feed=${on}`, async () => {
      const p = await k().user.setPreferences(
        { categories: { enrollment: { channel_types: { in_app_feed: on, email: on } } } },
        { preferenceSet: "default" } as never
      );
      setPrefs(p);
      return p.categories;
    });

  return (
    <div className="space-y-4 p-6 font-mono text-xs">
      <div className="rounded border-2 border-dashed border-orange-500 p-2 text-orange-700">
        PROTOTYPE — Knock spike. Cadence user {cadenceUserId} → Knock recipient <b>{knockUserId}</b>
      </div>

      <section className="flex flex-wrap gap-2">
        <b className="w-full">Feed (headless, signed token)</b>
        <button className="rounded border px-2" onClick={() => run("fetch", () => feed().fetch())}>fetch</button>
        <button className="rounded border px-2" onClick={() => run("markAllAsSeen", () => feed().markAllAsSeen())}>mark all seen</button>
        <button className="rounded border px-2" onClick={() => run("markAllAsRead", () => feed().markAllAsRead())}>mark all read</button>
        <button
          className="rounded border px-2"
          onClick={() =>
            run("raw fetch of user 1's feed with MY token (expect 403 unless I am user 1)", async () => {
              const r = await fetch(`https://api.knock.app/v1/users/cadence-user-1/feeds/${feedChannelId}`, {
                headers: { Authorization: `Bearer ${publicApiKey}`, "X-Knock-User-Token": userToken },
              });
              return r.status;
            })
          }
        >
          try reading cadence-user-1's feed
        </button>
      </section>

      <section className="flex flex-wrap gap-2">
        <b className="w-full">Preferences (category × channel)</b>
        <button className="rounded border px-2" onClick={() => setEnrollment(true)}>opt IN to New Enrollment</button>
        <button className="rounded border px-2" onClick={() => setEnrollment(false)}>opt OUT of New Enrollment</button>
        <button
          className="rounded border px-2"
          onClick={() => run("unset (clear my overrides)", async () => {
            const p = await k().user.setPreferences({ categories: null, channel_types: null, workflows: null } as never);
            setPrefs(p);
            return p;
          })}
        >
          clear my overrides
        </button>
        <fetcher.Form method="post" className="flex gap-2">
          <button className="rounded border px-2" name="intent" value="trigger-enrollment">trigger New Enrollment → me</button>
          <button className="rounded border px-2" name="intent" value="server-prefs">server: my prefs</button>
          <button className="rounded border px-2" name="intent" value="recent-messages">server: my recent messages</button>
        </fetcher.Form>
      </section>

      <p>
        Discussion Reply: reply to someone's question on any lesson page as one user, then switch to the
        question author and open this page.
      </p>

      <div className="grid grid-cols-2 gap-4">
        <pre className="overflow-auto rounded bg-gray-100 p-2">
          {JSON.stringify(
            {
              metadata: state?.metadata,
              items: state?.items?.map((i: any) => ({
                id: i.id,
                workflow: i.source?.key,
                category: i.source?.categories,
                seen_at: i.seen_at,
                read_at: i.read_at,
                actor: i.actors?.[0]?.name,
                data: i.data,
                blocks: i.blocks?.map((b: any) => b.rendered),
              })),
            },
            null,
            2
          )}
        </pre>
        <div className="space-y-2">
          <pre className="overflow-auto rounded bg-gray-100 p-2">prefs: {JSON.stringify(prefs, null, 2)}</pre>
          <pre className="overflow-auto rounded bg-gray-100 p-2">
            last server action: {JSON.stringify(fetcher.data, null, 2)}
          </pre>
          <pre className="overflow-auto rounded bg-gray-100 p-2">log: {JSON.stringify(log, null, 2)}</pre>
        </div>
      </div>
    </div>
  );
}
