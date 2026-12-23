import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyFaceMaskToFile } from "./apply-face-mask.ts";
import { applyFadeRecoveryToFile } from "./apply-fade-recovery.ts";
import { preprocessImage } from "./preprocess.ts";

// Canvas 適用（apply-fade-recovery.ts / apply-face-mask.ts）はブラウザ都合の
// アダプタなので、ここでは差し替えて「フックが正しく呼ぶか」だけを見る。
// 処理そのものの正しさは src/revive/*.test.ts の責務。
vi.mock("./apply-fade-recovery.ts", () => ({
  applyFadeRecoveryToFile: vi.fn(async (file: File) => {
    return new File([await file.arrayBuffer()], "recovered.jpg", { type: "image/jpeg" });
  }),
}));

vi.mock("./apply-face-mask.ts", () => ({
  applyFaceMaskToFile: vi.fn(async (file: File) => {
    return new File([await file.arrayBuffer()], "masked.jpg", { type: "image/jpeg" });
  }),
  probeImageFile: vi.fn(async () => ({ width: 4, height: 3, faces: [] })),
}));

const fadeMock = vi.mocked(applyFadeRecoveryToFile);
const maskMock = vi.mocked(applyFaceMaskToFile);

const RECT = { x: 1, y: 1, width: 10, height: 12 };

beforeEach(() => {
  fadeMock.mockClear();
  maskMock.mockClear();
});

describe("preprocessImage（前処理フック）", () => {
  it("指定が無ければ入力ファイルをそのまま返す（無加工）", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
    await expect(preprocessImage(file)).resolves.toBe(file);
    await expect(preprocessImage(file, { fadeRecovery: false })).resolves.toBe(file);
    await expect(preprocessImage(file, { faceMaskRects: [] })).resolves.toBe(file);
    expect(fadeMock).not.toHaveBeenCalled();
    expect(maskMock).not.toHaveBeenCalled();
  });

  it("fadeRecovery: true で退色復活を適用したファイルを返す", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" });
    const result = await preprocessImage(file, { fadeRecovery: true });
    expect(fadeMock).toHaveBeenCalledTimes(1);
    expect(fadeMock).toHaveBeenCalledWith(file);
    expect(result).not.toBe(file);
    expect(result.name).toBe("recovered.jpg");
    expect(result.type).toBe("image/jpeg");
    expect(maskMock).not.toHaveBeenCalled();
  });

  it("faceMaskRects があれば顔マスクを適用したファイルを返す", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" });
    const result = await preprocessImage(file, { faceMaskRects: [RECT] });
    expect(maskMock).toHaveBeenCalledTimes(1);
    expect(maskMock).toHaveBeenCalledWith(file, [RECT]);
    expect(result.name).toBe("masked.jpg");
    expect(fadeMock).not.toHaveBeenCalled();
  });

  it("両方指定した場合は「退色復活 → 顔マスク」の順で連ねる", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" });
    const result = await preprocessImage(file, {
      fadeRecovery: true,
      faceMaskRects: [RECT],
    });
    expect(fadeMock).toHaveBeenCalledTimes(1);
    expect(maskMock).toHaveBeenCalledTimes(1);
    // マスクは退色復活の出力（recovered.jpg）に対して掛かる。
    const maskInput = maskMock.mock.calls[0]?.[0] as File;
    expect(maskInput.name).toBe("recovered.jpg");
    expect(maskMock.mock.calls[0]?.[1]).toEqual([RECT]);
    expect(result.name).toBe("masked.jpg");
  });
});
