import { describe, expect, it } from "vitest";
import type { Place } from "../data/places.ts";
import { PLACES } from "../data/places.ts";
import { pinnablePlaces } from "./pinnable.ts";

function place(partial: Partial<Place> & { id: string }): Place {
  return {
    name: partial.id,
    eraNote: "",
    facets: [],
    ...partial,
  };
}

describe("pinnablePlaces", () => {
  it("座標を持つ場所だけを、定義の並び順のまま返す", () => {
    const places = [
      place({ id: "a" }),
      place({ id: "b", location: { lat: 35.0, lng: 135.0 } }),
      place({ id: "c" }),
      place({ id: "d", location: { lat: 36.5, lng: 136.5 } }),
    ];
    const result = pinnablePlaces(places);
    expect(result.map((r) => r.place.id)).toEqual(["b", "d"]);
    expect(result[0]).toMatchObject({ lat: 35.0, lng: 135.0 });
    expect(result[1]).toMatchObject({ lat: 36.5, lng: 136.5 });
  });

  it("座標を持つ場所が無ければ空配列を返す", () => {
    expect(pinnablePlaces([place({ id: "a" }), place({ id: "b" })])).toEqual([]);
    expect(pinnablePlaces([])).toEqual([]);
  });

  it("現在の場所定義は全件座標未設定なので、ピンは0件になる", () => {
    // 座標は確認できた場所だけに足す（推測で入れない）。全件に座標が
    // 入るまではこのテストがピン0件の現状を固定する。
    expect(pinnablePlaces(PLACES)).toEqual([]);
  });

  it("入力の配列を変更しない", () => {
    const places = [place({ id: "a", location: { lat: 35.0, lng: 135.0 } })];
    pinnablePlaces(places);
    expect(places).toHaveLength(1);
    expect(places[0]?.location).toEqual({ lat: 35.0, lng: 135.0 });
  });
});
