import { describe, expect, it } from "vitest";
import {
  applyFaceMask,
  clipRectToImage,
  mosaicBlockSizeForRect,
  type FaceRect,
} from "./face-mask.ts";

/**
 * 幅×高さの画像を作る。fill は (x, y) → [r,g,b,a]。
 * 既定は座標が分かるグラデーション（r = x*40, g = y*40）。
 */
function image(
  width: number,
  height: number,
  fill?: (x: number, y: number) => [number, number, number, number],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const [r, g, b, a] = fill?.(x, y) ?? [x * 40, y * 40, 100, 255];
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    }
  }
  return out;
}

function pixelAt(data: Uint8ClampedArray, width: number, x: number, y: number): number[] {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]] as number[];
}

describe("mosaicBlockSizeForRect（顔の大きさに対する既定ブロック）", () => {
  it("短辺の約1/8になり、下限4・上限48でクランプされる", () => {
    expect(mosaicBlockSizeForRect({ x: 0, y: 0, width: 160, height: 200 })).toBe(20);
    expect(mosaicBlockSizeForRect({ x: 0, y: 0, width: 16, height: 16 })).toBe(4);
    expect(mosaicBlockSizeForRect({ x: 0, y: 0, width: 800, height: 800 })).toBe(48);
  });
});

describe("clipRectToImage", () => {
  it("はみ出しを画像範囲に切り取り、完全に外なら null", () => {
    expect(clipRectToImage({ x: -2, y: 1, width: 5, height: 2 }, 4, 4)).toEqual({
      x: 0,
      y: 1,
      width: 3,
      height: 2,
    });
    expect(clipRectToImage({ x: 10, y: 0, width: 3, height: 3 }, 4, 4)).toBeNull();
    expect(clipRectToImage({ x: 0, y: 0, width: 0, height: 3 }, 4, 4)).toBeNull();
  });
});

