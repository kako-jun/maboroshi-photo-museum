import { describe, expect, it } from "vitest";
import { parseExif, readPhotoExif } from "./exif.ts";

// ダミーの EXIF を持つ JPEG バイト列を組み立てるための最小ビルダ。
// 実写真は使わず、TIFF 構造だけを合成する（値は全てダミー）。

interface EntrySpec {
  tag: number;
  type: number;
  data: Uint8Array;
}

const TYPE_SIZE: Record<number, number> = { 2: 1, 4: 4, 5: 8 };

function u32Bytes(value: number, littleEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, littleEndian);
  return bytes;
}

function asciiEntry(tag: number, text: string): EntrySpec {
  const data = new Uint8Array(text.length + 1);
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
  return { tag, type: 2, data };
}

function rationalEntry(tag: number, pairs: [number, number][], littleEndian: boolean): EntrySpec {
  const data = new Uint8Array(pairs.length * 8);
  const view = new DataView(data.buffer);
  pairs.forEach(([numerator, denominator], i) => {
    view.setUint32(i * 8, numerator, littleEndian);
    view.setUint32(i * 8 + 4, denominator, littleEndian);
  });
  return { tag, type: 5, data };
}

function buildTiffBytes(opts: {
  littleEndian?: boolean;
  ifd0?: EntrySpec[];
  exifIfd?: EntrySpec[];
  gpsIfd?: EntrySpec[];
}): Uint8Array<ArrayBuffer> {
  const le = opts.littleEndian ?? true;
  const ifd0: EntrySpec[] = [...(opts.ifd0 ?? [])];
  const exif = opts.exifIfd;
  const gps = opts.gpsIfd;
  const ifd0Size = 2 + (ifd0.length + (exif ? 1 : 0) + (gps ? 1 : 0)) * 12 + 4;
  const exifOffset = 8 + ifd0Size;
  const exifSize = exif ? 2 + exif.length * 12 + 4 : 0;
  const gpsOffset = exifOffset + exifSize;
  const gpsSize = gps ? 2 + gps.length * 12 + 4 : 0;

  if (exif) ifd0.push({ tag: 0x8769, type: 4, data: u32Bytes(exifOffset, le) });
  if (gps) ifd0.push({ tag: 0x8825, type: 4, data: u32Bytes(gpsOffset, le) });

  const chunks: { at: number; bytes: Uint8Array }[] = [];
  let dataCursor = gpsOffset + gpsSize;
  const placeData = (data: Uint8Array): number => {
    const at = dataCursor;
    chunks.push({ at, bytes: data });
    dataCursor += data.length;
    return at;
  };
  const writeIfd = (entries: EntrySpec[], at: number) => {
    const buffer = new Uint8Array(2 + entries.length * 12 + 4);
    const view = new DataView(buffer.buffer);
    view.setUint16(0, entries.length, le);
    entries.forEach((entry, i) => {
      const base = 2 + i * 12;
      view.setUint16(base, entry.tag, le);
      view.setUint16(base + 2, entry.type, le);
      view.setUint32(base + 4, entry.data.length / (TYPE_SIZE[entry.type] ?? 1), le);
      if (entry.data.length <= 4) {
        buffer.set(entry.data, base + 8);
      } else {
        view.setUint32(base + 8, placeData(entry.data), le);
      }
    });
    chunks.push({ at, bytes: buffer });
  };
  writeIfd(ifd0, 8);
  if (exif) writeIfd(exif, exifOffset);
  if (gps) writeIfd(gps, gpsOffset);

  const header = new Uint8Array(8);
  header[0] = le ? 0x49 : 0x4d;
  header[1] = le ? 0x49 : 0x4d;
  const headerView = new DataView(header.buffer);
  headerView.setUint16(2, 42, le);
  headerView.setUint32(4, 8, le);
  chunks.push({ at: 0, bytes: header });

  const out = new Uint8Array(dataCursor);
  for (const chunk of chunks) out.set(chunk.bytes, chunk.at);
  return out;
}

function jpegWithExif(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  const app1Length = 2 + 6 + tiff.length;
  const out = new Uint8Array(2 + 2 + app1Length + 2);
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe1;
  out[4] = (app1Length >> 8) & 0xff;
  out[5] = app1Length & 0xff;
  out.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6);
  out.set(tiff, 12);
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

function exifJpeg(opts: Parameters<typeof buildTiffBytes>[0]): Uint8Array<ArrayBuffer> {
  return jpegWithExif(buildTiffBytes(opts));
}

