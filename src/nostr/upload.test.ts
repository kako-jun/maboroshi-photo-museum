import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOSTR_BUILD_UPLOAD_URL } from "./constants.ts";
import { generateAndStoreSecretKey } from "./keys.ts";
import { uploadImage } from "./upload.ts";

const UPLOADED_URL = "https://image.nostr.build/0123abcd.jpg";

function makeFile(): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff])], "photo.jpg", { type: "image/jpeg" });
}

function okResponse(): Response {
  return new Response(JSON.stringify({ status: "success", data: [{ url: UPLOADED_URL }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("uploadImage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    // 署名に使うローカル鍵を用意する（値はダミー生成でよい）。
    generateAndStoreSecretKey();
  });
  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("NIP-98 認証ヘッダ付きで POST し、URL と MIME を返す", async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchMock);

    const result = await uploadImage(makeFile());
    expect(result).toEqual({ url: UPLOADED_URL, mime: "image/jpeg" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe(NOSTR_BUILD_UPLOAD_URL);
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("file")).toBeInstanceOf(File);

    const auth = (init.headers as Record<string, string>).Authorization ?? "";
    expect(auth.startsWith("Nostr ")).toBe(true);
    const authEvent = JSON.parse(atob(auth.slice("Nostr ".length))) as {
      kind: number;
      tags: string[][];
      pubkey: string;
      sig: string;
    };
    expect(authEvent.kind).toBe(27235);
    expect(authEvent.tags).toContainEqual(["u", NOSTR_BUILD_UPLOAD_URL]);
    expect(authEvent.tags).toContainEqual(["method", "POST"]);
    expect(authEvent.pubkey).toMatch(/^[0-9a-f]{64}$/);
    expect(authEvent.sig).toMatch(/^[0-9a-f]{128}$/);
  });

  it("HTTP エラーなら throw する", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 500 })),
    );
    await expect(uploadImage(makeFile())).rejects.toThrow(/500/);
  });

  it("レスポンスに URL が無ければ throw する", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ status: "success", data: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    await expect(uploadImage(makeFile())).rejects.toThrow();
  });
});
