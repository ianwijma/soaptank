// The container's liveness and readiness probe (docs/deployment.md). It answers whenever the
// server is up, and reads nothing. Answered on each request, not stored at build time.
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response('ok', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