describe("parseExif", () => {
  it("DateTimeOriginal から日付だけを取り出す（時刻は捨てる）", () => {
    const bytes = exifJpeg({
      exifIfd: [asciiEntry(0x9003, "1995:05:01 12:34:56")],
    });
    expect(parseExif(bytes)).toEqual({ takenDate: "1995-05-01", gps: null });
  });

  it("DateTimeOriginal が無ければ DateTimeDigitized、それも無ければ IFD0 の DateTime を使う", () => {
    const digitized = exifJpeg({
      exifIfd: [asciiEntry(0x9004, "2010:11:03 08:00:00")],
      ifd0: [asciiEntry(0x0132, "2001:09:09 01:46:40")],
    });
    expect(parseExif(digitized).takenDate).toBe("2010-11-03");

    const ifd0Only = exifJpeg({
      ifd0: [asciiEntry(0x0132, "2001:09:09 01:46:40")],
    });
    expect(parseExif(ifd0Only).takenDate).toBe("2001-09-09");
  });

  it("ビッグエンディアン（MM）の EXIF も読める", () => {
    const bytes = exifJpeg({
      littleEndian: false,
      exifIfd: [asciiEntry(0x9003, "1988:07:15 10:20:30")],
    });
    expect(parseExif(bytes).takenDate).toBe("1988-07-15");
  });

  it("GPS（度分秒＋方角）から緯度経度を組み立てる", () => {
    const bytes = exifJpeg({
      gpsIfd: [
        asciiEntry(1, "N"),
        rationalEntry(2, [[36, 1], [34, 1], [30, 1]], true),
        asciiEntry(3, "E"),
        rationalEntry(4, [[136, 1], [39, 1], [15, 1]], true),
      ],
    });
    const gps = parseExif(bytes).gps;
    expect(gps).not.toBeNull();
    expect(gps?.lat).toBeCloseTo(36.575, 6);
    expect(gps?.lng).toBeCloseTo(136.654167, 6);
  });

  it("南緯・西経は負の値になる", () => {
    const bytes = exifJpeg({
      gpsIfd: [
        asciiEntry(1, "S"),
        rationalEntry(2, [[33, 1], [51, 1], [54, 1]], true),
        asciiEntry(3, "W"),
        rationalEntry(4, [[151, 1], [12, 1], [36, 1]], true),
      ],
    });
    const gps = parseExif(bytes).gps;
    expect(gps?.lat).toBeCloseTo(-33.865, 6);
    expect(gps?.lng).toBeCloseTo(-151.21, 6);
  });

  it("EXIF の無い JPEG では null を返す", () => {
    const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    expect(parseExif(plain)).toEqual({ takenDate: null, gps: null });
  });

  it("JPEG でないバイト列では null を返す", () => {
    expect(parseExif(new Uint8Array([1, 2, 3, 4, 5]))).toEqual({
      takenDate: null,
      gps: null,
    });
    expect(parseExif(new Uint8Array(0))).toEqual({ takenDate: null, gps: null });
  });

  it("途中で切れた EXIF でも throw せず null を返す", () => {
    const bytes = exifJpeg({
      exifIfd: [asciiEntry(0x9003, "1995:05:01 12:34:56")],
    });
    const truncated = bytes.slice(0, 20);
    expect(parseExif(truncated)).toEqual({ takenDate: null, gps: null });
  });

  it("日付として不正な EXIF 日時は null（保存しない）", () => {
    const bytes = exifJpeg({
      exifIfd: [asciiEntry(0x9003, "0000:00:00 00:00:00")],
    });
    expect(parseExif(bytes).takenDate).toBeNull();
  });

  it("DateTimeOriginal が解釈できなければ DateTimeDigitized へ進む", () => {
    const bytes = exifJpeg({
      exifIfd: [
        asciiEntry(0x9003, "0000:00:00 00:00:00"),
        asciiEntry(0x9004, "2010:11:03 08:00:00"),
      ],
    });
    expect(parseExif(bytes).takenDate).toBe("2010-11-03");
  });

  it("Exif IFD の候補が全て解釈できなければ IFD0 の DateTime へ進む", () => {
    const bytes = exifJpeg({
      exifIfd: [
        asciiEntry(0x9003, "0000:00:00 00:00:00"),
        asciiEntry(0x9004, "not-a-date"),
      ],
      ifd0: [asciiEntry(0x0132, "2001:09:09 01:46:40")],
    });
    expect(parseExif(bytes).takenDate).toBe("2001-09-09");
  });

  it("全候補が解釈できなければ日付なしになる", () => {
    const bytes = exifJpeg({
      exifIfd: [
        asciiEntry(0x9003, "0000:00:00 00:00:00"),
        asciiEntry(0x9004, "2023:02:29 10:00:00"),
      ],
      ifd0: [asciiEntry(0x0132, "garbage")],
    });
    expect(parseExif(bytes).takenDate).toBeNull();
  });

  it("分母 0 の RATIONAL が混ざっても throw せず GPS は null", () => {
    const bytes = exifJpeg({
      gpsIfd: [
        asciiEntry(1, "N"),
        rationalEntry(2, [[36, 1], [34, 0], [30, 1]], true),
        asciiEntry(3, "E"),
        rationalEntry(4, [[136, 1], [39, 1], [15, 1]], true),
      ],
    });
    expect(parseExif(bytes).gps).toBeNull();
  });
});

describe("readPhotoExif", () => {
  it("File から EXIF を読む", async () => {
    const bytes = exifJpeg({
      exifIfd: [asciiEntry(0x9003, "1995:05:01 12:34:56")],
    });
    const file = new File([bytes], "photo.jpg", { type: "image/jpeg" });
    await expect(readPhotoExif(file)).resolves.toEqual({
      takenDate: "1995-05-01",
      gps: null,
    });
  });

  it("EXIF の無いファイルでは null を返し、throw しない", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", {
      type: "image/jpeg",
    });
    await expect(readPhotoExif(file)).resolves.toEqual({ takenDate: null, gps: null });
  });
});
