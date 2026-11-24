interface SplitAmount {
    _id: unknown;
    parentTransactionId?: unknown;
    amountMinor: number;
}

/** Children contribute their assigned amount; the parent contributes its remainder. */
export function splitAmounts<T extends SplitAmount>(rows: readonly T[]) {
    const parentIds = new Set(rows.filter((row) => !row.parentTransactionId).map((row) => String(row._id)));
    const assigned = new Map<string, number>();
    for (const row of rows) {
        if (!row.parentTransactionId) continue;
        const key = String(row.parentTransactionId);
        assigned.set(key, (assigned.get(key) ?? 0) + row.amountMinor);
    }
    return rows.map((row) => ({
        row,
        // Legacy children can be booked while their parent is still pending.
        allocatedToParent: !!row.parentTransactionId && parentIds.has(String(row.parentTransactionId)),
        amountMinor: row.parentTransactionId ? row.amountMinor : Math.max(0, row.amountMinor - (assigned.get(String(row._id)) ?? 0))
    }));
}
