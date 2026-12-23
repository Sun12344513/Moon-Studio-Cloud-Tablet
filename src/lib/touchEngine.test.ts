import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GALAXY_TAB_S7_PLUS,
  TouchPointerTracker,
  computeAspectFittedRect,
  mapClientPointToAndroid,
} from './touchEngine.ts';

test('computeAspectFittedRect preserves 16:10 Galaxy Tab S7+ aspect ratio', () => {
  const fitted = computeAspectFittedRect(1000, 800, 2800, 1752, 'fit');
  assert.equal(fitted.width, 1000);
  assert.equal(fitted.height, Math.round(1000 / (2800 / 1752)));

  const tallContainer = computeAspectFittedRect(1200, 500, 2800, 1752, 'fit');
  assert.equal(tallContainer.height, 500);
  assert.equal(tallContainer.width, Math.round(500 * (2800 / 1752)));

  const original = computeAspectFittedRect(800, 600, 2800, 1752, 'original');
  assert.equal(original.width, 2800);
  assert.equal(original.height, 1752);
  assert.equal(original.scale, 1);
});

test('mapClientPointToAndroid translates viewport coordinates to exact Android pixels and clamps bounds', () => {
  const rect = { left: 100, top: 50, width: 1400, height: 876 };
  const center = mapClientPointToAndroid(800, 488, rect, GALAXY_TAB_S7_PLUS.displayWidth, GALAXY_TAB_S7_PLUS.displayHeight);
  assert.equal(center.x, 1400);
  assert.equal(center.y, 876);

  const clamped = mapClientPointToAndroid(-50, 9999, rect, 2800, 1752);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 1752);
});

test('TouchPointerTracker handles multi-touch, pinch scale, pause, and emergency cancelAllTouches', () => {
  const tracker = new TouchPointerTracker(10);

  const down1 = tracker.pointerDown(1, 'touch', { x: 400, y: 400, normalizedX: 0.2, normalizedY: 0.2 }, 1000);
  assert.equal(down1?.activePointersCount, 1);

  const down2 = tracker.pointerDown(2, 'touch', { x: 600, y: 400, normalizedX: 0.4, normalizedY: 0.2 }, 1020);
  assert.equal(down2?.activePointersCount, 2);
  assert.equal(down2?.gesture, 'multi_touch');

  // Spread fingers apart from distance 200 to 400 => pinchScale = 2
  const move2 = tracker.pointerMove(2, { x: 800, y: 400, normalizedX: 0.6, normalizedY: 0.2 }, 1050);
  assert.equal(move2?.gesture, 'pinch');
  assert.equal(move2?.pinchScale, 2);

  // Emergency cancel all releases every active pointer immediately
  const cancelled = tracker.cancelAllTouches();
  assert.equal(tracker.getActiveCount(), 0);
  assert.equal(cancelled.filter((e) => e.type === 'cancel').length, 2);
  assert.equal(cancelled[cancelled.length - 1].type, 'cancel_all');

  // Stop input blocks new touches until resumed
  tracker.stopInput();
  assert.equal(tracker.isPaused(), true);
  assert.equal(tracker.pointerDown(3, 'touch', { x: 100, y: 100, normalizedX: 0.1, normalizedY: 0.1 }, 2000), null);

  tracker.resumeInput();
  assert.equal(tracker.isPaused(), false);
  const resumedDown = tracker.pointerDown(3, 'touch', { x: 100, y: 100, normalizedX: 0.1, normalizedY: 0.1 }, 2100);
  assert.equal(resumedDown?.activePointersCount, 1);
});
