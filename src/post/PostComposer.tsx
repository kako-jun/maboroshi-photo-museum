// 投稿ページの投稿フォーム（React 島）。
//
// 流れ: 鍵の用意（未鍵の初回だけ）→ 場所を選ぶ → 投稿するもの
// （写真／生成（AI））を選ぶ → ファイルを選ぶ（複数可）→
// 一言（任意）→ 投稿する。投稿は「場所＋写真（＋任意の撮影年）」だけで、
// 写真ごとに属性（写っている面など）を選ばせない（投稿する人の負担に
// しない。面の仕様は 2026-12-24 に全廃）。投稿は「前処理フック（post/preprocess.ts）→ nostr.build へ
// アップロード → イベント構築（nostr/events.ts の純粋関数）→ 署名（nostr/keys.ts）→
// publish（nostr/client.ts）」の順で進み、成功したら場所ページへのリンクを出す。
// 写真は元の色のまま扱う（灰色化しない）。
//
// 退色復活（スライス7）: 写真ごとに「退色復活」トグル（既定 ON）を持ち、
// 選択直後に前処理フックで補正後プレビューを作って補正前と並べて見せる。
// 投稿時は補正済みのファイルがあればそれを使い、無ければ前処理フックに
// かけ直す。トグル OFF の写真は元のファイルのまま送る。
//
// 顔マスク（スライス8）: 写真ごとに「顔マスク」（既定 ON）を持ち、選択直後に
// ブラウザの FaceDetector で顔を検出して（apply-face-mask.ts の probe）
// 枠をプレビュー上に出す。検出された枠は最初は全てマスク有効で、利用者は
// 枠ごとに外せる。検出が使えない環境では、写真をタップして手動の枠を
// 足せる。投稿時は有効な枠を前処理フック（preprocess.ts）へ渡し、
// 「退色復活 → 顔マスク」の順で焼き込んだ画像をアップロードする。
// 検出が終わっていない写真がある間は投稿できない（検出結果を見る前に
// マスク無しで公開してしまう事故を防ぐため。ボタン無効化と送信ガードの両方）。
//
// 写真の撮影年（スライス15→50）: 写真ごとに撮影年（任意）を付けられる。
// 選択直後に原本から EXIF を読み（post/exif.ts。再エンコード後は消えるため
// 選択時点が唯一の機会）、日付があれば年だけを取り出して初期値として
// 採用する。利用者は年欄で変更・削除でき、空のまま投稿してもよい。
// 採用した年は imeta の taken（"YYYY"、年だけ）として写真ごとに保存
// される（kako、2026-12-26: 撮影日は曖昧でよく年だけでいい。月日を
// 補って保存すると記録として嘘になるため年だけを正本にする）。
//
// 生成物（AI）の投稿（スライス50、ステージ1）: 「投稿するもの」で
// 写真／生成（AI）を選ぶ（追加の操作はこの1タップだけ）。生成は
// 画像・動画を受け付け、写真向けの前処理（退色復活・顔マスク・EXIF の
// 年・場所のピン）は一切適用しない。イベントには ["generated","ai"]
// の印が付き（nostr/generated.ts）、場所ページでは写真と分けて
// 「生成された姿」の区画に出る。生成物に撮影年は付けない。
//
// 場所のピン（スライス16）: 座標は場所に付く（1場所1ピン。写真には付けない）。
// 選択した場所にピンがまだ無い場合に限り、ピン設定の欄を出す: 写真の
// EXIF GPS があれば場所のピンの候補として提示し（採用は任意）、地図
// ピッカー（post/PlacePinPicker）でドラッグ・タップで調整できる。
// 採用した座標は、その投稿に place-location タグとして残り、読み取り側が
// 場所のピンとして導出する（browse/place-location.ts）。場所に既にピンが
// ある（定義の座標・導出のどちらか）場合は欄自体を出さず、EXIF GPS は捨てる。
//
// 場所の追加（スライス19）: 場所の選択肢は「組み込み定義＋定義イベント」の
// 統合一覧（browse/place-definitions.ts）で、末尾の「場所を追加する」を
// 選ぶとその場で場所登録フォーム（post/AddPlaceForm）が開く。登録した
// 場所は選択された状態で投稿に戻る。統合一覧の取得前は組み込み定義だけ
// で描き、?place= のイベントID（64桁 hex）は取得が終わるまで選択を保つ。
// 新規登録の際、写真の EXIF GPS があれば登録フォームのピンの初期位置に
// なる（EXIF 座標の使い道は「既存場所ではピンの候補／新規場所では
// 最初の位置」で、どちらも場所のピンとしてのみ使う）。

import { useEffect, useRef, useState } from "react";
import { notifyContentChanged, usePanelContentRefresh } from "../browse/content-changed.ts";
import { formatTakenYear, shortPubkey } from "../browse/parse.ts";
import { loadDerivedPlaceLocations } from "../browse/place-location.ts";
import {
  invalidateMergedPlacesShared,
  loadMergedPlacesShared,
  placePageHref,
} from "../browse/place-definitions.ts";
import { PLACES, findPlace, type Place, type PlaceLocation } from "../data/places.ts";
import { formatPlaceLocationValue } from "../nostr/place-location.ts";
import { publishEvent } from "../nostr/client.ts";
import { buildPhotoPostTemplate, type PostImage } from "../nostr/events.ts";
import { isValidPhotoYear, photoYearFromTaken } from "../nostr/photo-date.ts";
import {
  getPublicKeyHex,
  hasStoredKey,
  isNip07Enabled,
  signTemplate,
} from "../nostr/keys.ts";
import { uploadImage } from "../nostr/upload.ts";
import type { FaceRect } from "../revive/face-mask.ts";
import { clipRectToImage } from "../revive/face-mask.ts";
import { probeImageFile } from "./apply-face-mask.ts";
import { readPhotoExif } from "./exif.ts";
import { readVideoDurationSec } from "./video-duration.ts";
import AddPlaceForm from "./AddPlaceForm.tsx";
import { KeySetup, NsecBackup, useKeyChanged, useNip07Available } from "./KeySetup.tsx";
import PlacePinPicker from "./PlacePinPicker.tsx";
import { preprocessImage } from "./preprocess.ts";

