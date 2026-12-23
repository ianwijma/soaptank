'use client';
import { Component, Fragment, type ReactNode } from 'react';
import { livePictures } from './photoreal-pictures-live';

/** A broken picture is tried again this often, this long apart. */
const TRIES = 3;
const RETRY_MS = 1000;

/** The shared picture maker is let go and made again. */
export const remakePictures = () => livePictures.block()();

/**
 * A tank picture or part icon that fails stays a box with its loader (photoreal-only spec, section
 * 4b): the maker is made again, the picture is tried again and the game goes on. It never opens the
 * crash pop-up.
 */
export class PictureBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean; tries: number }
> {
  state = { failed: false, tries: 0 };
  private timer?: ReturnType<typeof setTimeout>;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('a tank picture could not be drawn', error);
    if (this.state.tries >= TRIES) return;
    this.timer = setTimeout(() => {
      remakePictures();
      this.setState(({ tries }) => ({ failed: false, tries: tries + 1 }));
    }, RETRY_MS);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  render() {
    return this.state.failed ? (
      this.props.fallback
    ) : (
      <Fragment key={this.state.tries}>{this.props.children}</Fragment>
    );
  }
}
