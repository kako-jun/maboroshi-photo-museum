import { describe, expect, it } from "vitest";
import { preprocessImage } from "./preprocess.ts";

describe("preprocessImage（前処理フックの置き場）", () => {
  it("現時点では入力ファイルをそのまま返す（無加工）", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
    await expect(preprocessImage(file)).resolves.toBe(file);
  });
});
