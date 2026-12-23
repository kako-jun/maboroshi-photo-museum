import { afterEach, describe, expect, it, vi } from "vitest";
import { detectFaces, isFaceDetectorAvailable } from "./detect-faces.ts";

/** detect の引数は使わないフェイク検出器を window に差し込む。 */
function installFakeDetector(
  faces: Array<{ boundingBox: { x: number; y: number; width: number; height: number } }>,
) {
  class FakeFaceDetector {
    async detect() {
      return faces;
    }
  }
  (window as unknown as { FaceDetector?: unknown }).FaceDetector = FakeFaceDetector;
}

const source = { width: 100, height: 80 } as CanvasImageSource & {
  width: number;
  height: number;
};

afterEach(() => {
  delete (window as unknown as { FaceDetector?: unknown }).FaceDetector;
});

describe("detectFaces（FaceDetector アダプタ）", () => {
  it("FaceDetector が無い環境では null を返す（検出なしと区別する）", async () => {
    expect(isFaceDetectorAvailable()).toBe(false);
    await expect(detectFaces(source)).resolves.toBeNull();
  });

  it("検出された矩形を画像範囲にクリップして返す", async () => {
    installFakeDetector([
      { boundingBox: { x: 10, y: 5, width: 20, height: 25 } },
      // 右端・下端をはみ出す矩形はクリップされる。
      { boundingBox: { x: 90, y: 70, width: 30, height: 30 } },
      // 完全に外の矩形は落ちる。
      { boundingBox: { x: 300, y: 0, width: 10, height: 10 } },
    ]);
    expect(isFaceDetectorAvailable()).toBe(true);
    await expect(detectFaces(source)).resolves.toEqual([
      { x: 10, y: 5, width: 20, height: 25 },
      { x: 90, y: 70, width: 10, height: 10 },
    ]);
  });

  it("顔が無ければ空配列（null ではない）", async () => {
    installFakeDetector([]);
    await expect(detectFaces(source)).resolves.toEqual([]);
  });

  it("検出の例外はそのまま投げる（呼び出し側で失敗として扱う）", async () => {
    class BrokenDetector {
      async detect() {
        throw new Error("検出エンジンの不調");
      }
    }
    (window as unknown as { FaceDetector?: unknown }).FaceDetector = BrokenDetector;
    await expect(detectFaces(source)).rejects.toThrow("検出エンジンの不調");
  });

  it("コンストラクタが例外を投げる環境でも isFaceDetectorAvailable は真を返す", () => {
    // 使えるかの判定は「存在するか」まで。生成の失敗は detect 側で扱う。
    vi.stubGlobal("FaceDetector", class {
      constructor() {
        throw new Error("生成不可");
      }
    });
    expect(isFaceDetectorAvailable()).toBe(true);
    vi.unstubAllGlobals();
  });
});
