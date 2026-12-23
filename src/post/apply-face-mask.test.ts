import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FaceRect } from "../revive/face-mask.ts";
import { applyFaceMaskToFile, probeImageFile } from "./apply-face-mask.ts";
import { detectFaces } from "./detect-faces.ts";
import {
  canvasToJpegFile,
  cappedSize,
  createCanvas,
  loadImageSource,
} from "./image-source.ts";

// 検出そのものの正しさは detect-faces.test.ts の責務。ここでは空で固定する。
vi.mock("./detect-faces.ts", () => ({
  detectFaces: vi.fn(async () => []),
}));

// image-source は cappedSize だけ実物を使い、ブラウザ都合の3関数
// （デコード・Canvas 生成・JPEG 化）を差し替える。このテストの目的は
// 「probe と apply が同じ cappedSize を共用し、処理後寸法が一致する」
// ことの固定であり、cappedSize までモックにすると意味が無くなる。
vi.mock("./image-source.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./image-source.ts")>();
  return {
    ...actual,
    loadImageSource: vi.fn(),
    createCanvas: vi.fn(),
    canvasToJpegFile: vi.fn(),
  };
});

const loadMock = vi.mocked(loadImageSource);
const createCanvasMock = vi.mocked(createCanvas);
const toJpegMock = vi.mocked(canvasToJpegFile);
const detectMock = vi.mocked(detectFaces);

type SourceSize = Awaited<ReturnType<typeof loadImageSource>>;

/** createCanvas に渡された寸法の履歴（probe と apply の呼び出し順）。 */
const canvasSizes: Array<{ width: number; height: number }> = [];

function stubSource(width: number, height: number) {
  loadMock.mockResolvedValue({ width, height } as unknown as SourceSize);
}

function stubCanvas() {
  createCanvasMock.mockImplementation((width: number, height: number) => {
    canvasSizes.push({ width, height });
    const canvas = { width, height } as unknown as HTMLCanvasElement;
    const ctx = {
      drawImage: vi.fn(),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    return { canvas, ctx };
  });
}

function stubToJpeg() {
  // 出力ファイル名に Canvas の寸法を埋め、適用先の寸法を外から読めるようにする。
  toJpegMock.mockImplementation(async (canvas: HTMLCanvasElement) =>
    new File([new Uint8Array([1])], `${canvas.width}x${canvas.height}.jpg`, {
      type: "image/jpeg",
    }),
  );
}

describe("apply-face-mask: probe と apply の寸法一致", () => {
  beforeEach(() => {
    canvasSizes.length = 0;
    loadMock.mockReset();
    createCanvasMock.mockReset();
    toJpegMock.mockReset();
    detectMock.mockReset();
    detectMock.mockResolvedValue([]);
    stubCanvas();
    stubToJpeg();
  });

  it("長辺上限を超える画像では、probe の寸法と apply の Canvas 寸法がどちらも cappedSize と一致する", async () => {
    stubSource(2880, 1620);
    const file = new File([new Uint8Array([1])], "big.jpg", { type: "image/jpeg" });

    const probe = await probeImageFile(file);
    expect({ width: probe.width, height: probe.height }).toEqual(cappedSize(2880, 1620));

    const rect: FaceRect = { x: 0, y: 0, width: 100, height: 100 };
    const masked = await applyFaceMaskToFile(file, [rect]);

    // probe と apply で作られた Canvas は同じ寸法（矩形の座標系が一致する）。
    expect(canvasSizes).toEqual([
      { width: probe.width, height: probe.height },
      { width: probe.width, height: probe.height },
    ]);
    expect(masked.name).toBe(`${probe.width}x${probe.height}.jpg`);
  });

  it("上限以下の画像では縮小されず、probe と apply の寸法が元の寸法と一致する", async () => {
    stubSource(800, 600);
    const file = new File([new Uint8Array([1])], "small.jpg", { type: "image/jpeg" });

    const probe = await probeImageFile(file);
    expect({ width: probe.width, height: probe.height }).toEqual({ width: 800, height: 600 });

    const rect: FaceRect = { x: 10, y: 10, width: 50, height: 60 };
    const masked = await applyFaceMaskToFile(file, [rect]);

    expect(canvasSizes).toEqual([
      { width: 800, height: 600 },
      { width: 800, height: 600 },
    ]);
    expect(masked.name).toBe("800x600.jpg");
  });

  it("縦長の画像でも probe と apply の寸法が cappedSize と一致する", async () => {
    stubSource(1200, 3000);
    const file = new File([new Uint8Array([1])], "tall.jpg", { type: "image/jpeg" });

    const probe = await probeImageFile(file);
    expect({ width: probe.width, height: probe.height }).toEqual(cappedSize(1200, 3000));

    const rect: FaceRect = { x: 0, y: 0, width: 100, height: 100 };
    await applyFaceMaskToFile(file, [rect]);

    expect(canvasSizes).toEqual([
      { width: probe.width, height: probe.height },
      { width: probe.width, height: probe.height },
    ]);
  });
});
