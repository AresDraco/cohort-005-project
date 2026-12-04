// PROTOTYPE — throwaway Knock spike for "Does Knock hold up against Cadence?".
// Not production code: no retries, no idempotency, errors only logged.
import Knock, { signUserToken } from "@knocklabs/node";
import { eq } from "drizzle-orm";
import { db } from "~/db";
import { users } from "~/db/schema";

if (!process.env.KNOCK_API_KEY) {
  try {
    process.loadEnvFile(".env");
  } catch {}
}

export const knock = new Knock({ apiKey: process.env.KNOCK_API_KEY });
export const FEED_CHANNEL_ID = process.env.KNOCK_FEED_CHANNEL_ID!;
export const PUBLIC_API_KEY = process.env.KNOCK_PUBLIC_API_KEY!;

// Cadence user id → Knock recipient id.
export const recipientId = (userId: number) => `cadence-user-${userId}`;

export async function identify(userId: number) {
  const u = db.select().from(users).where(eq(users.id, userId)).get();
  if (!u) throw new Error(`No user ${userId}`);
  return knock.users.update(recipientId(userId), {
    name: u.name,
    email: u.email,
    role: u.role,
  } as never);
}

export function signToken(userId: number) {
  return signUserToken(recipientId(userId), { expiresInSeconds: 3600 });
}

export async function triggerDiscussionReply(args: {
  questionAuthorId: number;
  replierId: number;
  lessonId: number;
  commentId: number;
  body: string;
  url: string;
}) {
  if (args.questionAuthorId === args.replierId) return null; // caused by someone else only
  await identify(args.questionAuthorId);
  await identify(args.replierId);
  try {
    return await knock.workflows.trigger("discussion-reply", {
      recipients: [recipientId(args.questionAuthorId)],
      actor: recipientId(args.replierId),
      data: {
        lesson_id: args.lessonId,
        comment_id: args.commentId,
        excerpt: args.body.slice(0, 140),
        url: args.url,
      },
    });
  } catch (e) {
    console.error("[knock prototype] discussion-reply trigger failed", e);
    return null;
  }
}
