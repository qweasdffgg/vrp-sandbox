/**
 * 数值与差值格式化工具：统一归零浮点误差与符号拼接，避免 `-0.0` 或 `--0.0km` 等脏字符串。
 */

export function normalizeZero(val: number, epsilon = 1e-6): number {
  if (!Number.isFinite(val)) return 0;
  return Math.abs(val) < epsilon ? 0 : val;
}

/**
 * 格式化带正负号的差值（如 +1.2%、-0.8%、0.0%），杜绝 `-0.0` 与双负号。
 */
export function formatSignedDelta(
  val: number,
  digits = 1,
  unit = '',
): string {
  const clean = normalizeZero(val);
  if (clean === 0) {
    return `${(0).toFixed(digits)}${unit}`;
  }
  const absStr = Math.abs(clean).toFixed(digits);
  if (Number(absStr) === 0) {
    return `${(0).toFixed(digits)}${unit}`;
  }
  return clean > 0 ? `+${absStr}${unit}` : `-${absStr}${unit}`;
}

/**
 * 格式化优化方案相对基准的节省里程差值（distanceSaved = baseline - optimized）。
 * 正值表示缩短里程（-X.X km），负值表示增加里程（+X.X km），零值显示 `0.0 km`。
 */
export function formatDistanceSavedDelta(
  distanceSaved: number,
  digits = 1,
): string {
  const clean = normalizeZero(distanceSaved);
  const absStr = Math.abs(clean).toFixed(digits);
  if (clean === 0 || Number(absStr) === 0) {
    return `${(0).toFixed(digits)} km`;
  }
  return clean > 0 ? `-${absStr} km` : `+${absStr} km`;
}

export interface LocalSearchDisplaySummary {
  isZero: boolean;
  isImproved: boolean;
  primaryText: string;
  secondaryText: string;
}

/**
 * 格式化局部搜索较 CW 初始解的里程降幅，避免双负号与无改进时的歧义负号。
 */
export function formatLocalSearchSummary(stats: {
  distanceSaved: number;
  distanceSavedPercent: number;
}): LocalSearchDisplaySummary {
  const saved = normalizeZero(stats.distanceSaved);
  const pct = normalizeZero(stats.distanceSavedPercent);

  if (Math.abs(saved) < 1e-4 && Math.abs(pct) < 1e-4) {
    return {
      isZero: true,
      isImproved: false,
      primaryText: '0.00%（初始解已局部收敛）',
      secondaryText: '',
    };
  }

  const absPctStr = Math.abs(pct).toFixed(2);
  const absSavedStr = Math.abs(saved).toFixed(1);
  if (Number(absPctStr) === 0 && Number(absSavedStr) === 0) {
    return {
      isZero: true,
      isImproved: false,
      primaryText: '0.00%（初始解已局部收敛）',
      secondaryText: '',
    };
  }

  if (saved > 0) {
    return {
      isZero: false,
      isImproved: true,
      primaryText: `-${absPctStr}%`,
      secondaryText: `(-${absSavedStr}km)`,
    };
  }

  return {
    isZero: false,
    isImproved: false,
    primaryText: `+${absPctStr}%`,
    secondaryText: `(+${absSavedStr}km)`,
  };
}