/** 顔マスクの枠1件。矩形は処理後画像（長辺上限に縮小後）の座標系。 */
interface MaskBox {
  id: number;
  rect: FaceRect;
  /** 自動検出で得た枠か、利用者がタップで足した枠か。 */
  source: "detected" | "manual";
  /** マスクを効かせるか。検出された枠は最初は全て true。 */
  enabled: boolean;
}

interface SelectedPhoto {
  file: File;
  previewUrl: string;
  /** 退色復活トグル（既定 ON）。OFF の写真は元のまま送る。 */
  revive: boolean;
  /** 補正済みファイルとそのプレビュー URL。補正が終わるまで（または失敗時）は null。 */
  revivedFile: File | null;
  revivedUrl: string | null;
  /** プレビュー生成に失敗したか。失敗時は控えめな表示を出し、自動では再試行しない。 */
  reviveFailed: boolean;
  /** 顔マスクのマスタートグル（既定 ON）。OFF の写真は枠があってもマスクしない。 */
  mask: boolean;
  /** 顔マスクの枠（検出＋手動）。 */
  maskBoxes: MaskBox[];
  /** 処理後画像の寸法（枠の座標系）。probe が終わるまで null。 */
  maskSize: { width: number; height: number } | null;
  /** 顔検出の進み具合。unavailable は FaceDetector が使えない環境。 */
  detectState: "running" | "done" | "unavailable" | "failed";
  /** EXIF から読めた撮影年（"YYYY"、年だけ）。読めなかった・読み取り前は null。 */
  exifDate: string | null;
  /** EXIF から読めた GPS 座標。場所のピンの候補提示にだけ使う（写真には付けない）。 */
  exifGps: { lat: number; lng: number } | null;
  /** 投稿に付ける撮影年（"YYYY"、年だけ）。空文字は付けない（任意項目）。 */
  takenDate: string;
  /** 利用者が年欄を手で変えたか。EXIF の到着で上書きしないための印。 */
  dateEdited: boolean;
}

/** 投稿するものの種別。写真（本物の記録）か、生成物（AI）か。 */
type PostKind = "photo" | "generated";

/** 生成物の選択中メディア1点。写真向けの前処理は一切かけない。 */
interface SelectedMedia {
  file: File;
  previewUrl: string;
  /** 動画かどうか（file.type の video/ で判定）。 */
  isVideo: boolean;
  /** 動画の長さ（秒）。読み取り中・読めなかった場合は null。 */
  durationSec: number | null;
}

type Phase =
  | { status: "idle" }
  | { status: "working"; label: string }
  | { status: "done" }
  | { status: "error"; message: string };

/** 枠の表示名（「自動検出の顔 1」「手動のマスク 2」）。同種の中で数える。 */
function boxLabel(photo: SelectedPhoto, box: MaskBox): string {
  const sameSource = photo.maskBoxes.filter((b) => b.source === box.source);
  const ordinal = sameSource.findIndex((b) => b.id === box.id) + 1;
  return box.source === "detected" ? `自動検出の顔 ${ordinal}` : `手動のマスク ${ordinal}`;
}

/**
 * 顔マスクの状態表示（有効/無効と、検出・手動それぞれの件数と有効な件数）。
 * 内訳は「全件数（有効な件数）」の形で出し、枠を全部外した状態でも
 * 検出件数だけを見て「マスクが効いている」と誤読されないようにする。
 */
function maskStatusText(photo: SelectedPhoto): string {
  const detected = photo.maskBoxes.filter((b) => b.source === "detected");
  const manual = photo.maskBoxes.filter((b) => b.source === "manual");
  const detectedEnabled = detected.filter((b) => b.enabled).length;
  const manualEnabled = manual.filter((b) => b.enabled).length;
  const enabled = detectedEnabled + manualEnabled;
  const head = photo.mask ? `顔マスク: 有効（${enabled}件をマスク）` : "顔マスク: 無効";
  if (photo.detectState === "running") return `${head}／顔を検出しています…`;
  return `${head}／自動検出 ${detected.length}件（有効 ${detectedEnabled}件）・手動 ${manual.length}件（有効 ${manualEnabled}件）`;
}

/** プレビュー上の枠の位置（処理後寸法に対する割合）。 */
function boxStyle(photo: SelectedPhoto, box: MaskBox): React.CSSProperties | undefined {
  if (photo.maskSize === null) return undefined;
  const { width, height } = photo.maskSize;
  return {
    left: `${(box.rect.x / width) * 100}%`,
    top: `${(box.rect.y / height) * 100}%`,
    width: `${(box.rect.width / width) * 100}%`,
    height: `${(box.rect.height / height) * 100}%`,
  };
}

/** 場所の選択肢の末尾に置く「場所を追加する」のための番兵の値。 */
const ADD_PLACE_VALUE = "__add_place__";

/**
 * 場所ページの ?place= から初期選択を決める。
 * 組み込み定義の ID と、定義イベントの ID らしい値（イベント ID = 64桁の
 * 16進数）はそのまま初期選択にし、統合一覧の取得が終わるまで保つ
 * （取得後に実在しなければ先頭の場所へ落とす）。それ以外の定義に無い
 * 値は、最初から先頭の場所に落とす。
 */
function initialPlaceId(): string {
  const fallback = PLACES[0]?.id ?? "";
  if (typeof window === "undefined") return fallback;
  const requested = new URLSearchParams(window.location.search).get("place");
  if (requested === null) return fallback;
  if (findPlace(requested) !== undefined) return requested;
  return /^[0-9a-f]{64}$/.test(requested) ? requested : fallback;
}

