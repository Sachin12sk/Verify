import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  shouldBlockDoubleTapZoom,
  shouldBlockMultiTouch,
  shouldInstallTouchZoomGuard,
} from '../src/services/touchZoomGuard';

test('only installs touch zoom guard on native Capacitor platforms, never on websites', () => {
  assert.equal(shouldInstallTouchZoomGuard(false), false);
  assert.equal(shouldInstallTouchZoomGuard(true), true);
});

function makeMockElement(opts: {
  tagName?: string;
  isContentEditable?: boolean;
  matchesSelectors?: string[];
}): EventTarget {
  const selectors = new Set(opts.matchesSelectors ?? []);
  return {
    tagName: opts.tagName ?? 'DIV',
    isContentEditable: Boolean(opts.isContentEditable),
    closest(selector: string) {
      for (const s of selectors) {
        if (selector.includes(s)) return {};
      }
      return null;
    },
  } as unknown as EventTarget;
}

test('allows single-finger touch gestures on all screens', () => {
  const card = makeMockElement({ tagName: 'DIV' });
  assert.equal(shouldBlockMultiTouch(1, card), false);
  assert.equal(shouldBlockMultiTouch(0, card), false);
});

test('blocks two-finger pinch zoom on regular UI screens', () => {
  const card = makeMockElement({ tagName: 'DIV' });
  const btn = makeMockElement({ tagName: 'BUTTON', matchesSelectors: ['button'] });
  const img = makeMockElement({ tagName: 'IMG' });
  assert.equal(shouldBlockMultiTouch(2, card), true);
  assert.equal(shouldBlockMultiTouch(2, btn), true);
  assert.equal(shouldBlockMultiTouch(2, img), true);
  assert.equal(shouldBlockMultiTouch(3, card), true);
});

test('allows pinch zoom inside live delivery tracking map exemption zone', () => {
  const mapEl = makeMockElement({
    tagName: 'DIV',
    matchesSelectors: ['[data-allow-pinch-zoom="true"]'],
  });
  assert.equal(shouldBlockMultiTouch(2, mapEl), false);
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 180,
      distancePx: 6,
      target: mapEl,
    }),
    false
  );
});

test('blocks accidental double-tap zoom on non-interactive UI while sparing buttons and inputs', () => {
  const plainDiv = makeMockElement({ tagName: 'DIV' });
  const btn = makeMockElement({ tagName: 'BUTTON', matchesSelectors: ['button'] });
  const link = makeMockElement({ tagName: 'A', matchesSelectors: ['a'] });
  const input = makeMockElement({ tagName: 'INPUT', matchesSelectors: ['input'] });
  const editable = makeMockElement({ tagName: 'DIV', isContentEditable: true });

  // Rapid double-tap on plain UI div -> blocked
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 200,
      distancePx: 8,
      target: plainDiv,
    }),
    true
  );

  // Slow second tap -> allowed
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 450,
      distancePx: 8,
      target: plainDiv,
    }),
    false
  );

  // Taps far apart -> allowed
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 180,
      distancePx: 90,
      target: plainDiv,
    }),
    false
  );

  // Interactive controls & editable inputs -> never suppressed
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 160,
      distancePx: 4,
      target: btn,
    }),
    false
  );
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 160,
      distancePx: 4,
      target: link,
    }),
    false
  );
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 160,
      distancePx: 4,
      target: input,
    }),
    false
  );
  assert.equal(
    shouldBlockDoubleTapZoom({
      elapsedMs: 160,
      distancePx: 4,
      target: editable,
    }),
    false
  );
});
