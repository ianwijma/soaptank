import { describe, expect, test } from 'bun:test';
import { type EditorKey, editorKeyAction, shownStep } from '../src/game/simulation/editor-keys';

const key = (name: string, over: Partial<EditorKey> = {}): EditorKey => ({
  key: name,
  ctrl: false,
  shift: false,
  meta: false,
  alt: false,
  ...over,
});
const action = (name: string, over: Partial<EditorKey> = {}, typing = false) =>
  editorKeyAction(key(name, over), { typing });

describe('the arrows nudge by the step the modifiers give', () => {
  test('one count alone, 10 with Ctrl, 50 with Shift, 100 with both', () => {
    expect(action('ArrowRight')).toEqual({ kind: 'nudge', dx: 1, dy: 0, step: 1 });
    expect(action('ArrowLeft', { ctrl: true })).toEqual({
      kind: 'nudge',
      dx: -10,
      dy: 0,
      step: 10,
    });
    expect(action('ArrowRight', { shift: true })).toEqual({
      kind: 'nudge',
      dx: 50,
      dy: 0,
      step: 50,
    });
    expect(action('ArrowDown', { ctrl: true, shift: true })).toEqual({
      kind: 'nudge',
      dx: 0,
      dy: 100,
      step: 100,
    });
  });

  test('the up arrow is a negative y: the tank grows downward', () => {
    expect(action('ArrowUp')).toEqual({ kind: 'nudge', dx: 0, dy: -1, step: 1 });
    expect(action('ArrowDown')).toEqual({ kind: 'nudge', dx: 0, dy: 1, step: 1 });
  });

  test('with no Ctrl or Shift held the base step counts, and held keys win over it', () => {
    expect(editorKeyAction(key('ArrowRight'), { typing: false, base: 50 })).toEqual({
      kind: 'nudge',
      dx: 50,
      dy: 0,
      step: 50,
    });
    expect(editorKeyAction(key('ArrowRight', { ctrl: true }), { typing: false, base: 50 })).toEqual(
      {
        kind: 'nudge',
        dx: 10,
        dy: 0,
        step: 10,
      },
    );
  });

  test('Command with an arrow and Alt with anything are not the editor', () => {
    expect(action('ArrowRight', { meta: true })).toBeUndefined();
    expect(action('ArrowRight', { alt: true })).toBeUndefined();
    expect(action('z', { ctrl: true, alt: true })).toBeUndefined();
  });
});

describe('the shortcuts', () => {
  test('Delete, Esc, Ctrl+A', () => {
    expect(action('Delete')).toEqual({ kind: 'delete' });
    expect(action('Escape')).toEqual({ kind: 'clear' });
    expect(action('a', { ctrl: true })).toEqual({ kind: 'select-all' });
    expect(action('A', { meta: true })).toEqual({ kind: 'select-all' });
  });

  test('Ctrl+Z undoes; Ctrl+Shift+Z and Ctrl+Y redo (Command works as Ctrl)', () => {
    expect(action('z', { ctrl: true })).toEqual({ kind: 'undo' });
    expect(action('z', { meta: true })).toEqual({ kind: 'undo' });
    expect(action('Z', { ctrl: true, shift: true })).toEqual({ kind: 'redo' });
    expect(action('y', { ctrl: true })).toEqual({ kind: 'redo' });
    expect(action('y', { meta: true })).toEqual({ kind: 'redo' });
  });

  test('the letters alone and other keys are not the editor', () => {
    for (const other of ['z', 'y', 'a', 'x', 'Enter', 'Backspace', 'Tab', ' '])
      expect(action(other)).toBeUndefined();
    expect(action('x', { ctrl: true })).toBeUndefined();
    // Ctrl+Shift+A and Ctrl+Shift+Y are not select all or redo.
    expect(action('a', { ctrl: true, shift: true })).toBeUndefined();
    expect(action('y', { ctrl: true, shift: true })).toBeUndefined();
    expect(action('Delete', { ctrl: true })).toBeUndefined();
  });

  test('nothing applies while typing in a field', () => {
    for (const name of ['ArrowRight', 'Delete', 'Escape'])
      expect(action(name, {}, true)).toBeUndefined();
    expect(action('z', { ctrl: true }, true)).toBeUndefined();
    expect(action('a', { ctrl: true }, true)).toBeUndefined();
  });
});

describe('the step the pad shows', () => {
  test('the held keys, else the base step', () => {
    expect(shownStep({ ctrl: false, shift: false }, 1)).toBe(1);
    expect(shownStep({ ctrl: false, shift: false }, 50)).toBe(50);
    expect(shownStep({ ctrl: true, shift: false }, 50)).toBe(10);
    expect(shownStep({ ctrl: false, shift: true }, 1)).toBe(50);
    expect(shownStep({ ctrl: true, shift: true }, 1)).toBe(100);
  });
});
