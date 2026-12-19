import { Link } from "react-router";
import type { Route } from "./+types/webhooks";
import { C, Callout, CodeBlock, CodeTabs, DocTitle, H2, H3, List, P, ParamTable, RefTable, Step, Steps } from "~/components/docs/kit";

export const meta: Route.MetaFunction = () => [
  { title: "Webhooks · AutoBlog docs" },
  {
    name: "description",
    content: "Get a signed request when an AutoBlog post is published, updated or unpublished. Events, payload, headers, signature verification and retries.",
  },
];

const payload = `{
  "id": "dlv_5Yq2mR8tKc",
  "event": "post.published",
  "createdAt": "2026-12-15T09:00:04.000Z",
  "site": {
    "id": "site_3kq9wz",
    "domain": "example.com",
    "blogUrl": "https://blog.example.com"
  },
  "data": {
    "id": "pst_8f2c1a",
    "slug": "how-to-choose-a-standing-desk",
    "title": "How to choose a standing desk",
    "description": "Height range, motor, and the three measurements to take first.",
    "url": "https://blog.example.com/how-to-choose-a-standing-desk",
    "publishedAt": "2026-12-15T09:00:00.000Z",
    "updatedAt": "2026-12-15T09:00:00.000Z",
    "readingMinutes": 6,
    "keyword": "standing desk",
    "type": "guide",
    "html": "<p>Most people buy a standing desk for the wrong reason…</p>",
    "markdown": "Most people buy a standing desk for the wrong reason…",
    "faq": []
  }
}`;

const unpublished = `{
  "id": "dlv_9Lw4nB1xQe",
  "event": "post.unpublished",
  "createdAt": "2026-12-18T16:20:11.000Z",
  "site": { "id": "site_3kq9wz", "domain": "example.com", "blogUrl": "https://blog.example.com" },
  "data": {
    "id": "pst_8f2c1a",
    "slug": "how-to-choose-a-standing-desk",
    "url": "https://blog.example.com/how-to-choose-a-standing-desk"
  }
}`;

const headers = `POST /webhooks/autoblog HTTP/1.1
Content-Type: application/json
User-Agent: AutoBlog-Webhooks/1.0
AutoBlog-Event: post.published
AutoBlog-Delivery: dlv_5Yq2mR8tKc
AutoBlog-Signature: t=1797325204,v1=5f0c3b9e1d…a41e`;

const node = `import crypto from "node:crypto";
import express from "express";

const SECRET = process.env.AUTOBLOG_WEBHOOK_SECRET; // whsec_...
const app = express();

function verify(rawBody, header, secret) {
  const parts = Object.fromEntries(
    (header ?? "").split(",").map((kv) => kv.trim().split("=")),
  );
  const t = parts.t;
  if (!/^\\d+$/.test(t ?? "") || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(\`\${t}.\${rawBody}\`)
    .digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(parts.v1, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Use the raw body: re-serialized JSON will not match the signature.
app.post("/webhooks/autoblog", express.raw({ type: "application/json" }), (req, res) => {
  const raw = req.body.toString("utf8");
  if (!verify(raw, req.get("AutoBlog-Signature"), SECRET)) {
    return res.sendStatus(400);
  }
  const event = JSON.parse(raw);
  // event.event is "post.published", "post.updated" or "post.unpublished"
  res.sendStatus(200);
});`;

const php = `<?php
$secret = getenv('AUTOBLOG_WEBHOOK_SECRET'); // whsec_...
$raw = file_get_contents('php://input');
$header = $_SERVER['HTTP_AUTOBLOG_SIGNATURE'] ?? '';

$parts = [];
foreach (explode(',', $header) as $kv) {
    [$k, $v] = array_pad(explode('=', trim($kv), 2), 2, '');
    $parts[$k] = $v;
}
$t = $parts['t'] ?? '';
$sig = $parts['v1'] ?? '';

if (!ctype_digit($t) || abs(time() - (int) $t) > 300) {
    http_response_code(400);
    exit;
}
$expected = hash_hmac('sha256', $t . '.' . $raw, $secret);
if (!hash_equals($expected, $sig)) {
    http_response_code(400);
    exit;
}

$event = json_decode($raw, true);
// $event['event'] is post.published, post.updated or post.unpublished
http_response_code(200);`;

