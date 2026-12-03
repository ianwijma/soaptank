/**
 * The creator's held move button: a nudge that keeps moving the selection every frame until it
 * ends. While it is active the stats memo returns its last result (`createStatsMemo`'s `held`),
 * so a hold that never ends freezes the numbers. Anything that ends the gesture, or edits the
 * build some other way, calls `end` (a release anywhere, a cancel, a focus or visibility loss,
 * the button becoming disabled, undo, SAVE, exit, any other edit); it answers the hold that was
 * running, once, so the caller recounts and commits exactly one time.
 */
export class NudgeHold<Selection> {
  private hold: { selection: Selection; direction: number } | null = null;
  get active() {
    return this.hold !== null;
  }
  get current() {
    return this.hold;
  }
  begin(selection: Selection, direction: number) {
    this.hold = { selection, direction };
  }
  end() {
    const ended = this.hold;
    this.hold = null;
    return ended;
  }
}
