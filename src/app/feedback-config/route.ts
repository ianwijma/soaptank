// The Feedback dialog's public settings (docs/feedback-plan.md, "Abuse protection"; decision 118):
// the Cloudflare Turnstile site key, set on the deployment as an environment variable and read on
// each request, so one image serves every deployment. Not stored at build time. No key set: null,
// and the dialog shows "Feedback cannot be sent right now". The site key is public; no secret is
// read here. UNCONFIRMED: the variable name `SOAPTANK_TURNSTILE_SITE_KEY`.
export const dynamic = 'force-dynamic';

export function GET() {
  // Read by name on purpose: a literal `process.env.NAME` could be inlined when the image is built.
  const name = 'SOAPTANK_TURNSTILE_SITE_KEY';
  const key = process.env[name]?.trim();
  return Response.json(
    { turnstileSiteKey: key ? key : null },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
