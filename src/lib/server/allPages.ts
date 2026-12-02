export type ExactPage<T> = { data: T[] | null; count: number | null; error: { message: string } | null };

export async function allPages<T>(fetchPage: (from: number, to: number) => PromiseLike<ExactPage<T>>, size = 500): Promise<T[]> {
    const rows: T[] = [];
    let count: number | null = null;
    for (;;) {
        const result = await fetchPage(rows.length, rows.length + size - 1);
        if (result.error) throw new Error("Statistikdaten konnten nicht vollständig geladen werden.");
        if (result.count === null || !Number.isSafeInteger(result.count) || result.count < 0 || !result.data ||
            (count !== null && result.count !== count)) throw new Error("Statistikdaten konnten nicht vollständig geladen werden.");
        count = result.count;
        if (result.data.length === 0 && rows.length < count) throw new Error("Statistikdaten konnten nicht vollständig geladen werden.");
        rows.push(...result.data);
        if (rows.length > count) throw new Error("Statistikdaten konnten nicht vollständig geladen werden.");
        if (rows.length === count) return rows;
    }
}
