import test from 'node:test';
import assert from 'node:assert/strict';
import { getWebRtcEncodingProfile } from './webrtcBridge.ts';

test('getWebRtcEncodingProfile preserves 16:10 Galaxy Tab S7+ aspect ratio across all modes', () => {
  const modes = ['balanced', 'smooth', 'low_bandwidth', 'high_quality'] as const;
  const targetRatio = 2800 / 1752; // ~1.598
  for (const mode of modes) {
    const profile = getWebRtcEncodingProfile(mode);
    const ratio = profile.width / profile.height;
    assert.ok(
      Math.abs(ratio - targetRatio) < 0.01,
      `Mode ${mode} ratio ${ratio} drifted from 16:10 (${targetRatio})`
    );
    assert.ok(profile.fps >= 12 && profile.fps <= 30);
    assert.ok(profile.bitrateKbps >= 1000);
  }
});
