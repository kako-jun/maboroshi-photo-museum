// Nostr 関連の定数。リレー・タグ・アップロード先を一元管理する（hanoba と同じ構成）。

/** 検索（NIP-50 全文検索）に使うリレー。本文ハッシュタグの集約に使う。 */
export const SEARCH_RELAYS = ["wss://search.nos.today"] as const;

/** 一般の publish / subscribe 用リレー。 */
export const GENERAL_RELAYS = ["wss://relay.damus.io", "wss://nos.lol"] as const;

/** 全リレー（検索＋一般）。publish はここ全体へ送る。 */
export const RELAYS = [...SEARCH_RELAYS, ...GENERAL_RELAYS];

/** まぼろし写真館の投稿を識別する必須タグ値。フィードの絞り込みと keep-relay の蓄積対象に使う。 */
export const TAG_MABOROSHI = "maboroshi-photo-museum";

/** client タグの値。可視性には影響しない。 */
export const CLIENT_NAME = "maboroshi-photo-museum";

/** nostr.build の画像アップロードエンドポイント（NIP-98 認証）。EXIF はサーバ側で自動削除。 */
export const NOSTR_BUILD_UPLOAD_URL = "https://nostr.build/api/v2/upload/files";
