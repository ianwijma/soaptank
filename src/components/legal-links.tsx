/** The links to the terms and the privacy page, on the loading screen and on home. */
export function LegalLinks({ inert }: { inert?: boolean }) {
  return (
    <nav className="terms-links" aria-label="Terms and privacy" inert={inert}>
      <a href="/terms">Terms</a>
      <a href="/privacy">Privacy</a>
    </nav>
  );
}
