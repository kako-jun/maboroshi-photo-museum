// 写真の EXIF 読み取り（投稿時に、再エンコードで EXIF が消える前に読む）。
//
// 決定事項（kako、2026-12-24）:
// - 撮影日は写真ごとに付ける（任意）。時刻は保持しないため、ここで日付部分
//   だけに落とす（nostr/photo-date.ts の photoDateFromExifDateTime）。
// - 座標は場所に付くもので、写真には付けない。GPS は次スライス（場所のピン
//   設定）で候補提示に使うため、読み取り関数だけ用意し、このスライスでは
//   保存も表示もしない。
//
// 対応形式は JPEG の APP1（"Exif\0\0"）のみ。HEIC 等の他形式や EXIF の無い
// 画像では null を返す（呼び出し側は「日付なし」として扱う）。
// parseExif はバイト列だけを見る純粋関数で、壊れた入力でも throw しない。

import { photoDateFromExifDateTime } from "../nostr/photo-date.ts";

/** EXIF から読み取った情報。取れなかった項目は null。 */
export interface PhotoExif {
  /** 撮影日（"YYYY-MM-DD"）。時刻は含まない。 */
  takenDate: string | null;
  /** GPS 座標（次スライス用。このスライスでは保存・表示しない）。 */
  gps: { lat: number; lng: number } | null;
}

const NO_EXIF: PhotoExif = { takenDate: null, gps: null };

// TIFF のフィールド型のバイト数。
const TYPE_SIZES: Readonly<Record<number, number>> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
};

interface TiffReader {
  view: DataView;
  /** TIFF ヘッダ先頭の、バイト列全体に対するオフセット。 */
  base: number;
  littleEndian: boolean;
}

function u16(reader: TiffReader, tiffOffset: number): number {
  return reader.view.getUint16(reader.base + tiffOffset, reader.littleEndian);
}

function u32(reader: TiffReader, tiffOffset: number): number {
  return reader.view.getUint32(reader.base + tiffOffset, reader.littleEndian);
}

function inRange(reader: TiffReader, tiffOffset: number, length: number): boolean {
  return (
    tiffOffset >= 0 &&
    length >= 0 &&
    reader.base + tiffOffset + length <= reader.view.byteLength
  );
}

interface IfdEntry {
  type: number;
  count: number;
  /** 値そのもの、または値へのオフセット（TIFF 先頭からの相対）。 */
  valueFieldOffset: number;
}

/** IFD（エントリ列）を読む。範囲外なら null。 */
function readIfd(
  reader: TiffReader,
  ifdOffset: number,
): Map<number, IfdEntry> | null {
  if (!inRange(reader, ifdOffset, 2)) return null;
  const count = u16(reader, ifdOffset);
  const entries = new Map<number, IfdEntry>();
  for (let i = 0; i < count; i++) {
    const entryOffset = ifdOffset + 2 + i * 12;
    if (!inRange(reader, entryOffset, 12)) return null;
    const tag = u16(reader, entryOffset);
    entries.set(tag, {
      type: u16(reader, entryOffset + 2),
      count: u32(reader, entryOffset + 4),
      valueFieldOffset: entryOffset + 8,
    });
  }
  return entries;
}

/** エントリの値が置かれている TIFF 相対オフセット（4バイト以下はフィールド内）。 */
function valueOffset(reader: TiffReader, entry: IfdEntry): number | null {
  const size = TYPE_SIZES[entry.type];
  if (size === undefined) return null;
  const total = size * entry.count;
  if (total <= 4) return entry.valueFieldOffset;
  return u32(reader, entry.valueFieldOffset);
}

