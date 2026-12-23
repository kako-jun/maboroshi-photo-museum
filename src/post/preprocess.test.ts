import { describe, expect, it, vi } from "vitest";
import { applyFadeRecoveryToFile } from "./apply-fade-recovery.ts";
import { preprocessImage } from "./preprocess.ts";

// Canvas 適用（apply-fade-recovery.ts）はブラウザ都合のアダプタなので、
// ここでは差し替えて「フックが正しく呼ぶか」だけを見る。補正そのものの
// 正しさは src/revive/fade-recovery.test.ts の責務。
vi.mock("./apply-fade-recovery.ts", () => ({
  applyFadeRecoveryToFile: vi.fn(async (file: File) => {
    return new File([await file.arrayBuffer()], "recovered.jpg", { type: "image/jpeg" });
  }),
}));

const applyMock = vi.mocked(applyFadeRecoveryToFile);

describe("preprocessImage（前処理フック）", () => {
  it("指定が無ければ入力ファイルをそのまま返す（無加工）", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
    await expect(preprocessImage(file)).resolves.toBe(file);
    await expect(preprocessImage(file, { fadeRecovery: false })).resolves.toBe(file);
    expect(applyMock).not.toHaveBeenCalled();
  });

  it("fadeRecovery: true で退色復活を適用したファイルを返す", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" });
    const result = await preprocessImage(file, { fadeRecovery: true });
    expect(applyMock).toHaveBeenCalledTimes(1);
    expect(applyMock).toHaveBeenCalledWith(file);
    expect(result).not.toBe(file);
    expect(result.name).toBe("recovered.jpg");
    expect(result.type).toBe("image/jpeg");
  });
});
