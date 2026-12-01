import { describe, expect, it } from 'vitest';
import {
  formatDistanceSavedDelta,
  formatLocalSearchSummary,
  formatSignedDelta,
  normalizeZero,
} from '../format';

describe('format utils (P0-1)', () => {
  it('normalizes -0, sub-epsilon negatives, and non-finite values to +0', () => {
    expect(Object.is(normalizeZero(-0), 0)).toBe(true);
    expect(Object.is(normalizeZero(-1e-7), 0)).toBe(true);
    expect(Object.is(normalizeZero(1e-7), 0)).toBe(true);
    expect(Object.is(normalizeZero(Number.NaN), 0)).toBe(true);
    expect(Object.is(normalizeZero(Number.POSITIVE_INFINITY), 0)).toBe(true);
    expect(normalizeZero(-0.05)).toBe(-0.05);
  });

  it('formats signed deltas without -0.0 or double minus', () => {
    expect(formatSignedDelta(-0, 1, '%')).toBe('0.0%');
    expect(formatSignedDelta(-0.0001, 1, '%')).toBe('0.0%');
    expect(formatSignedDelta(0, 1, '%')).toBe('0.0%');
    expect(formatSignedDelta(2.34, 1, '%')).toBe('+2.3%');
    expect(formatSignedDelta(-2.34, 1, '%')).toBe('-2.3%');
  });

  it('formats saved distance delta cleanly for zero, savings, and regressions', () => {
    expect(formatDistanceSavedDelta(0)).toBe('0.0 km');
    expect(formatDistanceSavedDelta(-0)).toBe('0.0 km');
    expect(formatDistanceSavedDelta(-1e-7)).toBe('0.0 km');
    expect(formatDistanceSavedDelta(47.24)).toBe('-47.2 km');
    expect(formatDistanceSavedDelta(-3.6)).toBe('+3.6 km');
  });

  it('formats local search summary with convergence message at zero and never produces double minus', () => {
    const zeroCase = formatLocalSearchSummary({
      distanceSaved: -0,
      distanceSavedPercent: -1e-8,
    });
    expect(zeroCase.isZero).toBe(true);
    expect(zeroCase.primaryText).toBe('0.00%（初始解已局部收敛）');
    expect(zeroCase.secondaryText).toBe('');

    const negEpsCase = formatLocalSearchSummary({
      distanceSaved: -0.00001,
      distanceSavedPercent: -0.00001,
    });
    expect(negEpsCase.isZero).toBe(true);
    expect(negEpsCase.primaryText).not.toContain('--');
    expect(negEpsCase.secondaryText).not.toContain('--');

    const improved = formatLocalSearchSummary({
      distanceSaved: 3.12,
      distanceSavedPercent: 0.812,
    });
    expect(improved.isZero).toBe(false);
    expect(improved.isImproved).toBe(true);
    expect(improved.primaryText).toBe('-0.81%');
    expect(improved.secondaryText).toBe('(-3.1km)');

    const worse = formatLocalSearchSummary({
      distanceSaved: -1.4,
      distanceSavedPercent: -0.45,
    });
    expect(worse.isZero).toBe(false);
    expect(worse.isImproved).toBe(false);
    expect(worse.primaryText).toBe('+0.45%');
    expect(worse.secondaryText).toBe('(+1.4km)');
  });
});
