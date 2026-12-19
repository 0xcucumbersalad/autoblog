// Owner: team-account agent. Maps service errors to `{ ok: false, error }` for route actions.
import { HttpError } from "../sites";

export type ActionFail = { ok: false; intent: string; error: string; status: number };

export async function runAction<T extends object>(intent: string, fn: () => Promise<T>): Promise<({ ok: true; intent: string } & T) | ActionFail> {
  try {
    return { ok: true, intent, ...(await fn()) };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, intent, error: e.message, status: e.status };
    if (e instanceof Response) throw e;
    console.error(e);
    return { ok: false, intent, error: "Something went wrong. Try again.", status: 500 };
  }
}

export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}
