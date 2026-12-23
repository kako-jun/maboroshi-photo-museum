import { describe, expect, it } from "vitest";
import {
  applyBlackWhiteStretch,
  applyGrayWorldWhiteBalance,
  recoverFade,
} from "./fade-recovery.ts";

/** [r,g,b,a] の列から RGBA 配列を作る。 */
function pixels(...rgba: Array<[number, number, number, number]>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length * 4);
  rgba.forEach(([r, g, b, a], i) => {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a;
  });
  return out;
}

function channelMeans(data: Uint8ClampedArray): [number, number, number] {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    count += 1;
    sumR += data[i] as number;
    sumG += data[i + 1] as number;
    sumB += data[i + 2] as number;
  }
  return [sumR / count, sumG / count, sumB / count];
}

describe("applyGrayWorldWhiteBalance（色かぶり除去）", () => {
  it("黄色かぶりした合成画像は、チャンネル平均が揃う方向へ動く", () => {
    // 本来は中立グレイ階調の被写体が、黄ばんで（R・G が高く B が低い）写った想定。
    const cast = pixels(
      [200, 170, 90, 255],
      [160, 136, 72, 255],
      [120, 102, 54, 255],
      [80, 68, 36, 255],
    );
    const before = channelMeans(cast);
    expect(before[0]).toBeGreaterThan(before[2] + 40);

    const after = channelMeans(applyGrayWorldWhiteBalance(cast));
    // グレイ世界仮説どおり、補正後の平均は三チャンネルでほぼ一致する。
    expect(Math.abs(after[0] - after[1])).toBeLessThanOrEqual(2);
    expect(Math.abs(after[1] - after[2])).toBeLessThanOrEqual(2);
    expect(Math.abs(after[0] - after[2])).toBeLessThanOrEqual(2);
  });

  it("入力配列を変更しない", () => {
    const input = pixels([200, 170, 90, 255], [80, 68, 36, 255]);
    const snapshot = new Uint8ClampedArray(input);
    const out = applyGrayWorldWhiteBalance(input);
    expect(out).not.toBe(input);
    expect(input).toEqual(snapshot);
  });

  it("アルファは変更しない", () => {
    const input = pixels([200, 170, 90, 128], [80, 68, 36, 64]);
    const out = applyGrayWorldWhiteBalance(input);
    expect(out[3]).toBe(128);
    expect(out[7]).toBe(64);
  });

  it("単色画像では壊れない（そのまま返す）", () => {
    const input = pixels([255, 0, 0, 255], [255, 0, 0, 255]);
    const out = applyGrayWorldWhiteBalance(input);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it("全透明・空配列でも壊れない", () => {
    const transparent = pixels([10, 20, 30, 0], [200, 100, 50, 0]);
    expect(applyGrayWorldWhiteBalance(transparent)).toEqual(transparent);
    expect(applyGrayWorldWhiteBalance(new Uint8ClampedArray(0))).toHaveLength(0);
  });
});

describe("applyBlackWhiteStretch（コントラスト回復）", () => {
  it("狭い値域が 0〜255 へ引き伸ばされる", () => {
    const faded = pixels([60, 70, 80, 255], [110, 120, 130, 255], [160, 170, 180, 255]);
    const out = applyBlackWhiteStretch(faded);
    const values: number[] = [];
    for (let i = 0; i < out.length; i += 4) {
      values.push(out[i] as number, out[i + 1] as number, out[i + 2] as number);
    }
    expect(Math.min(...values)).toBe(0);
    expect(Math.max(...values)).toBe(255);
  });

  it("単色画像は伸張せずそのまま返す", () => {
    const input = pixels([100, 100, 100, 255], [100, 100, 100, 255]);
    expect(applyBlackWhiteStretch(input)).toEqual(input);
  });

  it("入力不変・アルファ無変更", () => {
    const input = pixels([60, 70, 80, 200], [160, 170, 180, 90]);
    const snapshot = new Uint8ClampedArray(input);
    const out = applyBlackWhiteStretch(input);
    expect(input).toEqual(snapshot);
    expect(out[3]).toBe(200);
    expect(out[7]).toBe(90);
  });
});

describe("recoverFade（WB → 伸張の合成）", () => {
  it("褪せて黄ばんだ画像で、かぶりが取れ値域も広がる", () => {
    const faded = pixels(
      [170, 145, 80, 255],
      [140, 120, 66, 255],
      [110, 94, 52, 255],
      [85, 72, 40, 255],
    );
    const out = recoverFade(faded);
    const means = channelMeans(out);
    // 伸張後もチャンネル平均の偏りは元より小さい。
    const before = channelMeans(faded);
    expect(Math.abs(means[0] - means[2])).toBeLessThan(Math.abs(before[0] - before[2]));
    const values: number[] = [];
    for (let i = 0; i < out.length; i += 4) {
      values.push(out[i] as number, out[i + 1] as number, out[i + 2] as number);
    }
    expect(Math.min(...values)).toBe(0);
    expect(Math.max(...values)).toBe(255);
  });

  it("退化入力（単色グレイ・全透明）でも壊れず、入力も変更しない", () => {
    const solid = pixels([60, 60, 60, 255], [60, 60, 60, 255]);
    const snapshot = new Uint8ClampedArray(solid);
    expect(recoverFade(solid)).toEqual(solid);
    expect(solid).toEqual(snapshot);

    const transparent = pixels([0, 0, 0, 0]);
    expect(recoverFade(transparent)).toEqual(transparent);
  });
});
