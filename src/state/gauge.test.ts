import { describe, expect, it } from "vitest";
import { computeGauge, type PhotoMeta, type PlaceDefinition } from "./gauge.ts";

const place: PlaceDefinition = {
  id: "daiei-kanazawa",
  name: "金沢・ダイエー跡",
  facets: [
    { id: "north", label: "北面" },
    { id: "south", label: "南面" },
    { id: "east", label: "東面" },
    { id: "interior-2f", label: "内部2F" },
  ],
};

function photo(id: string, facetId: string, placeId = place.id): PhotoMeta {
  return { id, placeId, facetId };
}

describe("computeGauge", () => {
  it("写真が無ければ充足 0%・全て未充足・未解放", () => {
    const g = computeGauge(place, []);
    expect(g.filledFacetIds).toEqual([]);
    expect(g.remainingFacetIds).toEqual(["north", "south", "east", "interior-2f"]);
    expect(g.filledCount).toBe(0);
    expect(g.totalCount).toBe(4);
    expect(g.percent).toBe(0);
    expect(g.remainingCount).toBe(4);
    expect(g.isUnlocked).toBe(false);
  });

  it("埋まった面を定義の並び順で返し、充足率と残数を数える", () => {
    const g = computeGauge(place, [photo("p1", "east"), photo("p2", "north")]);
    expect(g.filledFacetIds).toEqual(["north", "east"]);
    expect(g.remainingFacetIds).toEqual(["south", "interior-2f"]);
    expect(g.percent).toBe(50);
    expect(g.remainingCount).toBe(2);
    expect(g.isUnlocked).toBe(false);
  });

  it("全ての面が埋まると 100% で幻想モード解放になる", () => {
    const g = computeGauge(place, [
      photo("p1", "north"),
      photo("p2", "south"),
      photo("p3", "east"),
      photo("p4", "interior-2f"),
    ]);
    expect(g.percent).toBe(100);
    expect(g.remainingCount).toBe(0);
    expect(g.isUnlocked).toBe(true);
  });

  it("同じ面の写真が複数あっても充足は1面分（枚数でなく進捗）", () => {
    const g = computeGauge(place, [photo("p1", "north"), photo("p2", "north"), photo("p3", "north")]);
    expect(g.filledCount).toBe(1);
    expect(g.percent).toBe(25);
  });

  it("他の場所の写真は数えない", () => {
    const g = computeGauge(place, [photo("p1", "north", "other-place")]);
    expect(g.filledCount).toBe(0);
    expect(g.percent).toBe(0);
  });

  it("定義に無い面を指す写真は数えない", () => {
    const g = computeGauge(place, [photo("p1", "roof")]);
    expect(g.filledCount).toBe(0);
    expect(g.remainingCount).toBe(4);
  });

  it("充足率は切り捨て（全充足でない限り 100 にならない）", () => {
    const three: PlaceDefinition = {
      id: "x",
      name: "x",
      facets: [
        { id: "a", label: "a" },
        { id: "b", label: "b" },
        { id: "c", label: "c" },
      ],
    };
    const g = computeGauge(three, [
      { id: "p1", placeId: "x", facetId: "a" },
      { id: "p2", placeId: "x", facetId: "b" },
    ]);
    expect(g.percent).toBe(66);
    expect(g.isUnlocked).toBe(false);
  });

  it("必要な面が0の場所は解放扱いにしない", () => {
    const empty: PlaceDefinition = { id: "e", name: "e", facets: [] };
    const g = computeGauge(empty, []);
    expect(g.percent).toBe(0);
    expect(g.isUnlocked).toBe(false);
  });

  it("定義と写真メタを変更しない（純粋関数）", () => {
    const photos = [photo("p1", "north")];
    const before = JSON.stringify({ place, photos });
    computeGauge(place, photos);
    expect(JSON.stringify({ place, photos })).toBe(before);
  });
});