const python = `import hashlib
import hmac
import os
import time

from flask import Flask, abort, request

SECRET = os.environ["AUTOBLOG_WEBHOOK_SECRET"].encode()  # whsec_...
app = Flask(__name__)


def verify(raw: bytes, header: str) -> bool:
    parts = dict(p.strip().split("=", 1) for p in header.split(",") if "=" in p)
    t, sig = parts.get("t", ""), parts.get("v1", "")
    if not t.isdigit() or abs(time.time() - int(t)) > 300:
        return False
    expected = hmac.new(SECRET, t.encode() + b"." + raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)


@app.post("/webhooks/autoblog")
def autoblog():
    raw = request.get_data()  # raw bytes, before any JSON parsing
    if not verify(raw, request.headers.get("AutoBlog-Signature", "")):
        abort(400)
    event = request.get_json()
    # event["event"] is post.published, post.updated or post.unpublished
    return "", 200`;

export default function Webhooks() {
  return (
    <>
      <DocTitle
        title="Webhooks"
        lead="A webhook sends a signed POST request to your server each time a post is published, updated or unpublished, so you don’t have to poll."
      />

      <H2 id="setup">Set up a webhook</H2>
      <Steps>
        <Step title="Add the URL">
          <P>
            In the dashboard, open the site, then <strong className="font-medium text-fg">Integrations</strong>, and add a webhook URL. It must be a public{" "}
            <C>https://</C> address.
          </P>
        </Step>
        <Step title="Save the secret">
          <P>
            You get a signing secret that starts with <C>whsec_</C>. It is shown once, so store it right away, for example as{" "}
            <C>AUTOBLOG_WEBHOOK_SECRET</C> in your server’s environment.
          </P>
        </Step>
        <Step title="Verify and respond">
          <P>
            Check the signature on every request (code <a href="#verify">below</a>) and answer with any <C>2xx</C> status within 10 seconds.
          </P>
        </Step>
      </Steps>

      <H2 id="events">Events</H2>
      <RefTable
        head={["Event", "Sent when", "data contains"]}
        rows={[
          ["post.published", "A post goes live on the blog, on schedule or by hand.", "The full post"],
          ["post.updated", "A published post is edited.", "The full post"],
          [
            "post.unpublished",
            "A published post is taken down.",
            <span key="u">
              Only <C>id</C>, <C>slug</C> and <C>url</C>
            </span>,
          ],
        ]}
      />

      <H2 id="payload">Payload</H2>
      <P>The body is JSON. For published and updated posts, <C>data</C> is the same Post object the API returns.</P>
      <ParamTable
        rows={[
          { name: "id", type: "string", required: true, description: <>Delivery id. Same as the <C>AutoBlog-Delivery</C> header, and the same across retries.</> },
          { name: "event", type: "string", required: true, description: <>One of the events above.</> },
          { name: "createdAt", type: "string", required: true, description: "When the event happened, ISO 8601 in UTC." },
          { name: "site", type: "object", required: true, description: <><C>id</C>, <C>domain</C> and <C>blogUrl</C> of the site.</> },
          {
            name: "data",
            type: "Post",
            required: true,
            description: (
              <>
                The post, with the fields in <Link to="/docs/posts#get-post">Get a post</Link>. For <C>post.unpublished</C>, only <C>id</C>, <C>slug</C> and{" "}
                <C>url</C>.
              </>
            ),
          },
        ]}
      />
      <CodeTabs
        tabs={[
          { label: "post.published", lang: "json", code: payload },
          { label: "post.unpublished", lang: "json", code: unpublished },
        ]}
      />

      <H2 id="headers">Headers</H2>
      <RefTable
        head={["Header", "Value"]}
        rows={[
          ["Content-Type", <C key="v">application/json</C>],
          ["User-Agent", <C key="v">AutoBlog-Webhooks/1.0</C>],
          ["AutoBlog-Event", "The event name, same as the body’s event field."],
          ["AutoBlog-Delivery", "The delivery id, same as the body’s id field."],
          [
            "AutoBlog-Signature",
            <span key="v">
              <C>t=&lt;unix seconds&gt;,v1=&lt;hex signature&gt;</C>
            </span>,
          ],
        ]}
      />
      <CodeBlock title="Example request" lang="http" code={headers} />

      <H2 id="verify">Verify the signature</H2>
      <P>Anyone can send a request to your URL, so check that each one came from AutoBlog before acting on it:</P>
      <List>
        <li>
          Read <C>t</C> and <C>v1</C> from the <C>AutoBlog-Signature</C> header.
        </li>
        <li>
          Compute an HMAC-SHA256 of <C>t</C>, a dot, and the raw request body, using your whole <C>whsec_</C> secret as the key. Hex-encode it.
        </li>
        <li>Compare it with v1 in constant time.</li>
        <li>Reject the request if t is more than 300 seconds away from your clock. This stops old requests from being replayed.</li>
      </List>
      <Callout tone="warning" title="Use the raw body">
        Sign the exact bytes you received. If a framework parses the JSON and you serialize it again, spacing or key order can change and the signature won’t match.
      </Callout>
      <CodeTabs
        tabs={[
          { label: "Node.js", lang: "js", code: node },
          { label: "PHP", lang: "php", code: php },
          { label: "Python", lang: "python", code: python },
        ]}
      />

      <H2 id="retries">Delivery and retries</H2>
      <List>
        <li>Each request times out after 10 seconds.</li>
        <li>
          Any <C>2xx</C> status counts as delivered. Any other status, or no answer within 10 seconds, counts as a failure.
        </li>
        <li>A failed delivery is tried up to 3 times in total: right away, after 30 seconds, and after 2 minutes.</li>
        <li>The last delivery status for each webhook shows in Integrations.</li>
      </List>
      <P>
        Because of retries, the same delivery can arrive more than once. Store the delivery <C>id</C> and skip ids you have already handled. Respond quickly and do
        slow work, like image downloads, after you have answered.
      </P>

      <H2 id="testing">Send a test event</H2>
      <P>
        Next to each webhook in Integrations, <strong className="font-medium text-fg">Send test event</strong> delivers a sample <C>post.published</C> request to
        your URL, signed with your secret and with the same headers as a real one. Use it to check your verification code before the next post goes out. The result
        shows as the webhook’s last status.
      </P>

      <H2 id="cms-sync">Using webhooks with a CMS</H2>
      <P>Webhooks are the simplest way to keep a copy of your posts in another system. A typical handler:</P>
      <H3>post.published and post.updated</H3>
      <P>
        Find the entry whose stored AutoBlog id matches <C>data.id</C>. Create it if it doesn’t exist, otherwise update it with <C>title</C>, <C>description</C>,{" "}
        <C>html</C> (or <C>markdown</C>), <C>publishedAt</C> and <C>slug</C>. Key on <C>id</C>, not <C>slug</C>, so a renamed slug updates the same entry.
      </P>
      <H3>post.unpublished</H3>
      <P>Find the entry by <C>data.id</C> and unpublish or delete it.</P>
      <Callout title="Duplicate content">
        If the post is also live on your AutoBlog blog, set the canonical link on your copy to <C>data.url</C> so search engines know which copy is the original.
      </Callout>
      <P>
        Missed a delivery? Run a full sync with <Link to="/docs/posts#pagination">the list endpoint</Link> to catch up.
      </P>
    </>
  );
}
