import { describe, expect, it } from "vitest";
import { isValidPhotoDate, photoDateFromExifDateTime } from "./photo-date.ts";

describe("isValidPhotoDate", () => {
  it("通常の日付は true", () => {
    expect(isValidPhotoDate("1995-05-01")).toBe(true);
    expect(isValidPhotoDate("2026-12-24")).toBe(true);
  });

  it("うるう年の 2月29日 は true、平年は false", () => {
    expect(isValidPhotoDate("2024-02-29")).toBe(true);
    expect(isValidPhotoDate("2023-02-29")).toBe(false);
    // 100で割り切れる年はうるう年でない（400で割り切れる年はうるう年）。
    expect(isValidPhotoDate("1900-02-29")).toBe(false);
    expect(isValidPhotoDate("2000-02-29")).toBe(true);
  });

  it("存在しない月日は false", () => {
    expect(isValidPhotoDate("2024-13-01")).toBe(false);
    expect(isValidPhotoDate("2024-00-10")).toBe(false);
    expect(isValidPhotoDate("2024-04-31")).toBe(false);
    expect(isValidPhotoDate("2024-01-00")).toBe(false);
    expect(isValidPhotoDate("2024-01-32")).toBe(false);
    expect(isValidPhotoDate("0000-01-01")).toBe(false);
  });

  it("形式が違うものは false", () => {
    expect(isValidPhotoDate("")).toBe(false);
    expect(isValidPhotoDate("1995/05/01")).toBe(false);
    expect(isValidPhotoDate("1995-5-1")).toBe(false);
    expect(isValidPhotoDate("1995-05-01 12:00:00")).toBe(false);
    expect(isValidPhotoDate(" 1995-05-01")).toBe(false);
    expect(isValidPhotoDate("19950501")).toBe(false);
  });
});

describe("photoDateFromExifDateTime", () => {
  it("EXIF の日時から日付だけを取り出す（時刻は捨てる）", () => {
    expect(photoDateFromExifDateTime("1995:05:01 12:34:56")).toBe("1995-05-01");
    expect(photoDateFromExifDateTime("2024:02:29 00:00:00")).toBe("2024-02-29");
  });

  it("日付だけの文字列も受け付ける", () => {
    expect(photoDateFromExifDateTime("1995:05:01")).toBe("1995-05-01");
  });

  it("区切りが - のものでも受け付ける", () => {
    expect(photoDateFromExifDateTime("1995-05-01 12:34:56")).toBe("1995-05-01");
  });

  it("存在しない日付は null（検証を通らないものは保存しない）", () => {
    expect(photoDateFromExifDateTime("2023:02:29 12:00:00")).toBeNull();
    expect(photoDateFromExifDateTime("0000:00:00 00:00:00")).toBeNull();
  });

  it("解釈できない文字列は null", () => {
    expect(photoDateFromExifDateTime("")).toBeNull();
    expect(photoDateFromExifDateTime("not a date")).toBeNull();
    expect(photoDateFromExifDateTime("1995年5月1日")).toBeNull();
  });
});
