import type { AnalyzeResponse } from "../../../shared/analysis";
import { getTurnstileToken } from "../../lib/turnstile";

function isAnalyzeResponse(v: unknown): v is AnalyzeResponse {
  if (!v || typeof v !== "object") return false;
  const r = v as Partial<AnalyzeResponse>;
  return typeof r.domain === "string" && typeof r.claimToken === "string" && Array.isArray(r.pagesRead) && !!r.analysis && Array.isArray(r.analysis.blogTypes);
}

/** POST /api/analyze. Resolves with the scan or rejects with a message fit to show the visitor. */
export async function requestAnalysis(domain: string): Promise<AnalyzeResponse> {
  const turnstileToken = await getTurnstileToken();
  let res: Response;
  try {
    res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ url: "https://" + domain, turnstileToken }),
    });
  } catch {
    throw new Error("We could not reach the scanner. Check your connection and try again.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const fromServer = body && typeof body === "object" && "error" in body && typeof (body as { error: unknown }).error === "string" ? (body as { error: string }).error : null;
    if (fromServer) throw new Error(fromServer);
    if (res.status === 429) throw new Error("Too many scans from your network. Wait a few minutes and try again.");
    throw new Error("We could not scan that site. Check the address and try again.");
  }
  if (!isAnalyzeResponse(body)) throw new Error("The scan came back incomplete. Please try again.");
  return body;
}
