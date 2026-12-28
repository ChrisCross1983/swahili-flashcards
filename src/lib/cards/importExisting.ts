import { supabaseServer } from "@/lib/supabaseServer";
import type { ExistingCard } from "./import";

// PostgREST limits rows per response. Keep the same owner-scoped vocabulary
// snapshot semantics for preview, review and commit, including older null types.
export async function loadExistingImportCards(ownerId: string) {
    const cards: ExistingCard[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabaseServer
            .from("cards")
            .select("id, german_text, swahili_text, type")
            .eq("owner_key", ownerId)
            .or("type.is.null,type.eq.vocab")
            .order("id")
            .range(offset, offset + pageSize - 1);
        if (error) return { cards: [], error };
        cards.push(...(data ?? []));
        if ((data?.length ?? 0) < pageSize) return { cards, error: null };
    }
}
