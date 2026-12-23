import { describe, expect, it } from "vitest";
import { buildAutoTags } from "./tags.ts";

describe("buildAutoTags", () => {
  it("厳密にこの順序のタグを返す（t:maboroshi-photo-museum / client）", () => {
    expect(buildAutoTags()).toEqual([
      ["t", "maboroshi-photo-museum"],
      ["client", "maboroshi-photo-museum"],
    ]);
  });

  it("呼ぶたびに新しい配列を返す（共有参照で破壊されない）", () => {
    const a = buildAutoTags();
    const b = buildAutoTags();
    expect(a).not.toBe(b);
    expect(a).toEqual(b);
  });
});
