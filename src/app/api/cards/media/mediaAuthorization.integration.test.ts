import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
    currentUser: "",
    cards: [] as Array<{ id: string; owner_key: string; image_path: string | null; audio_path: string | null }>,
    legacy: [] as Array<{ card_id: string; owner_key: string; image_path: string }>,
    signedPaths: [] as string[],
}));

vi.mock("@/lib/api/auth", () => ({ requireUser: async () => ({ user: { id: fixture.currentUser }, response: null }) }));
vi.mock("@/lib/supabaseServer", () => ({
    supabaseServer: {
        from: (table: string) => {
            if (table !== "cards" && table !== "legacy_card_image_authorizations") throw new Error(`unexpected table: ${table}`);
            let owner = "";
            const query = {
                select: () => query,
                eq: (_column: string, value: string) => { owner = value; return query; },
                in: async (_column: string, ids: string[]) => ({
                    data: table === "cards"
                        ? fixture.cards.filter((card) => card.owner_key === owner && ids.includes(card.id))
                        : fixture.legacy.filter((row) => row.owner_key === owner && ids.includes(row.card_id)),
                    error: null,
                }),
            };
            return query;
        },
        storage: {
            from: (_bucket: string) => ({
                createSignedUrls: async (paths: string[]) => {
                    fixture.signedPaths.push(...paths);
                    return { data: paths.map((path) => ({ path, signedUrl: `https://storage.test/${path}` })), error: null };
                },
            }),
        },
    },
}));

import { POST } from "./route";

const ownerA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ownerB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function request(cardId: string) {
    return new Request("https://app.test/api/cards/media", {
        method: "POST", body: JSON.stringify({ cardIds: [cardId] }),
    });
}

describe("media route with real signer and two mocked owners", () => {
    beforeEach(() => {
        process.env.SUPABASE_STORAGE_BUCKET = "card-images";
        fixture.signedPaths.length = 0;
        fixture.legacy = [];
        fixture.cards = [
            { id: "card-a", owner_key: ownerA, image_path: `${ownerA}/private.webp`, audio_path: `${ownerA}/card-a.m4a` },
            { id: "card-b", owner_key: ownerB, image_path: `${ownerA}/private.webp`, audio_path: `${ownerA}/card-a.m4a` },
        ];
    });

    it("denies the manipulated B card without signing either foreign object", async () => {
        fixture.currentUser = ownerB;
        const response = await POST(request("card-b"));
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "media_unavailable" });
        expect(fixture.signedPaths).toEqual([]);
    });

    it("continues to sign A's own private image and audio", async () => {
        fixture.currentUser = ownerA;
        const response = await POST(request("card-a"));
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ media: { "card-a": {
            imageUrl: `https://storage.test/${ownerA}/private.webp`,
            audioUrl: `https://storage.test/${ownerA}/card-a.m4a`,
        } } });
        expect(fixture.signedPaths).toEqual([`${ownerA}/private.webp`, `${ownerA}/card-a.m4a`]);
    });

    it("allows only the reviewed owner's exact legacy card and root-level path", async () => {
        fixture.cards[0].image_path = "legacy-image.webp";
        fixture.cards[0].audio_path = null;
        fixture.cards[1].image_path = "legacy-image.webp";
        fixture.cards[1].audio_path = null;
        fixture.legacy = [{ card_id: "card-a", owner_key: ownerA, image_path: "legacy-image.webp" }];

        fixture.currentUser = ownerB;
        expect((await POST(request("card-b"))).status).toBe(503);
        expect(fixture.signedPaths).toEqual([]);

        fixture.currentUser = ownerA;
        const own = await POST(request("card-a"));
        expect(own.status).toBe(200);
        expect(await own.json()).toMatchObject({ media: { "card-a": { imageUrl: "https://storage.test/legacy-image.webp" } } });
        expect(fixture.signedPaths).toEqual(["legacy-image.webp"]);
    });
});