/** ASCII エントリを文字列として読む（末尾の NUL は落とす）。 */
function readAscii(reader: TiffReader, entry: IfdEntry): string | null {
  if (entry.type !== 2) return null;
  const offset = valueOffset(reader, entry);
  if (offset === null || !inRange(reader, offset, entry.count)) return null;
  let text = "";
  for (let i = 0; i < entry.count; i++) {
    const code = reader.view.getUint8(reader.base + offset + i);
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text;
}

/** LONG / SHORT エントリの先頭の値を読む（IFD へのポインタ用）。 */
function readPointer(reader: TiffReader, entry: IfdEntry): number | null {
  const offset = valueOffset(reader, entry);
  if (offset === null) return null;
  if (entry.type === 4 && entry.count >= 1) {
    if (!inRange(reader, offset, 4)) return null;
    return u32(reader, offset);
  }
  if (entry.type === 3 && entry.count >= 1) {
    if (!inRange(reader, offset, 2)) return null;
    return u16(reader, offset);
  }
  return null;
}

/** RATIONAL 列を読む（分母 0 の要素は null にする）。 */
function readRationals(reader: TiffReader, entry: IfdEntry): (number | null)[] {
  if (entry.type !== 5) return [];
  const offset = valueOffset(reader, entry);
  if (offset === null) return [];
  const values: (number | null)[] = [];
  for (let i = 0; i < entry.count; i++) {
    const at = offset + i * 8;
    if (!inRange(reader, at, 8)) return [];
    const numerator = u32(reader, at);
    const denominator = u32(reader, at + 4);
    values.push(denominator === 0 ? null : numerator / denominator);
  }
  return values;
}

/** 度分秒（RATIONAL 3件）を十進の度にする。欠けがあれば null。 */
function dmsToDegrees(parts: (number | null)[]): number | null {
  const [degrees, minutes, seconds] = parts;
  if (degrees == null || minutes == null || seconds == null) return null;
  return degrees + minutes / 60 + seconds / 3600;
}

const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;

/** GPS IFD から緯度経度を組み立てる。 */
function readGps(reader: TiffReader, gpsIfdOffset: number): PhotoExif["gps"] {
  const ifd = readIfd(reader, gpsIfdOffset);
  if (ifd === null) return null;
  const latRefEntry = ifd.get(1);
  const latEntry = ifd.get(2);
  const lngRefEntry = ifd.get(3);
  const lngEntry = ifd.get(4);
  if (
    latRefEntry === undefined ||
    latEntry === undefined ||
    lngRefEntry === undefined ||
    lngEntry === undefined
  ) {
    return null;
  }
  const latRef = readAscii(reader, latRefEntry);
  const lngRef = readAscii(reader, lngRefEntry);
  const lat = dmsToDegrees(readRationals(reader, latEntry));
  const lng = dmsToDegrees(readRationals(reader, lngEntry));
  if (lat === null || lng === null) return null;
  return {
    lat: latRef === "S" ? -lat : lat,
    lng: lngRef === "W" ? -lng : lng,
  };
}

/** TIFF 本体（IFD0 以降）を解釈する。 */
function parseTiff(bytes: Uint8Array, tiffStart: number): PhotoExif {
  if (tiffStart + 8 > bytes.length) return NO_EXIF;
  const orderMark = String.fromCharCode(bytes[tiffStart] ?? 0, bytes[tiffStart + 1] ?? 0);
  const littleEndian = orderMark === "II";
  if (!littleEndian && orderMark !== "MM") return NO_EXIF;
  const reader: TiffReader = {
    view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    base: tiffStart,
    littleEndian,
  };
  if (u16(reader, 2) !== 42) return NO_EXIF;
  const ifd0 = readIfd(reader, u32(reader, 4));
  if (ifd0 === null) return NO_EXIF;

  // 撮影日: DateTimeOriginal → DateTimeDigitized → IFD0 の DateTime の順に探す。
  // 候補は「文字列が読める」だけでは採用せず、有効な日付に解釈できた場合
  // だけ採用する（"0000:00:00 00:00:00" や文字化けが書かれているカメラが
  // あるため。解釈できなければ次の候補へ進み、全て駄目なら日付なし）。
  let takenDate: string | null = null;
  const tryDateCandidate = (entry: IfdEntry | undefined): void => {
    if (takenDate !== null || entry === undefined) return;
    const text = readAscii(reader, entry);
    if (text !== null) takenDate = photoDateFromExifDateTime(text);
  };
  const exifPointer = ifd0.get(TAG_EXIF_IFD);
  if (exifPointer !== undefined) {
    const pointer = readPointer(reader, exifPointer);
    const exifIfd = pointer === null ? null : readIfd(reader, pointer);
    if (exifIfd !== null) {
      tryDateCandidate(exifIfd.get(TAG_DATETIME_ORIGINAL));
      tryDateCandidate(exifIfd.get(TAG_DATETIME_DIGITIZED));
    }
  }
  tryDateCandidate(ifd0.get(TAG_DATETIME));

  let gps: PhotoExif["gps"] = null;
  const gpsPointer = ifd0.get(TAG_GPS_IFD);
  if (gpsPointer !== undefined) {
    const pointer = readPointer(reader, gpsPointer);
    if (pointer !== null) gps = readGps(reader, pointer);
  }

  return { takenDate, gps };
}

/**
 * JPEG のバイト列から EXIF（撮影日と GPS）を読み取る純粋関数。
 * EXIF が無い・壊れている場合は各項目 null を返し、throw しない。
 */
export function parseExif(bytes: Uint8Array): PhotoExif {
  try {
    // JPEG の SOI。
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return NO_EXIF;
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) return NO_EXIF;
      const marker = bytes[offset + 1] ?? 0;
      // SOS / EOI に達したらメタデータ区間は終わり。
      if (marker === 0xda || marker === 0xd9) return NO_EXIF;
      const segmentLength =
        ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
      if (segmentLength < 2) return NO_EXIF;
      if (marker === 0xe1) {
        // APP1: "Exif\0\0" で始まれば TIFF が続く。
        const dataStart = offset + 4;
        const header = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
        const isExif = header.every((b, i) => bytes[dataStart + i] === b);
        if (isExif) return parseTiff(bytes, dataStart + header.length);
      }
      offset += 2 + segmentLength;
    }
    return NO_EXIF;
  } catch {
    return NO_EXIF;
  }
}

/**
 * File から EXIF を読むアダプタ。読み取りに失敗しても throw せず、
 * 「EXIF なし（各項目 null）」を返す（日付は任意項目なので、失敗で
 * 投稿フロー全体を止めない）。
 */
export async function readPhotoExif(file: File): Promise<PhotoExif> {
  try {
    const buffer = await file.arrayBuffer();
    return parseExif(new Uint8Array(buffer));
  } catch {
    return NO_EXIF;
  }
}
