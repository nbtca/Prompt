import { describe, it, expect, afterEach } from 'vitest';
import { deriveMotion, getCapabilities, resetCapabilities } from './capabilities.js';

describe('deriveMotion', () => {
  const base = { isTTY: true, color: true, env: {} };
  it('is full in a color terminal', () => {
    expect(deriveMotion(base)).toBe('full');
  });
  it('is none without a TTY, in CI, on a dumb terminal, or without color', () => {
    expect(deriveMotion({ ...base, isTTY: false })).toBe('none');
    expect(deriveMotion({ ...base, env: { CI: '1' } })).toBe('none');
    expect(deriveMotion({ ...base, env: { TERM: 'dumb' } })).toBe('none');
    expect(deriveMotion({ ...base, color: false })).toBe('none');
  });
  it('follows NBTCA_MOTION, and NBTCA_NO_MOTION still turns it all off', () => {
    expect(deriveMotion({ ...base, env: { NBTCA_MOTION: 'basic' } })).toBe('basic');
    expect(deriveMotion({ ...base, env: { NBTCA_MOTION: 'none' } })).toBe('none');
    expect(deriveMotion({ ...base, env: { NBTCA_MOTION: 'FULL' } })).toBe('full');
    expect(deriveMotion({ ...base, env: { NBTCA_MOTION: 'fast' } })).toBe('full');
    expect(deriveMotion({ ...base, env: { NBTCA_NO_MOTION: '1', NBTCA_MOTION: 'full' } })).toBe(
      'none',
    );
  });
});

describe('getCapabilities', () => {
  afterEach(() => {
    resetCapabilities();
  });
  it('returns reducedMotion=true under vitest (non-TTY)', () => {
    expect(getCapabilities().reducedMotion).toBe(true);
    expect(getCapabilities().isTTY).toBe(false);
  });
});
