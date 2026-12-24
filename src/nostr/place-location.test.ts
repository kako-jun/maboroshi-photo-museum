import { describe, expect, it } from "vitest";
import {
  formatPlaceLocationValue,
  isValidPlaceLocation,
  parsePlaceLocationValue,
} from "./place-location.ts";

describe("isValidPlaceLocation", () => {
  it("通常の緯度経度は妥当", () => {
    expect(isValidPlaceLocation(36.5713, 136.6547)).toBe(true);
    expect(isValidPlaceLocation(0, 0)).toBe(true);
    expect(isValidPlaceLocation(-33.8688, 151.2093)).toBe(true);
  });

  it("範囲の境界は妥当、範囲外は不可", () => {
    expect(isValidPlaceLocation(90, 180)).toBe(true);
    expect(isValidPlaceLocation(-90, -180)).toBe(true);
    expect(isValidPlaceLocation(90.0001, 0)).toBe(false);
    expect(isValidPlaceLocation(-90.0001, 0)).toBe(false);
    expect(isValidPlaceLocation(0, 180.0001)).toBe(false);
    expect(isValidPlaceLocation(0, -180.0001)).toBe(false);
  });

  it("数値でないもの・NaN・Infinity は不可", () => {
    expect(isValidPlaceLocation(Number.NaN, 0)).toBe(false);
    expect(isValidPlaceLocation(0, Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidPlaceLocation("36.5", 136.5)).toBe(false);
    expect(isValidPlaceLocation(null, null)).toBe(false);
    expect(isValidPlaceLocation(undefined, undefined)).toBe(false);
  });
});

describe("formatPlaceLocationValue", () => {
  it("緯度,経度 の形にする", () => {
    expect(formatPlaceLocationValue(36.5713, 136.6547)).toBe("36.5713,136.6547");
    expect(formatPlaceLocationValue(-33.8688, 151.2093)).toBe("-33.8688,151.2093");
    expect(formatPlaceLocationValue(0, 0)).toBe("0,0");
  });

  it("小数第7位までに丸める", () => {
    expect(formatPlaceLocationValue(36.571312345678, 136.654700000001)).toBe(
      "36.5713123,136.6547",
    );
  });
});

describe("parsePlaceLocationValue", () => {
  it("正本形式を読み戻せる（往復）", () => {
    expect(parsePlaceLocationValue("36.5713,136.6547")).toEqual({
      lat: 36.5713,
      lng: 136.6547,
    });
    expect(parsePlaceLocationValue(formatPlaceLocationValue(-33.8688, 151.2093))).toEqual({
      lat: -33.8688,
      lng: 151.2093,
    });
  });

  it("前後の空白は許す", () => {
    expect(parsePlaceLocationValue(" 36.5713 , 136.6547 ")).toEqual({
      lat: 36.5713,
      lng: 136.6547,
    });
  });

  it("形式が違うものは null", () => {
    expect(parsePlaceLocationValue("")).toBeNull();
    expect(parsePlaceLocationValue("36.5713")).toBeNull();
    expect(parsePlaceLocationValue("36.5713,136.6547,1")).toBeNull();
    expect(parsePlaceLocationValue("36.5713,")).toBeNull();
    expect(parsePlaceLocationValue(",136.6547")).toBeNull();
    expect(parsePlaceLocationValue("abc,def")).toBeNull();
    expect(parsePlaceLocationValue("36.5713 136.6547")).toBeNull();
    expect(parsePlaceLocationValue("3.6e1,136.6547")).toBeNull();
  });

  it("範囲外の値は null", () => {
    expect(parsePlaceLocationValue("91,0")).toBeNull();
    expect(parsePlaceLocationValue("0,181")).toBeNull();
    expect(parsePlaceLocationValue("-91,0")).toBeNull();
  });
});
