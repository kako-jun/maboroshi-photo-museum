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

  it("ゲインは上限 2 にクランプされる", () => {
    // 平均 (10, 200, 200): グレイは約136.7 で、R の生ゲインは約13.7。
    // クランプが無ければ R は約137 になるが、上限 2 で 10×2=20 に止まる。
    const input = pixels([10, 200, 200, 255], [10, 200, 200, 255]);
    const out = applyGrayWorldWhiteBalance(input);
    expect(out[0]).toBe(20);
    expect(out[4]).toBe(20);
  });

  it("ゲインは下限 0.5 にクランプされる", () => {
    // 平均 (200, 20, 20): グレイは 80 で、R の生ゲインは 0.4。
    // クランプが無ければ R は 80 になるが、下限 0.5 で 200×0.5=100 に止まる。
    const input = pixels([200, 20, 20, 255], [200, 20, 20, 255]);
    const out = applyGrayWorldWhiteBalance(input);
    expect(out[0]).toBe(100);
    expect(out[4]).toBe(100);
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

  it("外れ値ピクセルがあっても伸張が効く（パーセンタイル基準）", () => {
    // 1000ピクセルの大半は 100〜150 の狭い値域で、外れ値として 0 と 255 が
    // 4個ずつ混ざる。最小・最大基準では外れ値に引っ張られて伸張できないが、
    // 0.5%／99.5% 基準では黒点100・白点150 になり、本体の値域が広がる。
    const list: Array<[number, number, number, number]> = [];
    for (let i = 0; i < 992; i += 1) {
      const v = 100 + (i % 51);
      list.push([v, v, v, 255]);
    }
    for (let i = 0; i < 4; i += 1) list.push([0, 0, 0, 255]);
    for (let i = 0; i < 4; i += 1) list.push([255, 255, 255, 255]);
    const out = applyBlackWhiteStretch(pixels(...list));
    // 値100 のピクセル（先頭）は黒点ちょうどで 0 になる。
    expect(out[0]).toBe(0);
    // 値150 のピクセル（i=50）は白点ちょうどで 255 になる。
    expect(out[50 * 4]).toBe(255);
    // 中間値125（i=25）はほぼ中間へ伸びる。
    const mid = out[25 * 4] as number;
    expect(mid).toBeGreaterThan(115);
    expect(mid).toBeLessThan(140);
  });

  it("値域が十分広い写真は伸張しない（色を大きく動かさない）", () => {
    // 10〜245 を一様に含む写真。パーセンタイル値域は 233 で閾値（192）より
    // 広いため、最小値・最大値基準なら 0／255 へ寄せてしまうところを、
    // 抑制が効いて入力のまま返る。
    const list: Array<[number, number, number, number]> = [];
    for (let v = 10; v <= 245; v += 1) list.push([v, v, v, 255]);
    const input = pixels(...list);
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
