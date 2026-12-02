import GameShell from '@/components/game-shell';
// The game frame lives in this group's layout, which stays mounted while the address changes
// between `/`, `/editor` and `/library`. The pages under it render nothing: each only gives its
// address a static page.
export default function FrameLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <GameShell />
      {children}
    </>
  );
}
