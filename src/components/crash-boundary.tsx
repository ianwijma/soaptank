'use client';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { crashStore } from '@/game/services/crash';

interface State {
  error: { thrown: unknown } | null;
}

/**
 * The third trigger of the crash pop-up: a React error that takes the game's page part down. The
 * report is made before that part is taken off the page, while its picture and its run are still
 * there.
 */
export class CrashBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  private reported = false;

  static getDerivedStateFromError(thrown: unknown): State {
    return { error: { thrown } };
  }

  private report() {
    if (this.reported || !this.state.error) return;
    this.reported = true;
    crashStore.report({ kind: 'page', error: this.state.error.thrown });
  }

  getSnapshotBeforeUpdate() {
    this.report();
    return null;
  }

  componentDidUpdate() {}

  componentDidCatch(_error: unknown, info: ErrorInfo) {
    // Not yet, when it failed before it was ever on the page.
    this.report();
    crashStore.componentStack(info.componentStack ?? '');
  }

  render() {
    return this.state.error ? null : this.props.children;
  }
}
