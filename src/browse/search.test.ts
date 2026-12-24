// 探すページの純粋関数（クエリ正規化・場所の絞り込み）を検証する。
import { describe, expect, it } from "vitest";
import type { Place } from "../data/places.ts";
import { matchPlaces, normalizeQuery } from "./search.ts";

const PLACES_FIXTURE: readonly Place[] = [
  { id: "a", name: "金沢・ダイエー跡", eraNote: "1981年開店・2005年閉店", facets: [] },
  { id: "b", name: "犀川プール", eraNote: "2009年閉鎖", facets: [] },
  { id: "c", name: "旧・北陸駅前食堂", eraNote: "1987年閉店", facets: [] },
];

describe("normalizeQuery", () => {
  it("前後の空白を取り除く", () => {
    expect(normalizeQuery("  食堂  ")).toBe("食堂");
  });

  it("途中の連続する空白（全角含む）を半角スペース1つに丸める", () => {
    expect(normalizeQuery("駅前　　食堂")).toBe("駅前 食堂");
    expect(normalizeQuery("駅前 \t 食堂")).toBe("駅前 食堂");
  });

  it("空白だけの入力は空文字になる", () => {
    expect(normalizeQuery("  　 ")).toBe("");
    expect(normalizeQuery("")).toBe("");
  });

  it("空白のない入力はそのまま返す", () => {
    expect(normalizeQuery("ダイエー")).toBe("ダイエー");
  });
});

describe("matchPlaces", () => {
  it("場所名の部分一致で絞り込む", () => {
    expect(matchPlaces("ダイエー", PLACES_FIXTURE).map((p) => p.id)).toEqual(["a"]);
    expect(matchPlaces("プール", PLACES_FIXTURE).map((p) => p.id)).toEqual(["b"]);
  });

  it("時代メモの部分一致でも絞り込む", () => {
    expect(matchPlaces("閉店", PLACES_FIXTURE).map((p) => p.id)).toEqual(["a", "c"]);
    expect(matchPlaces("2009年", PLACES_FIXTURE).map((p) => p.id)).toEqual(["b"]);
  });

  it("一致しなければ空配列を返す", () => {
    expect(matchPlaces("遊園地", PLACES_FIXTURE)).toEqual([]);
  });

  it("クエリが空なら何も返さない", () => {
    expect(matchPlaces("", PLACES_FIXTURE)).toEqual([]);
  });

  it("定義順を保つ", () => {
    expect(matchPlaces("・", PLACES_FIXTURE).map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("既定では定義の正本（PLACES）から探す", () => {
    expect(matchPlaces("小坂駅").map((p) => p.id)).toEqual(["kosaka-station"]);
  });
});