describe("applyFaceMask（モザイク適用）", () => {
  it("矩形内はブロック平均に潰れ、矩形外は無変更", () => {
    // 4x2 画像、左半分（x=0,1）が矩形。blockSize=2 なら左半分全体が1ブロック。
    const data = image(4, 2);
    const out = applyFaceMask(data, 4, 2, [{ x: 0, y: 0, width: 2, height: 2 }], 2);
    // 左半分の平均: r=(0+40+0+40)/4=20, g=(0+0+40+40)/4=20, b=100。
    expect(pixelAt(out, 4, 0, 0)).toEqual([20, 20, 100, 255]);
    expect(pixelAt(out, 4, 1, 1)).toEqual([20, 20, 100, 255]);
    // 右半分は元のまま。
    expect(pixelAt(out, 4, 2, 0)).toEqual([80, 0, 100, 255]);
    expect(pixelAt(out, 4, 3, 1)).toEqual([120, 40, 100, 255]);
  });

  it("入力配列を変更せず、新しい配列を返す", () => {
    const data = image(4, 4);
    const snapshot = new Uint8ClampedArray(data);
    const out = applyFaceMask(data, 4, 4, [{ x: 0, y: 0, width: 4, height: 4 }], 2);
    expect(out).not.toBe(data);
    expect(data).toEqual(snapshot);
  });

  it("複数矩形をすべて適用する", () => {
    const data = image(4, 1, (x) => [x * 60, 0, 0, 255]);
    const out = applyFaceMask(
      data,
      4,
      1,
      [
        { x: 0, y: 0, width: 1, height: 1 },
        { x: 3, y: 0, width: 1, height: 1 },
      ],
      1,
    );
    // blockSize=1 では各ピクセルが自分の値の平均＝見た目は同じだが、
    // 2ピクセル幅の矩形では平均化が起きることを別途確認する。
    expect(pixelAt(out, 4, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(out, 4, 3, 0)).toEqual([180, 0, 0, 255]);

    const out2 = applyFaceMask(
      data,
      4,
      1,
      [
        { x: 0, y: 0, width: 2, height: 1 },
        { x: 2, y: 0, width: 2, height: 1 },
      ],
      2,
    );
    expect(pixelAt(out2, 4, 0, 0)).toEqual([30, 0, 0, 255]);
    expect(pixelAt(out2, 4, 1, 0)).toEqual([30, 0, 0, 255]);
    expect(pixelAt(out2, 4, 2, 0)).toEqual([150, 0, 0, 255]);
    expect(pixelAt(out2, 4, 3, 0)).toEqual([150, 0, 0, 255]);
  });

  it("画像端をはみ出す矩形はクリップして適用する", () => {
    const data = image(4, 2);
    // 右端と下端をはみ出す矩形。実効範囲は x=3, y=1 の1ピクセルだけ。
    const out = applyFaceMask(data, 4, 2, [{ x: 3, y: 1, width: 10, height: 10 }], 4);
    expect(pixelAt(out, 4, 3, 1)).toEqual([120, 40, 100, 255]);
    // 範囲外（左上）は無変更。
    expect(pixelAt(out, 4, 0, 0)).toEqual([0, 0, 100, 255]);
    // 左上にはみ出す矩形も、内側だけ適用される。
    const out2 = applyFaceMask(data, 4, 2, [{ x: -2, y: -1, width: 4, height: 3 }], 2);
    // 実効範囲 x=0..1, y=0..1 が1ブロックになり平均 [20,20,100]。
    expect(pixelAt(out2, 4, 0, 0)).toEqual([20, 20, 100, 255]);
    expect(pixelAt(out2, 4, 1, 1)).toEqual([20, 20, 100, 255]);
    expect(pixelAt(out2, 4, 2, 0)).toEqual([80, 0, 100, 255]);
  });

  it("矩形が無い・全て画像の外なら無変更のコピーを返す", () => {
    const data = image(2, 2);
    const none = applyFaceMask(data, 2, 2, []);
    expect(none).not.toBe(data);
    expect(none).toEqual(data);
    const outside: FaceRect[] = [{ x: 5, y: 5, width: 3, height: 3 }];
    expect(applyFaceMask(data, 2, 2, outside)).toEqual(data);
  });

  it("アルファは変更せず、完全透明ピクセルは平均に数えない", () => {
    // 2x1: 左は不透明の赤、右は透明（RGB は不定値 200,200,200）。
    const data = image(2, 1, (x) =>
      x === 0 ? [100, 0, 0, 255] : [200, 200, 200, 0],
    );
    const out = applyFaceMask(data, 2, 1, [{ x: 0, y: 0, width: 2, height: 1 }], 2);
    // 平均は不透明ピクセルだけから取るので、左は [100,0,0] のまま。
    expect(pixelAt(out, 2, 0, 0)).toEqual([100, 0, 0, 255]);
    // 透明ピクセルは値もアルファもそのまま。
    expect(pixelAt(out, 2, 1, 0)).toEqual([200, 200, 200, 0]);
  });

  it("半透明ピクセルのアルファは保たれる", () => {
    const data = image(2, 1, () => [80, 40, 20, 128]);
    const out = applyFaceMask(data, 2, 1, [{ x: 0, y: 0, width: 2, height: 1 }], 2);
    expect(pixelAt(out, 2, 0, 0)).toEqual([80, 40, 20, 128]);
    expect(pixelAt(out, 2, 1, 0)).toEqual([80, 40, 20, 128]);
  });

  it("重なった矩形でも平均は元の入力から取る（二重に荒れない）", () => {
    const data = image(2, 1, (x) => [x * 100, 0, 0, 255]);
    const rect: FaceRect = { x: 0, y: 0, width: 2, height: 1 };
    const once = applyFaceMask(data, 2, 1, [rect], 2);
    const twice = applyFaceMask(data, 2, 1, [rect, rect], 2);
    expect(twice).toEqual(once);
    expect(pixelAt(twice, 2, 0, 0)).toEqual([50, 0, 0, 255]);
  });

  it("既定ブロックサイズ（矩形依存）でも適用できる", () => {
    const data = image(16, 16);
    const out = applyFaceMask(data, 16, 16, [{ x: 0, y: 0, width: 16, height: 16 }]);
    // ブロック内は単色化する: 同じブロックの2点が一致する。
    expect(pixelAt(out, 16, 0, 0)).toEqual(pixelAt(out, 16, 1, 0));
    // 矩形の外側の行（y=15 は矩形内なので）…矩形は全面なので元と異なる点がある。
    expect(out).not.toEqual(data);
  });
});
