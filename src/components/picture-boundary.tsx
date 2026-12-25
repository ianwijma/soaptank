'use client';
import {
  cloneElement,
  Component,
  Fragment,
  useEffect,
  useRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { PICTURE_PAUSE_MS, PICTURE_TRIES } from './photoreal-pictures';
import { livePictures } from './photoreal-pictures-live';

/** The shared picture maker is let go and made again. */
export const remakePictures = () => livePictures.block()();

interface Props {
  children: ReactNode;
  /** The box while the picture is tried again: its loader. */
  fallback: ReactNode;
  /** The box once the tries are used up: no loader. It takes a `ref`. */
  spent: ReactElement<{ ref?: Ref<HTMLElement> }>;
}

/**
 * A tank picture or part icon that fails stays a box with its loader (photoreal-only spec, section
 * 4b): the maker is made again, the picture is tried again and the game goes on. It never opens the
 * crash pop-up. It is tried as often as the maker tries a failing picture, with its growing pauses;
 * then the box stands without a loader until it comes back into view (or its screen opens again).
 */
export class PictureBoundary extends Component<Props, { failed: boolean; tries: number }> {
  state = { failed: false, tries: 0 };
  private timer?: ReturnType<typeof setTimeout>;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('a tank picture could not be drawn', error);
    if (this.spent) return;
    this.timer = setTimeout(
      () => {
        remakePictures();
        this.setState(({ tries }) => ({ failed: false, tries: tries + 1 }));
      },
      PICTURE_PAUSE_MS * 2 ** this.state.tries,
    );
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  private get spent() {
    return this.state.tries >= PICTURE_TRIES - 1;
  }

  private back = () => this.setState({ failed: false, tries: 0 });

  render() {
    if (!this.state.failed)
      return <Fragment key={this.state.tries}>{this.props.children}</Fragment>;
    return this.spent ? <Spent onBack={this.back}>{this.props.spent}</Spent> : this.props.fallback;
  }
}

/** Calls `onBack` when its box comes into view again after being out of it. */
function Spent({ children, onBack }: { children: Props['spent']; onBack: () => void }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    let left = false;
    const watch = new IntersectionObserver((seen) => {
      if (!seen[seen.length - 1]!.isIntersecting) left = true;
      else if (left) onBack();
    });
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  return cloneElement(children, { ref: box });
}