export default function PostComposer() {
  const [keyReady, setKeyReady] = useState<boolean>(() => hasStoredKey() || isNip07Enabled());
  const [pubkey, setPubkey] = useState<string | null>(null);
  // 他のパネル（マイページ等）で鍵が作られ・取り込まれ・切り替わったら、
  // 鍵の状態をその場で読み直す（タブシェルではパネルが生き続けるため、
  // マウント時の一度だけの判定では古い状態を表示し続けてしまう）。
  const [keyVersion, setKeyVersion] = useState(0);
  useKeyChanged(() => {
    setKeyReady(hasStoredKey() || isNip07Enabled());
    setKeyVersion((n) => n + 1);
  });
  // 場所の選択肢は統合一覧（組み込み定義＋定義イベント）。取得が終わる
  // までは組み込み定義だけで描く。
  const [places, setPlaces] = useState<readonly Place[]>(PLACES);
  const [placesLoaded, setPlacesLoaded] = useState(false);
  const [placesAttempt, setPlacesAttempt] = useState(0);

  // 他のパネル（場所・地図）で場所が追加・編集されたら、このパネルが
  // 次に表示されたときに共有取得を無効化して選択肢を読み直す
  // （browse/content-changed.ts）。読み直しは一覧の差し替えだけで、
  // 選択中（placeId）・写真・一言・開いている追加フォームには触れない。
  // 選択中の場所が新しい一覧から消えた場合だけ、下の既存の効果が
  // 先頭の場所へ落とす。
  usePanelContentRefresh("/post/", () => {
    invalidateMergedPlacesShared();
    setPlacesAttempt((n) => n + 1);
  });
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [placeId, setPlaceId] = useState<string>(initialPlaceId);
  // 投稿するもの（写真／生成（AI））。既定は写真。生成に切り替えても
  // 写真側の選択・入力は保持し、切り戻せばそのまま続けられる。
  const [postKind, setPostKind] = useState<PostKind>("photo");
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const [genMedia, setGenMedia] = useState<SelectedMedia[]>([]);
  const genMediaRef = useRef<SelectedMedia[]>([]);
  genMediaRef.current = genMedia;
  const [caption, setCaption] = useState("");
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const photosRef = useRef<SelectedPhoto[]>([]);
  photosRef.current = photos;
  // 二重送信防止の ref ガード。phase の state 反映は非同期なので、state だけでは
  // 連続クリックの2回目が反映前に素通りしうる。送信中は ref で即座に弾く。
  const submittingRef = useRef(false);
  // 補正後プレビューの生成中ガード（previewUrl をキーにする）。photos の変化の
  // たびに effect が回り直すため、state だけでは同じ写真の全画素処理が二重に
  // 走りうる。生成中のキーを ref で持ち、走行中は二度目を弾く。
  const previewProcessingRef = useRef<Set<string>>(new Set());
  // 顔検出（probe）の実行中ガードと、枠 ID の採番。
  const probeProcessingRef = useRef<Set<string>>(new Set());
  const maskBoxIdRef = useRef(1);
  // アンマウント検出。生成中の処理は effect の回り直しでは打ち切らない
  // （打ち切ると、ガードで再実行もされずプレビューが永遠に来なくなる）ため、
  // 破棄判定は「写真が消えたか」と「アンマウントしたか」だけで行う。
  const mountedRef = useRef(true);
  const nip07Available = useNip07Available();

  // 場所のピン（スライス16）。derivedPins は投稿から導出された場所ごとの
  // 座標（null は未取得）。placePin はこの投稿で採用・調整したピン。
  const [derivedPins, setDerivedPins] = useState<ReadonlyMap<string, PlaceLocation> | null>(null);
  const [placePin, setPlacePin] = useState<PlaceLocation | null>(null);
  const pinLoadStartedRef = useRef(false);

  const place = places.find((candidate) => candidate.id === placeId);
  const working = phase.status === "working";
  // 顔検出（probe）が終わっていない写真が1件でもある間は投稿させない。
  // 検出結果を見る前に送信すると、顔マスク既定 ON の前提が崩れて
  // マスク無しで公開されてしまうため。
  const detecting = photos.some((p) => p.detectState === "running");
  // ピン設定の欄を出すのは「定義に座標が無く、導出されたピンも無い」場所だけ。
  // 導出の取得が終わるまでは出さない（既にあるピンを二重に設定させない）。
  // ピンは写真の投稿で採用するものなので、生成物の投稿では出さない。
  const showPinSection =
    postKind === "photo" &&
    place !== undefined &&
    place.location === undefined &&
    derivedPins !== null &&
    !derivedPins.has(place.id);
  // EXIF GPS の候補は、選ばれた写真の中で最初に GPS を持つものの座標。
  const exifCandidate = photos.find((p) => p.exifGps !== null)?.exifGps ?? null;

  // 導出されたピンの取得（場所に既にピンがあるかの判定用）。定義に座標の
  // 無い場所が選ばれたときに、全場所ぶんをまとめて1回だけ取得する。
  // 取得に失敗した場合は「ピンなし」として欄を出す: 仮に既存のピンが
  // あっても、読み取り側の導出（最も古い採用が優先）で既存のピンが
  // 勝つため、二重設定にはならない。
  useEffect(() => {
    if (place === undefined || place.location !== undefined) return;
    if (derivedPins !== null || pinLoadStartedRef.current) return;
    pinLoadStartedRef.current = true;
    loadDerivedPlaceLocations()
      .then((map) => {
        if (mountedRef.current) setDerivedPins(map);
      })
      .catch(() => {
        if (mountedRef.current) setDerivedPins(new Map());
      });
  }, [place, derivedPins]);

  // 統合した場所一覧の取得（定義イベントで追加された場所を選択肢に出す）。
  // 取得に失敗したら組み込み定義のままにする。他のパネルでの場所追加・
  // 編集をきっかけに読み直すとき（placesAttempt の変化）も同じ取得で、
  // 成功したら一覧だけを差し替える（選択中は保持される）。
  useEffect(() => {
    let cancelled = false;
    loadMergedPlacesShared()
      .then((merged) => {
        if (cancelled) return;
        setPlaces(merged);
        setPlacesLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setPlacesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [placesAttempt]);

  // 統合一覧の取得が終わっても選択中の場所が実在しない場合（?place= の
  // イベントIDが引けなかった等）は、先頭の場所に落とす。
  useEffect(() => {
    if (!placesLoaded || place !== undefined || places.length === 0) return;
    const first = places[0];
    if (first !== undefined) {
      setPlaceId(first.id);
    }
  }, [placesLoaded, place, places]);

  // 投稿に使う公開鍵の控え表示（短縮形）。鍵の用意ができたら読み直す。
  useEffect(() => {
    if (!keyReady) {
      setPubkey(null);
      return;
    }
    let cancelled = false;
    getPublicKeyHex()
      .then((hex) => {
        if (!cancelled) setPubkey(hex);
      })
      .catch(() => {
        if (!cancelled) setPubkey(null);
      });
    return () => {
      cancelled = true;
    };
  }, [keyReady, keyVersion]);

  // プレビュー URL の後片付け（アンマウント時）。
  useEffect(() => {
    return () => {
      mountedRef.current = false;
      for (const photo of photosRef.current) {
        URL.revokeObjectURL(photo.previewUrl);
        if (photo.revivedUrl !== null) URL.revokeObjectURL(photo.revivedUrl);
      }
      for (const media of genMediaRef.current) {
        URL.revokeObjectURL(media.previewUrl);
      }
    };
  }, []);

  // 退色復活の補正後プレビュー生成。トグル ON で補正済みがまだ無い写真について、
  // 前処理フックで補正し、結果ファイルとプレビュー URL を控える（投稿時にも
  // そのまま使う）。同じ写真の処理は previewProcessingRef で二重に走らせない。
  // 補正に失敗した写真は reviveFailed を立てて控えめな表示に留め、自動では
  // 再試行しない（投稿時は handleSubmit 側でかけ直し、そこで失敗すれば
  // エラーになる。トグルを切り替えたら再試行できる）。
  useEffect(() => {
    for (const photo of photos) {
      if (!photo.revive || photo.revivedFile !== null || photo.reviveFailed) continue;
      const key = photo.previewUrl;
      if (previewProcessingRef.current.has(key)) continue;
      previewProcessingRef.current.add(key);
      const target = photo;
      preprocessImage(target.file, { fadeRecovery: true })
        .then((processed) => {
          if (processed === target.file) return;
          const url = URL.createObjectURL(processed);
          if (!mountedRef.current) {
            URL.revokeObjectURL(url);
            return;
          }
          setPhotos((prev) => {
            // 処理中に取り消されていたら、行き場のない URL を解放して捨てる。
            if (!prev.some((p) => p.previewUrl === target.previewUrl)) {
              URL.revokeObjectURL(url);
              return prev;
            }
            return prev.map((p) => {
              if (p.previewUrl !== target.previewUrl) return p;
              // URL の差し替え時は旧 URL を解放する（リーク防止）。
              if (p.revivedUrl !== null) URL.revokeObjectURL(p.revivedUrl);
              return { ...p, revivedFile: processed, revivedUrl: url };
            });
          });
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setPhotos((prev) =>
            prev.map((p) =>
              p.previewUrl === target.previewUrl ? { ...p, reviveFailed: true } : p,
            ),
          );
        })
        .finally(() => {
          previewProcessingRef.current.delete(key);
        });
    }
  }, [photos]);

  // 顔検出（probe）。写真ごとに1回だけ、デコード＋縮小した画像で検出し、
  // 処理後寸法と検出枠を控える。矩形の座標系は、退色復活の有無によらず
  // 「長辺上限に縮小した元画像」と一致する（退色復活も顔マスクも同じ
  // 縮小規則を使うため）。検出に失敗しても投稿は止めず、手動追加で
  // 受けられるよう detectState に残すだけにする。
  useEffect(() => {
    for (const photo of photos) {
      if (photo.detectState !== "running") continue;
      const key = photo.previewUrl;
      if (probeProcessingRef.current.has(key)) continue;
      probeProcessingRef.current.add(key);
      const target = photo;
      probeImageFile(target.file)
        .then((probe) => {
          if (!mountedRef.current) return;
          const detected: MaskBox[] = (probe.faces ?? []).map((rect) => ({
            id: maskBoxIdRef.current++,
            rect,
            source: "detected" as const,
            enabled: true,
          }));
          setPhotos((prev) =>
            prev.map((p) => {
              if (p.previewUrl !== target.previewUrl) return p;
              return {
                ...p,
                maskSize: { width: probe.width, height: probe.height },
                // probe 中に手動で足された枠は残し、検出枠と差し替える。
                maskBoxes: [
                  ...p.maskBoxes.filter((b) => b.source === "manual"),
                  ...detected,
                ],
                detectState: probe.faces === null ? "unavailable" : "done",
              };
            }),
          );
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setPhotos((prev) =>
            prev.map((p) =>
              p.previewUrl === target.previewUrl ? { ...p, detectState: "failed" } : p,
            ),
          );
        })
        .finally(() => {
          probeProcessingRef.current.delete(key);
        });
    }
  }, [photos]);

  function handlePlaceChange(next: string) {
    setPlaceId(next);
    setPlacePin(null);
    setPhase({ status: "idle" });
  }

  /** 場所の選択肢の変更。「場所を追加する」が選ばれたら選択は変えず、登録フォームを開く。 */
  function handlePlaceSelect(next: string) {
    if (next === ADD_PLACE_VALUE) {
      setShowAddPlace(true);
      return;
    }
    handlePlaceChange(next);
  }

  /** 場所の登録が終わったら、その場所を選択した状態で投稿に戻る。 */
  function handlePlaceAdded(newPlace: Place) {
    setPlaces((prev) =>
      prev.some((candidate) => candidate.id === newPlace.id) ? prev : [...prev, newPlace],
    );
    setShowAddPlace(false);
    handlePlaceChange(newPlace.id);
  }

  function handleFilesSelected(list: FileList | null) {
    if (list === null) return;
    const added: SelectedPhoto[] = [...list].map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
      revive: true,
      revivedFile: null,
      revivedUrl: null,
      reviveFailed: false,
      mask: true,
      maskBoxes: [],
      maskSize: null,
      detectState: "running",
      exifDate: null,
      exifGps: null,
      takenDate: "",
      dateEdited: false,
    }));
    if (added.length === 0) return;
    setPhotos((prev) => [...prev, ...added]);
    setPhase({ status: "idle" });
    // EXIF は再エンコード（退色復活・顔マスク）で消えるため、原本から
    // 選択直後に読む。日付があれば年だけを取り出して初期値として採用
    // する（利用者が先に手入力していたら上書きしない）。GPS は場所の
    // ピンの候補提示にだけ使う（写真には付けない）。日付・GPS とも
    // 任意の材料なので、読み取りの成否で投稿は止めない（顔検出のような
    // 送信ガードは付けない）。
    for (const target of added) {
      readPhotoExif(target.file)
        .then((exif) => {
          if (!mountedRef.current) return;
          const exifYear =
            exif.takenDate !== null ? photoYearFromTaken(exif.takenDate) : null;
          if (exifYear === null && exif.gps === null) return;
          setPhotos((prev) =>
            prev.map((p) => {
              if (p.previewUrl !== target.previewUrl) return p;
              const next: SelectedPhoto = { ...p, exifGps: exif.gps ?? p.exifGps };
              if (exifYear !== null) {
                next.exifDate = exifYear;
                next.takenDate = p.dateEdited ? p.takenDate : exifYear;
              }
              return next;
            }),
          );
        })
        .catch(() => {
          // readPhotoExif は throw しない設計だが、念のため握る。
        });
    }
  }

  /** 生成物のファイル選択。前処理は一切かけず、動画は長さだけ読み取る。 */
  function handleGenFilesSelected(list: FileList | null) {
    if (list === null) return;
    const added: SelectedMedia[] = [...list].map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
      isVideo: file.type.startsWith("video/"),
      durationSec: null,
    }));
    if (added.length === 0) return;
    setGenMedia((prev) => [...prev, ...added]);
    setPhase({ status: "idle" });
    // 動画の長さは時間チップ（imeta の duration）の材料。読めなくても
    // 投稿は止めない（任意の材料）。
    for (const target of added) {
      if (!target.isVideo) continue;
      readVideoDurationSec(target.file)
        .then((durationSec) => {
          if (!mountedRef.current || durationSec === null) return;
          setGenMedia((prev) =>
            prev.map((m) =>
              m.previewUrl === target.previewUrl ? { ...m, durationSec } : m,
            ),
          );
        })
        .catch(() => {
          // 長さは任意の材料。失敗しても何もしない。
        });
    }
  }

  function handleRemoveGenMedia(index: number) {
    setGenMedia((prev) => {
      const target = prev[index];
      if (target !== undefined) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }

  /** 投稿するものの切り替え。フェーズだけ戻し、両側の入力は保持する。 */
  function handleKindChange(next: PostKind) {
    setPostKind(next);
    setPhase({ status: "idle" });
  }

  function handleDateChange(index: number, value: string) {
    // 年欄はテキスト入力（4桁）。入力途中の値もそのまま保持し、送信時に
    // 検証を通った年だけを載せる（不正な年は保存しない。events.ts でも
    // 同じ検証がかかる）。
    setPhotos((prev) =>
      prev.map((p, i) => (i === index ? { ...p, takenDate: value, dateEdited: true } : p)),
    );
  }

  function handleUseExifDate(index: number) {
    setPhotos((prev) =>
      prev.map((p, i) =>
        i === index && p.exifDate !== null
          ? { ...p, takenDate: p.exifDate, dateEdited: true }
          : p,
      ),
    );
  }

  function handleRemovePhoto(index: number) {
    setPhotos((prev) => {
      const target = prev[index];
      if (target !== undefined) {
        URL.revokeObjectURL(target.previewUrl);
        if (target.revivedUrl !== null) URL.revokeObjectURL(target.revivedUrl);
      }
      return prev.filter((_, i) => i !== index);
    });
  }

  function handleToggleRevive(index: number) {
    // 失敗フラグは切り替えで落とす（ON に戻したらプレビュー生成を再試行できる）。
    setPhotos((prev) =>
      prev.map((p, i) => (i === index ? { ...p, revive: !p.revive, reviveFailed: false } : p)),
    );
  }

  function handleToggleMask(index: number) {
    setPhotos((prev) => prev.map((p, i) => (i === index ? { ...p, mask: !p.mask } : p)));
  }

  function handleToggleMaskBox(index: number, boxId: number) {
    setPhotos((prev) =>
      prev.map((p, i) =>
        i === index
          ? {
              ...p,
              maskBoxes: p.maskBoxes.map((b) =>
                b.id === boxId ? { ...b, enabled: !b.enabled } : b,
              ),
            }
          : p,
      ),
    );
  }

  function handleRemoveMaskBox(index: number, boxId: number) {
    setPhotos((prev) =>
      prev.map((p, i) =>
        i === index ? { ...p, maskBoxes: p.maskBoxes.filter((b) => b.id !== boxId) } : p,
      ),
    );
  }

  /**
   * マスク確認用プレビューのタップで、その位置に手動の枠を足す。
   * タップ位置は表示上の割合から処理後画像の座標へ換算し、顔らしい
   * 大きさ（幅は画像幅の約22%、縦長）の枠を中心に置く。足したら
   * マスタも ON にする（足した枠がそのまま効くように）。
   */
  function handleAddManualBox(index: number, event: React.MouseEvent<HTMLImageElement>) {
    const photo = photos[index];
    if (photo === undefined || photo.maskSize === null) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    const fx = (event.clientX - bounds.left) / bounds.width;
    const fy = (event.clientY - bounds.top) / bounds.height;
    const { width: imageWidth, height: imageHeight } = photo.maskSize;
    const width = Math.max(8, Math.round(imageWidth * 0.22));
    const height = Math.round(width * 1.25);
    const rect = clipRectToImage(
      {
        x: Math.round(fx * imageWidth - width / 2),
        y: Math.round(fy * imageHeight - height / 2),
        width,
        height,
      },
      imageWidth,
      imageHeight,
    );
    if (rect === null) return;
    const box: MaskBox = {
      id: maskBoxIdRef.current++,
      rect,
      source: "manual",
      enabled: true,
    };
    setPhotos((prev) =>
      prev.map((p, i) =>
        i === index ? { ...p, mask: true, maskBoxes: [...p.maskBoxes, box] } : p,
      ),
    );
  }

  /** 生成物の送信。前処理は一切かけず、そのままアップロードして印付きで公開する。 */
  async function handleSubmitGenerated() {
    if (place === undefined || genMedia.length === 0 || working || submittingRef.current) return;
    submittingRef.current = true;
    try {
      const images: PostImage[] = [];
      for (let i = 0; i < genMedia.length; i++) {
        const media = genMedia[i] as SelectedMedia;
        setPhase({
          status: "working",
          label: `画像・動画を送っています（${i + 1}／${genMedia.length}点）…`,
        });
        // 動画の長さは選択直後に読み取るが、送信までに間に合っていない
        // 場合はここで読み直す（読めなければ無しで送る）。
        let durationSec = media.durationSec;
        if (media.isVideo && durationSec === null) {
          durationSec = await readVideoDurationSec(media.file).catch(() => null);
        }
        const uploaded = await uploadImage(media.file);
        images.push({
          url: uploaded.url,
          mime: uploaded.mime === "" ? media.file.type || undefined : uploaded.mime,
          durationSec: durationSec ?? undefined,
        });
      }
      setPhase({ status: "working", label: "投稿を公開しています…" });
      const template = buildPhotoPostTemplate({
        placeId: place.id,
        caption,
        images,
        generated: true,
      });
      const signed = await signTemplate(template);
      await publishEvent(signed);
      notifyContentChanged();
      setPhase({ status: "done" });
    } catch (error) {
      setPhase({
        status: "error",
        message:
          error instanceof Error ? error.message : "投稿に失敗しました。もう一度お試しください。",
      });
    } finally {
      submittingRef.current = false;
    }
  }

  async function handleSubmit() {
    if (postKind === "generated") {
      await handleSubmitGenerated();
      return;
    }
    if (place === undefined || photos.length === 0 || working || submittingRef.current) return;
    // 顔検出が終わっていない写真がある間は送信しない（ボタンの無効化と
    // 同じ条件のガード。検出結果を見ずにマスク無しで公開させない）。
    if (photos.some((p) => p.detectState === "running")) return;
    submittingRef.current = true;
    try {
      const images: PostImage[] = [];
      for (let i = 0; i < photos.length; i++) {
        const photo = photos[i] as SelectedPhoto;
        setPhase({ status: "working", label: `写真を送っています（${i + 1}／${photos.length}枚）…` });
        // 退色復活 ON: 補正済みがあればそれを、無ければ（プレビュー生成に
        // 失敗していた場合）ここでかけ直す。OFF: 元のまま送る。
        let processed = photo.revive
          ? (photo.revivedFile ?? (await preprocessImage(photo.file, { fadeRecovery: true })))
          : photo.file;
        // 顔マスク: マスタ ON で有効な枠があれば、前処理フックを通して
        // 「退色復活 → 顔マスク」の順で焼き込んでから送る。枠が1つも
        // 有効でない写真はマスク無しで送る（利用者が個別に外した場合）。
        const enabledRects = photo.mask
          ? photo.maskBoxes.filter((b) => b.enabled).map((b) => b.rect)
          : [];
        if (enabledRects.length > 0) {
          processed = await preprocessImage(processed, { faceMaskRects: enabledRects });
        }
        const uploaded = await uploadImage(processed);
        images.push({
          url: uploaded.url,
          mime: uploaded.mime === "" ? undefined : uploaded.mime,
          // 撮影年は任意項目。検証を通った年だけを載せる（不正値は保存しない）。
          date: isValidPhotoYear(photo.takenDate) ? photo.takenDate : undefined,
        });
      }
      setPhase({ status: "working", label: "投稿を公開しています…" });
      const template = buildPhotoPostTemplate({
        placeId: place.id,
        caption,
        images,
        // 場所のピン: ピン設定の欄が出ている場所で、利用者がピンを
        // 置いた場合だけ、その座標を場所のピンとして投稿に残す。
        placeLocation: showPinSection ? placePin : null,
      });
      const signed = await signTemplate(template);
      await publishEvent(signed);
      // 投稿が公開されたら、他のパネル（場所のフィードやマイページの
      // 自分の投稿）が表示時に読み直せるよう、内容の変更を通知する。
      notifyContentChanged();
      if (showPinSection && placePin !== null) {
        // 自分の投稿でこの場所にピンが立った。以後の表示では欄を出さない
        // （導出の控えをその場で更新する）。
        const adoptedPin = placePin;
        setDerivedPins((prev) => {
          const next = new Map(prev ?? []);
          next.set(place.id, adoptedPin);
          return next;
        });
        setPlacePin(null);
      }
      setPhase({ status: "done" });
    } catch (error) {
      setPhase({
        status: "error",
        message:
          error instanceof Error ? error.message : "投稿に失敗しました。もう一度お試しください。",
      });
    } finally {
      submittingRef.current = false;
    }
  }

  function handleReset() {
    for (const photo of photos) {
      URL.revokeObjectURL(photo.previewUrl);
      if (photo.revivedUrl !== null) URL.revokeObjectURL(photo.revivedUrl);
    }
    for (const media of genMedia) {
      URL.revokeObjectURL(media.previewUrl);
    }
    setPhotos([]);
    setGenMedia([]);
    setCaption("");
    setPlacePin(null);
    setPhase({ status: "idle" });
  }

  if (!keyReady) {
    return (
      <KeySetup
        onReady={() => setKeyReady(true)}
        nip07Available={nip07Available}
      />
    );
  }

  if (phase.status === "done" && place !== undefined) {
    return (
      <div className="post-card">
        <p className="post-done-title">投稿しました。</p>
        <p className="post-note">
          {postKind === "generated"
            ? "画像・動画は Nostr に公開されました。反映には少し時間がかかることがあります。"
            : "写真は Nostr に公開されました。反映には少し時間がかかることがあります。"}
        </p>
        <p>
          <a className="post-place-link" href={placePageHref(place)}>
            {place.name}のページを見る
          </a>
        </p>
        <button type="button" className="post-secondary" onClick={handleReset}>
          続けて投稿する
        </button>
      </div>
    );
  }

  return (
    <div className="post-card">
      {pubkey !== null && (
        <p className="post-note">
          投稿者: {shortPubkey(pubkey)}
          {isNip07Enabled() ? "（ブラウザ拡張の鍵で署名します）" : ""}
        </p>
      )}

      <label className="post-label" htmlFor="post-place">
        場所
      </label>
      <select
        id="post-place"
        className="post-select"
        value={placeId}
        onChange={(e) => handlePlaceSelect(e.target.value)}
        disabled={working}
      >
        {place === undefined && <option value={placeId}>読み込んでいます…</option>}
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.eraNote !== "" ? `${p.name}（${p.eraNote}）` : p.name}
          </option>
        ))}
        <option value={ADD_PLACE_VALUE}>場所を追加する</option>
      </select>

      {showAddPlace && (
        <AddPlaceForm
          initialPin={exifCandidate}
          onAdded={handlePlaceAdded}
          onCancel={() => setShowAddPlace(false)}
        />
      )}

      <span className="post-label">投稿するもの</span>
      <div className="post-kind" role="group" aria-label="投稿するもの">
        <button
          type="button"
          className={`post-kind-btn${postKind === "photo" ? " is-on" : ""}`}
          aria-pressed={postKind === "photo"}
          onClick={() => handleKindChange("photo")}
          disabled={working}
        >
          写真
        </button>
        <button
          type="button"
          className={`post-kind-btn${postKind === "generated" ? " is-on" : ""}`}
          aria-pressed={postKind === "generated"}
          onClick={() => handleKindChange("generated")}
          disabled={working}
        >
          生成（AI）
        </button>
      </div>

      {postKind === "generated" ? (
        <>
          <span className="post-label">画像・動画</span>
          <label className="post-file-button">
            画像・動画を選ぶ
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              className="post-file-input"
              aria-label="画像・動画を選ぶ"
              onChange={(e) => {
                handleGenFilesSelected(e.target.files);
                e.target.value = "";
              }}
              disabled={working}
            />
          </label>
          <p className="post-note">
            AIで生成した画像・動画は、場所のページで写真とは分け、「AI生成」の印を付けて並びます。
          </p>
          {genMedia.length > 0 && (
            <div className="post-photos">
              {genMedia.map((media, index) => (
                <figure className="post-preview" key={media.previewUrl}>
                  {media.isVideo ? (
                    <video src={media.previewUrl} controls preload="metadata" playsInline />
                  ) : (
                    <img src={media.previewUrl} alt={`選択した生成物 ${index + 1}`} />
                  )}
                  <button
                    type="button"
                    className="post-preview-remove"
                    aria-label={`生成物 ${index + 1} を取り消す`}
                    onClick={() => handleRemoveGenMedia(index)}
                    disabled={working}
                  >
                    ×
                  </button>
                </figure>
              ))}
            </div>
          )}
        </>
      ) : (
      <>
      <span className="post-label">写真</span>
      <label className="post-file-button">
        写真を選ぶ
        <input
          type="file"
          accept="image/*"
          multiple
          className="post-file-input"
          aria-label="写真を選ぶ"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = "";
          }}
          disabled={working}
        />
      </label>
      {photos.length > 0 && (
        <>
          <p className="post-note">
            退色復活は、色あせた写真の色かぶりを取り除き、元の色味を取り戻す処理です。
            AI が新しい色を足すものではありません。写真ごとに切れます。
          </p>
          <p className="post-note">
            顔マスクは、写っている人の顔にモザイクをかける処理です（既定で有効）。
            検出された顔は最初からマスクされ、同意のある顔などは枠ごとに外せます。
          </p>
          <p className="post-note">
            撮影年は写真ごとに付けられます（任意・年だけ）。写真の EXIF に日付があれば年を取り込みます。
          </p>
          <div className="post-photos">
            {photos.map((photo, index) => (
              <div className="post-photo" key={photo.previewUrl}>
                <div className="post-photo-pair">
                  <figure className="post-preview">
                    <img src={photo.previewUrl} alt={`選択した写真 ${index + 1}（補正前）`} />
                    <figcaption className="post-preview-caption">補正前</figcaption>
                    <button
                      type="button"
                      className="post-preview-remove"
                      aria-label={`写真 ${index + 1} を取り消す`}
                      onClick={() => handleRemovePhoto(index)}
                      disabled={working}
                    >
                      ×
                    </button>
                  </figure>
                  {photo.revive && photo.revivedUrl !== null && (
                    <figure className="post-preview">
                      <img
                        src={photo.revivedUrl}
                        alt={`選択した写真 ${index + 1}（退色復活の補正後）`}
                      />
                      <figcaption className="post-preview-caption">補正後</figcaption>
                    </figure>
                  )}
                  {photo.revive && photo.revivedUrl === null && (
                    <figure className="post-preview">
                      <div className="post-preview-placeholder">
                        {photo.reviveFailed
                          ? "補正後プレビューを作れませんでした"
                          : "補正後を生成中…"}
                      </div>
                      <figcaption className="post-preview-caption">補正後</figcaption>
                    </figure>
                  )}
                </div>
                <label className="post-revive-toggle">
                  <input
                    type="checkbox"
                    checked={photo.revive}
                    onChange={() => handleToggleRevive(index)}
                    disabled={working}
                    aria-label={`写真 ${index + 1} の退色復活`}
                  />
                  退色復活
                </label>
                <div className="post-date">
                  <label className="post-label" htmlFor={`post-date-${index}`}>
                    撮影年（任意）
                  </label>
                  <input
                    id={`post-date-${index}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    placeholder="例: 1995"
                    className="post-date-input"
                    value={photo.takenDate}
                    onChange={(e) => handleDateChange(index, e.target.value)}
                    disabled={working}
                    aria-label={`写真 ${index + 1} の撮影年`}
                  />
                  {photo.takenDate !== "" && !isValidPhotoYear(photo.takenDate) && (
                    <p className="post-note">
                      年は4桁で入力してください。このままでは撮影年なしで投稿されます。
                    </p>
                  )}
                  {photo.exifDate !== null && photo.takenDate !== photo.exifDate && (
                    <button
                      type="button"
                      className="post-secondary post-date-exif"
                      onClick={() => handleUseExifDate(index)}
                      disabled={working}
                    >
                      EXIF の年（{formatTakenYear(photo.exifDate)}）を使う
                    </button>
                  )}
                  {photo.exifDate !== null && photo.takenDate === photo.exifDate && (
                    <p className="post-note">EXIF の年を使っています。</p>
                  )}
                </div>
                <div className="post-mask">
                  <label className="post-revive-toggle">
                    <input
                      type="checkbox"
                      checked={photo.mask}
                      onChange={() => handleToggleMask(index)}
                      disabled={working}
                      aria-label={`写真 ${index + 1} の顔マスク`}
                    />
                    顔マスク
                  </label>
                  <p className="post-note">{maskStatusText(photo)}</p>
                  {photo.detectState === "unavailable" && (
                    <p className="post-note">
                      自動検出はこのブラウザで使えません。下の写真をタップして、手動でマスクを足せます。
                    </p>
                  )}
                  {photo.detectState === "failed" && (
                    <p className="post-note">
                      顔の検出に失敗しました。下の写真をタップして、手動でマスクを足せます。
                    </p>
                  )}
                  <div className="post-mask-stage">
                    <img
                      src={photo.previewUrl}
                      alt={`選択した写真 ${index + 1}（顔マスクの確認）`}
                      onClick={(e) => handleAddManualBox(index, e)}
                    />
                    {photo.maskSize !== null &&
                      photo.maskBoxes.map((box) => (
                        <button
                          type="button"
                          key={box.id}
                          className={`post-mask-box${box.enabled && photo.mask ? " is-on" : ""}`}
                          style={boxStyle(photo, box)}
                          aria-label={`${boxLabel(photo, box)} のマスクを${box.enabled ? "外す" : "付ける"}`}
                          onClick={() => handleToggleMaskBox(index, box.id)}
                          disabled={working}
                        />
                      ))}
                  </div>
                  <p className="post-note">
                    写真をタップすると、その場所にマスクを足せます。枠をタップすると、その顔のマスクを付け外しできます。
                  </p>
                  {photo.maskBoxes.length > 0 && (
                    <ul className="post-mask-boxes">
                      {photo.maskBoxes.map((box) => (
                        <li key={box.id}>
                          <label className="post-mask-box-toggle">
                            <input
                              type="checkbox"
                              checked={box.enabled}
                              onChange={() => handleToggleMaskBox(index, box.id)}
                              disabled={working}
                              aria-label={`${boxLabel(photo, box)} のマスク`}
                            />
                            {boxLabel(photo, box)}
                          </label>
                          {box.source === "manual" && (
                            <button
                              type="button"
                              className="post-mask-box-remove"
                              onClick={() => handleRemoveMaskBox(index, box.id)}
                              disabled={working}
                              aria-label={`${boxLabel(photo, box)} を削除`}
                            >
                              削除
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      </>
      )}

      {showPinSection && place !== undefined && (
        <div className="post-pin">
          <span className="post-label">場所のピン（任意）</span>
          <p className="post-note">
            「{place.name}」にはまだピンがありません。ピンを置くと、この場所が地図に出るようになります。置かなければ、今回は設定されません。
          </p>
          {exifCandidate !== null &&
            (placePin === null ||
              placePin.lat !== exifCandidate.lat ||
              placePin.lng !== exifCandidate.lng) && (
              <p className="post-note">
                写真の位置情報から候補があります（緯度,経度 ={" "}
                {formatPlaceLocationValue(exifCandidate.lat, exifCandidate.lng)}）。
                <button
                  type="button"
                  className="post-secondary"
                  onClick={() => setPlacePin(exifCandidate)}
                  disabled={working}
                >
                  この座標をピンにする
                </button>
              </p>
            )}
          {exifCandidate !== null &&
            placePin !== null &&
            placePin.lat === exifCandidate.lat &&
            placePin.lng === exifCandidate.lng && (
              <p className="post-note">
                写真の位置情報の候補をピンにしています。下の地図で調整できます。
              </p>
            )}
          <PlacePinPicker pin={placePin} centerHint={exifCandidate} onChange={setPlacePin} />
          {placePin !== null ? (
            <p className="post-note">
              ピン（緯度,経度）: {formatPlaceLocationValue(placePin.lat, placePin.lng)}
              <button
                type="button"
                className="post-text-button"
                onClick={() => setPlacePin(null)}
                disabled={working}
              >
                ピンを外す
              </button>
            </p>
          ) : (
            <p className="post-note">地図をタップするとピンを置けます。ピンはドラッグで動かせます。</p>
          )}
        </div>
      )}

      <label className="post-label" htmlFor="post-caption">
        一言（任意）
      </label>
      <textarea
        id="post-caption"
        className="post-textarea"
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="いつの写真か、思い出など"
        rows={3}
        disabled={working}
      />

      {phase.status === "working" && <p className="post-note">{phase.label}</p>}
      {phase.status === "error" && <p className="post-error">{phase.message}</p>}
      {postKind === "photo" && detecting && (
        <p className="post-note">顔の検出が終わるまで投稿できません。</p>
      )}

      <button
        type="button"
        className="post-submit"
        onClick={handleSubmit}
        disabled={
          working ||
          place === undefined ||
          (postKind === "photo"
            ? detecting || photos.length === 0
            : genMedia.length === 0)
        }
      >
        投稿する
      </button>

      {!isNip07Enabled() && <NsecBackup />}
    </div>
  );
}

