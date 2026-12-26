import { describe, expect, it } from "vitest";
import {
  isValidPhotoDate,
  isValidPhotoYear,
  photoDateFromExifDateTime,
  photoYearFromExifDateTime,
  photoYearFromTaken,
} from "./photo-date.ts";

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

describe("isValidPhotoYear", () => {
  it("4桁の年は true", () => {
    expect(isValidPhotoYear("1995")).toBe(true);
    expect(isValidPhotoYear("2026")).toBe(true);
  });

  it("年 0 と形式違いは false", () => {
    expect(isValidPhotoYear("0000")).toBe(false);
    expect(isValidPhotoYear("")).toBe(false);
    expect(isValidPhotoYear("199")).toBe(false);
    expect(isValidPhotoYear("19955")).toBe(false);
    expect(isValidPhotoYear("1995-05-01")).toBe(false);
    expect(isValidPhotoYear(" 1995")).toBe(false);
  });
});

describe("photoYearFromTaken", () => {
  it("年だけの値はそのまま返す", () => {
    expect(photoYearFromTaken("1995")).toBe("1995");
  });

  it("完全な日付からは年だけを取り出す（既存形式の読み取り）", () => {
    expect(photoYearFromTaken("1995-05-01")).toBe("1995");
    expect(photoYearFromTaken("1998-10-31")).toBe("1998");
  });

  it("実在しない日付・不正な値は null", () => {
    expect(photoYearFromTaken("2023-02-29")).toBeNull();
    expect(photoYearFromTaken("1995/05/01")).toBeNull();
    expect(photoYearFromTaken("")).toBeNull();
    expect(photoYearFromTaken("abc")).toBeNull();
  });
});

describe("photoYearFromExifDateTime", () => {
  it("EXIF の日時から年だけを取り出す", () => {
    expect(photoYearFromExifDateTime("1995:05:01 12:34:56")).toBe("1995");
    expect(photoYearFromExifDateTime("1995-05-01 12:34:56")).toBe("1995");
  });

  it("存在しない日付の年は採用しない", () => {
    expect(photoYearFromExifDateTime("2023:02:29 12:00:00")).toBeNull();
    expect(photoYearFromExifDateTime("0000:00:00 00:00:00")).toBeNull();
    expect(photoYearFromExifDateTime("not a date")).toBeNull();
  });
});
