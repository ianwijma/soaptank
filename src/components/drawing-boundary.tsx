'use client';
import { Component, type ReactNode } from 'react';
import { PICTURE_PAUSE_MAX_MS, PICTURE_PAUSE_MS } from './photoreal-pictures';

interface Props {
  children: ReactNode;
  /** What stands there while the drawing cannot be rendered. */
  fallback?: ReactNode;
  /** When one of these changes, it is tried again at once. */
  on: readonly unknown[];
}

/**
 * The second line of defence of the editor's drawings (`guarded-draw.ts` is the first): a throw
 * while React renders one stays here and never reaches the crash pop-up. It is tried again after
 * growing pauses and at the next change. What must survive lives above it.
 */
export class DrawingBoundary extends Component<Props, { failed: boolean; tries: number }> {
  state = { failed: false, tries: 0 };
  private timer?: ReturnType<typeof setTimeout>;
  private wait = 0;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (!this.wait) console.warn('a drawing could not be rendered', error);
    this.wait = this.wait ? Math.min(PICTURE_PAUSE_MAX_MS, this.wait * 2) : PICTURE_PAUSE_MS;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.again, this.wait);
  }

  componentDidUpdate(before: Props, was: { failed: boolean }) {
    if (!this.state.failed) {
      if (was.failed) this.wait = 0;
      return;
    }
    if (was.failed && this.props.on.some((value, i) => value !== before.on[i])) this.again();
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  private again = () => {
    clearTimeout(this.timer);
    this.setState(({ tries }) => ({ failed: false, tries: tries + 1 }));
  };

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
