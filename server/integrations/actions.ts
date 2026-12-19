// Owner: integrations-ui agent. Intent dispatcher for the /dashboard/sites/:siteId/integrations route action.
import type { Db } from "../db";
import { HttpError } from "../sites";
import { createKey, revokeKey } from "./keys";
import { IntegrationError } from "./validate";
import { createWebhook, deleteWebhook, rotateSecret, testWebhook, toggleWebhook } from "./webhooks";

export type IntegrationIntent =
  | "create-key"
  | "revoke-key"
  | "create-webhook"
  | "toggle-webhook"
  | "delete-webhook"
  | "rotate-secret"
  | "test-webhook";

/** A value shown once (new key or signing secret). */
export interface RevealedSecret {
  kind: "key" | "webhook-secret";
  value: string;
  /** Key id, or webhook id. */
  id: string;
  label: string;
}

export type IntegrationActionData =
  | { ok: true; intent: IntegrationIntent | string; message?: string; reveal?: RevealedSecret }
  | { ok: false; intent: string; error: string; status: number };

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

export async function handleIntegrationIntent(
  env: Env,
  db: Db,
  ctx: { orgId: string; userId: string },
  siteId: string,
  form: FormData,
): Promise<IntegrationActionData> {
  const intent = str(form.get("intent"));
  const id = str(form.get("id"));
  const { orgId } = ctx;
  try {
    switch (intent) {
      case "create-key": {
        const { key, view } = await createKey(env, db, orgId, siteId, ctx.userId, { name: form.get("name"), allowedOrigins: str(form.get("allowedOrigins")) });
        return { ok: true, intent, reveal: { kind: "key", value: key, id: view.id, label: view.name } };
      }
      case "revoke-key":
        await revokeKey(env, db, orgId, siteId, id);
        return { ok: true, intent, message: "Key revoked. Requests using it now fail." };
      case "create-webhook": {
        const { secret, view } = await createWebhook(env, db, orgId, siteId, { url: form.get("url"), events: form.getAll("events") });
        return { ok: true, intent, reveal: { kind: "webhook-secret", value: secret, id: view.id, label: view.url } };
      }
      case "toggle-webhook": {
        const view = await toggleWebhook(db, orgId, siteId, id, str(form.get("active")) === "true");
        return { ok: true, intent, message: view.active ? "Webhook resumed." : "Webhook paused. Events aren't sent until you resume it." };
      }
      case "delete-webhook":
        await deleteWebhook(db, orgId, siteId, id);
        return { ok: true, intent, message: "Webhook deleted." };
      case "rotate-secret": {
        const { secret } = await rotateSecret(env, db, orgId, siteId, id);
        return { ok: true, intent, reveal: { kind: "webhook-secret", value: secret, id, label: "New signing secret" } };
      }
      case "test-webhook": {
        const res = await testWebhook(env, db, orgId, siteId, id);
        if (res.ok) return { ok: true, intent, message: `Test event delivered. Your endpoint responded with ${res.status}.` };
        const why = res.error ?? (res.status ? `Your endpoint responded with ${res.status}.` : "We couldn't reach your endpoint.");
        return { ok: false, intent, status: 502, error: `Test event failed. ${why}` };
      }
      default:
        return { ok: false, intent, error: "Unknown action.", status: 400 };
    }
  } catch (e) {
    if (e instanceof IntegrationError || e instanceof HttpError) return { ok: false, intent, error: e.message, status: e.status };
    console.error("[integrations] action failed", intent, e);
    return { ok: false, intent, error: "Something went wrong. Try again.", status: 500 };
  }
}
