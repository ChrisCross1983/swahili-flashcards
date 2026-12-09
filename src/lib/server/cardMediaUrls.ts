import { supabaseServer } from "@/lib/supabaseServer";
import { CARD_AUDIO_BUCKET, cardImageBucket } from "@/lib/server/cardMediaStorage";

export const CARD_MEDIA_SIGNED_URL_TTL_SECONDS = 30 * 60;

export type CardMediaRow = {
    id: string | number;
    image_path?: string | null;
    audio_path?: string | null;
};

export type CardMediaUrls = {
    imageUrl: string | null;
    audioUrl: string | null;
    expiresAt: string;
};

type SignedUrlRow = { path?: string | null; signedUrl?: string | null };
type LegacyImageAuthorization = { card_id: string; owner_key: string; image_path: string };
type LegacyImageLookup = (ownerKey: string, cardIds: string[]) => Promise<LegacyImageAuthorization[]>;

type StorageSigner = {
    storage: {
        from: (bucket: string) => {
            createSignedUrls: (paths: string[], expiresIn: number) => Promise<{
                data: SignedUrlRow[] | null;
                error: { code?: string; message?: string } | null;
            }>;
        };
    };
};

export class CardMediaSigningError extends Error {
    constructor() {
        super("card_media_signing_failed");
    }
}

/** Reject malformed object keys before authorization or signing. */
export function isSafeCardMediaStoragePath(value: unknown): value is string {
    if (typeof value !== "string" || value.length === 0 || value.length > 1024) return false;
    if (value.startsWith("/") || value.includes("\\") || value.includes("\0") || /^https?:\/\//i.test(value)) return false;
    return !value.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}

function uniquePaths(rows: CardMediaRow[], key: "image_path" | "audio_path") {
    const paths = rows.map((row) => row[key]).filter((path): path is string => path != null);
    if (!paths.every(isSafeCardMediaStoragePath)) throw new CardMediaSigningError();
    return Array.from(new Set(paths));
}

async function lookupLegacyImages(ownerKey: string, cardIds: string[]): Promise<LegacyImageAuthorization[]> {
    const { data, error } = await supabaseServer.from("legacy_card_image_authorizations")
        .select("card_id,owner_key,image_path").eq("owner_key", ownerKey).in("card_id", cardIds);
    if (error || !data) throw new CardMediaSigningError();
    return data;
}

async function signBucketPaths(
    signer: StorageSigner,
    bucket: string,
    paths: string[],
    expiresIn: number,
): Promise<Map<string, string>> {
    if (paths.length === 0) return new Map();
    const { data, error } = await signer.storage.from(bucket).createSignedUrls(paths, expiresIn);
    if (error || !data) throw new CardMediaSigningError();

    const signed = new Map<string, string>();
    for (const entry of data) {
        if (typeof entry.path === "string" && typeof entry.signedUrl === "string" && entry.signedUrl.length > 0) {
            signed.set(entry.path, entry.signedUrl);
        }
    }
    if (paths.some((path) => !signed.has(path))) throw new CardMediaSigningError();
    return signed;
}

/**
 * The caller supplies owner-scoped card rows. Every object path is authorized
 * independently: modern keys must start with that owner, while historical
 * root-level images need a separate server-only authorization record.
 */
export async function signAuthorizedCardMediaUrls(
    rows: CardMediaRow[],
    { ownerKey, signer = supabaseServer as unknown as StorageSigner, legacyImageLookup = lookupLegacyImages, expiresIn = CARD_MEDIA_SIGNED_URL_TTL_SECONDS }: {
        ownerKey: string;
        signer?: StorageSigner;
        legacyImageLookup?: LegacyImageLookup;
        expiresIn?: number;
    },
): Promise<Record<string, CardMediaUrls>> {
    uniquePaths(rows, "image_path");
    const audioPaths = uniquePaths(rows, "audio_path");
    if (!ownerKey) throw new CardMediaSigningError();
    const legacyRows = rows.filter((row) => row.image_path && !row.image_path.includes("/"));
    const legacy = legacyRows.length > 0
        ? await legacyImageLookup(ownerKey, legacyRows.map((row) => String(row.id)))
        : [];
    const authorizedLegacy = new Map(legacy.map((row) => [row.card_id, row]));
    const authorizedImages = new Set<CardMediaRow>();
    const imagePaths = new Set<string>();
    for (const row of rows) {
        if (row.image_path) {
            if (row.image_path.startsWith(`${ownerKey}/`)) {
                authorizedImages.add(row);
                imagePaths.add(row.image_path);
            } else if (row.image_path.includes("/")) {
                // A foreign owner path is an integrity failure, not a legacy image.
                throw new CardMediaSigningError();
            } else {
                const authorization = authorizedLegacy.get(String(row.id));
                if (authorization?.owner_key === ownerKey && authorization.image_path === row.image_path) {
                    authorizedImages.add(row);
                    imagePaths.add(row.image_path);
                }
                // Unreviewed legacy images remain quarantined. Other media may proceed.
            }
        }
        if (row.audio_path && !row.audio_path.startsWith(`${ownerKey}/`)) throw new CardMediaSigningError();
    }
    const imageBucket = imagePaths.size > 0 ? cardImageBucket() : null;
    if (imagePaths.size > 0 && !imageBucket) throw new CardMediaSigningError();

    const [images, audio] = await Promise.all([
        imageBucket ? signBucketPaths(signer, imageBucket, [...imagePaths], expiresIn) : Promise.resolve(new Map<string, string>()),
        signBucketPaths(signer, CARD_AUDIO_BUCKET, audioPaths, expiresIn),
    ]);
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

    return Object.fromEntries(rows.map((row) => [String(row.id), {
        imageUrl: row.image_path && authorizedImages.has(row) ? images.get(row.image_path) ?? null : null,
        audioUrl: row.audio_path ? audio.get(row.audio_path) ?? null : null,
        expiresAt,
    }]));
}
