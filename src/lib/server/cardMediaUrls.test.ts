import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: {} }));
import { CARD_MEDIA_SIGNED_URL_TTL_SECONDS, CardMediaSigningError, isSafeCardMediaStoragePath, signAuthorizedCardMediaUrls } from "./cardMediaUrls";

function signer({ image = [], audio = [], imageError = null, audioError = null }: {
    image?: Array<{ path: string; signedUrl: string }>;
    audio?: Array<{ path: string; signedUrl: string }>;
    imageError?: { code: string } | null;
    audioError?: { code: string } | null;
} = {}) {
    const createSignedUrls = vi.fn((paths: string[], expiresIn: number) => Promise.resolve({
        data: paths[0]?.includes("image") || paths.includes("legacy-image.webp") ? image : audio,
        error: paths[0]?.includes("image") || paths.includes("legacy-image.webp") ? imageError : audioError,
        expiresIn,
    }));
    return { storage: { from: vi.fn(() => ({ createSignedUrls })) } };
}

describe("card media signer", () => {
    beforeEach(() => {
        process.env.SUPABASE_STORAGE_BUCKET = "card-images";
    });
    it("signs only paths from authorized card rows, including a historic root-level image", async () => {
        const client = signer({
            image: [{ path: "legacy-image.webp", signedUrl: "https://storage.test/image-token" }],
            audio: [{ path: "owner/card-1-1.m4a", signedUrl: "https://storage.test/audio-token" }],
        });
        const result = await signAuthorizedCardMediaUrls([
            { id: "card-1", image_path: "legacy-image.webp", audio_path: "owner/card-1-1.m4a" },
        ], { ownerKey: "owner", signer: client, legacyImageLookup: async () => [{ card_id: "card-1", owner_key: "owner", image_path: "legacy-image.webp" }], expiresIn: CARD_MEDIA_SIGNED_URL_TTL_SECONDS });

        expect(result["card-1"]).toMatchObject({
            imageUrl: "https://storage.test/image-token",
            audioUrl: "https://storage.test/audio-token",
        });
        expect(Date.parse(result["card-1"].expiresAt)).toBeGreaterThan(Date.now());
        expect(client.storage.from).toHaveBeenCalledWith("card-images");
        expect(client.storage.from).toHaveBeenCalledWith("card-audio");
    });

    it("fails closed when a signing response is incomplete", async () => {
        const client = signer({ image: [] });
        await expect(signAuthorizedCardMediaUrls([{ id: "card-1", image_path: "owner/image.webp" }], { ownerKey: "owner", signer: client }))
            .rejects.toBeInstanceOf(CardMediaSigningError);
    });

    it("does not accept URL-like or traversal storage values even when they appear in a row", async () => {
        expect(isSafeCardMediaStoragePath("legacy-image.webp")).toBe(true);
        expect(isSafeCardMediaStoragePath("owner/image.webp")).toBe(true);
        expect(isSafeCardMediaStoragePath("../other-user/file.webp")).toBe(false);
        expect(isSafeCardMediaStoragePath("https://example.test/file.webp")).toBe(false);

        await expect(signAuthorizedCardMediaUrls([{ id: "card-1", image_path: "../other-user/file.webp" }], { ownerKey: "owner", signer: signer() }))
            .rejects.toBeInstanceOf(CardMediaSigningError);
    });

    it("refuses known foreign image and audio paths in an owned card before signing", async () => {
        for (const field of ["image_path", "audio_path"] as const) {
            const client = signer();
            await expect(signAuthorizedCardMediaUrls(
                [{ id: "card-1", [field]: "other-owner/private.webp" }],
                { ownerKey: "owner", signer: client },
            )).rejects.toBeInstanceOf(CardMediaSigningError);
            expect(client.storage.from).not.toHaveBeenCalled();
        }
    });

    it("quarantines unmatched legacy images without signing them", async () => {
        for (const authorizations of [[],
            [{ card_id: "other-card", owner_key: "owner", image_path: "legacy-image.webp" }],
            [{ card_id: "card-1", owner_key: "owner", image_path: "other.webp" }],
            [{ card_id: "card-1", owner_key: "other-owner", image_path: "legacy-image.webp" }]]) {
            const client = signer();
            const result = await signAuthorizedCardMediaUrls(
                [{ id: "card-1", image_path: "legacy-image.webp" }],
                { ownerKey: "owner", signer: client, legacyImageLookup: async () => authorizations },
            );
            expect(result["card-1"].imageUrl).toBeNull();
            expect(client.storage.from).not.toHaveBeenCalled();
        }
        await expect(signAuthorizedCardMediaUrls(
            [{ id: "card-1", image_path: "legacy-image.webp" }],
            { ownerKey: "owner", signer: signer(), legacyImageLookup: async () => { throw new Error("lookup unavailable"); } },
        )).rejects.toThrow();
    });

    it("keeps a quarantined card isolated even when another card is authorized for the same object", async () => {
        const client = signer({
            image: [
                { path: "legacy-image.webp", signedUrl: "https://storage.test/legacy-token" },
                { path: "owner/image.webp", signedUrl: "https://storage.test/image-token" },
            ],
            audio: [{ path: "owner/audio.m4a", signedUrl: "https://storage.test/audio-token" }],
        });
        const result = await signAuthorizedCardMediaUrls([
            { id: "reviewed", image_path: "legacy-image.webp" },
            { id: "quarantined", image_path: "legacy-image.webp", audio_path: "owner/audio.m4a" },
            { id: "modern", image_path: "owner/image.webp" },
        ], { ownerKey: "owner", signer: client, legacyImageLookup: async () => [
            { card_id: "reviewed", owner_key: "owner", image_path: "legacy-image.webp" },
        ] });
        expect(result.reviewed.imageUrl).toBe("https://storage.test/legacy-token");
        expect(result.quarantined.imageUrl).toBeNull();
        expect(result.quarantined.audioUrl).toBe("https://storage.test/audio-token");
        expect(result.modern.imageUrl).toBe("https://storage.test/image-token");
    });

    it("fails the mixed batch when the signer or authorization lookup is unavailable", async () => {
        const rows = [{ id: "modern", image_path: "owner/image.webp" }, { id: "legacy", image_path: "legacy-image.webp" }];
        await expect(signAuthorizedCardMediaUrls(rows, {
            ownerKey: "owner", signer: signer(), legacyImageLookup: async () => { throw new Error("database offline"); },
        })).rejects.toThrow("database offline");
        await expect(signAuthorizedCardMediaUrls(rows, {
            ownerKey: "owner", signer: signer({ imageError: { code: "storage_down" } }), legacyImageLookup: async () => [],
        })).rejects.toBeInstanceOf(CardMediaSigningError);
    });

    it("never signs root-level audio", async () => {
        const client = signer();
        await expect(signAuthorizedCardMediaUrls(
            [{ id: "card-1", audio_path: "old-audio.m4a" }],
            { ownerKey: "owner", signer: client },
        )).rejects.toBeInstanceOf(CardMediaSigningError);
        expect(client.storage.from).not.toHaveBeenCalled();
    });
});
