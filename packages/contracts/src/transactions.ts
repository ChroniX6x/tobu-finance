import { z } from 'zod';
import { ObjId, MoneyMinor, Month } from './common.js';
import { BankDateCarrierSchema, MonthKeySchema, monthKeyOfUtcDate, monthKeyToAnchor } from './calendar.js';
// ─── shared field definitions ───────────────────────────────────────────────
const TxTitle = z.string().min(2).max(80);
const TxNotes = z.string().max(1000).nullish();
const TxType = z.enum(['income', 'expense']);
const TxStatus = z.enum(['booked', 'pending']);
/**
 * Write format of `bookDate`: the BankDate carrier `YYYY-MM-DDT00:00:00.000Z` (an existing calendar day).
 *
 * Transition rule (older clients and rows stored before the carrier was enforced): any other ISO instant is let
 * through by the schema only so that the server can recognise an unchanged stored value. The server accepts such a
 * value solely as an exact echo of the value that is already stored (PATCH of the same transaction, or a split child
 * of a parent that stores exactly this value); every other non-carrier is answered with 422 BOOKDATE_NOT_CARRIER and
 * nothing is written. Stored values are never rewritten, normalized or re-derived on read or by an unchanged PATCH.
 */
export const BookDateWriteSchema = BankDateCarrierSchema.or(z.string().datetime());
// ─── helpers ─────────────────────────────────────────────────────────────────
/** Derive the month anchor (YYYY-MM-01T00:00:00.000Z) from an ISO bookDate string (UTC month of the value). */
export function monthFromBookDate(bookDate: string): Date {
    return monthKeyToAnchor(monthKeyOfUtcDate(new Date(bookDate)));
}
/** Derive the month anchor from a YYYY-MM string. */
export function monthFromYYYYMM(ym: string): Date {
    return monthKeyToAnchor(ym);
}
// ─── Create ──────────────────────────────────────────────────────────────────
const CreateTxBase = z
    .object({
        accountId: ObjId,
        categoryId: ObjId.nullish(),
        title: TxTitle,
        notes: TxNotes,
        type: TxType,
        amountMinor: MoneyMinor,
        /** Required when bookDate is absent (i.e. status=pending without bookDate). */
        month: Month.optional(),
        bookDate: BookDateWriteSchema.nullish(),
        status: TxStatus.default('pending'),
        isFromSharedAccount: z.boolean(),
        paidByMemberId: ObjId.nullish(),
        parentTransactionId: ObjId.nullish()
    })
    .strict()
    .refine((d) => !(d.status === 'booked' && !d.bookDate), { message: 'bookDate is required when status is booked', path: ['bookDate'] })
    .refine((d) => !(d.isFromSharedAccount === false && !d.paidByMemberId), { message: 'paidByMemberId is required when isFromSharedAccount is false', path: ['paidByMemberId'] })
    .refine((d) => !!(d.bookDate || d.month), { message: 'Either bookDate or month must be provided', path: ['month'] });
export const CreateTx = CreateTxBase;
// ─── Patch ────────────────────────────────────────────────────────────────────
const AmountAdoptionVersions = {
    expectedVersion: z.number().int().positive(),
    transactionVersion: z.number().int().nonnegative()
};

// All fields optional; cross-field rules are applied against the MERGED (next) state in the route handler.
export const PatchTx = z
    .object({
        categoryId: ObjId.nullish(),
        title: TxTitle.optional(),
        notes: TxNotes,
        type: TxType.optional(),
        amountMinor: MoneyMinor.optional(),
        month: Month.optional(),
        bookDate: BookDateWriteSchema.nullish(),
        status: TxStatus.optional(),
        isFromSharedAccount: z.boolean().optional(),
        paidByMemberId: ObjId.nullish(),
        adoptTemplateAmount: z.strictObject({ ...AmountAdoptionVersions, commandId: z.string().uuid() }).optional()
    })
    .strict();
// ─── Query ────────────────────────────────────────────────────────────────────
const QueryTxBase = z.object({
    accountId: ObjId,
    transactionId: ObjId.optional(),
    month: Month.optional(),
    monthFrom: Month.optional(),
    monthTo: Month.optional(),
    status: TxStatus.optional(),
    /** Full-text search on title + notes (Phase 1: parents only). */
    q: z.string().min(1).max(200).optional(),
    /**
     * Filter by parentTransactionId.
     * Pass "null" to list only top-level parents (default behaviour of the list endpoint).
     * Pass an ObjectId to list children of a specific parent (used by autocomplete internally).
     * Omitting this param is equivalent to passing "null".
     */
    parentTransactionId: z.union([ObjId, z.literal('null')]).optional(),
    /**
     * Filter by categoryIds.
     * Array of ObjectIds or the special marker "__UNCATEGORIZED__" to filter for transactions without a category.
     * Can be combined: both uncategorized and specific categories can be selected together.
     */
    categoryIds: z.array(z.union([ObjId, z.literal('__UNCATEGORIZED__')])).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    sort: z.enum(['bookDateDesc', 'bookDateAsc', 'amountDesc', 'amountAsc']).default('bookDateDesc')
});
export const QueryTx = z.preprocess((input) => {
    if (!input || typeof input !== 'object') return input;
    const data = { ...(input as Record<string, unknown>) };
    if (!('categoryIds' in data) && 'categoryIds[]' in data) data.categoryIds = data['categoryIds[]'];
    if (typeof data.categoryIds === 'string') data.categoryIds = [data.categoryIds];
    delete data['categoryIds[]'];
    return data;
}, QueryTxBase);
export const TransactionSchema = z.object({
    _id: ObjId,
    accountId: ObjId,
    type: TxType,
    amountMinor: MoneyMinor,
    status: TxStatus,
    bookDate: z.string().datetime().nullable(),
    month: z.string().datetime(),
    title: TxTitle,
    notes: z.string().nullable(),
    categoryId: ObjId.nullable(),
    isFromSharedAccount: z.boolean(),
    paidByMemberId: ObjId.nullable(),
    parentTransactionId: ObjId.nullable(),
    recurrenceId: ObjId.nullish(),
    recurrenceLinkAllowed: z.literal(true).optional(),
    recurrenceAssignment: z.strictObject({ recurrenceId: ObjId, occurrenceKey: MonthKeySchema }).optional(),
    recurrenceOccurrenceLink: z.strictObject({ recurrenceId: ObjId, occurrenceKey: MonthKeySchema }).nullable().optional(),
    transactionDeletePolicy: z.enum(['linked', 'protected']).optional(),
    generatedBooking: z
        .object({
            title: TxTitle,
            recurrenceId: ObjId.optional(),
            sourceRevisionId: ObjId.optional(),
            occurrenceKey: MonthKeySchema,
            requiresPositiveAmount: z.boolean(),
            amountAdoption: z.object({ ...AmountAdoptionVersions, expectedAmountMinor: MoneyMinor }).optional()
        })
        .optional(),
    isRecurring: z.boolean().optional()
});
export const TransactionWithChildrenSchema = TransactionSchema.extend({ children: z.array(TransactionSchema) });
// Parent lists embed children; explicit child-list queries return plain transactions.
export const TransactionsPagedResponseSchema = z.object({
    items: z.array(TransactionSchema.extend({ children: z.array(TransactionSchema).optional() })),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().min(1).max(200)
});
export type TransactionModel = z.infer<typeof TransactionSchema>;
const LinkedDeleteProof = z.string().regex(/^[a-f0-9]{64}$/);
const LinkedDeleteChoice = z.enum(['release', 'skip']);
const linkedDeleteFields = { proof: LinkedDeleteProof.optional(), currentChoice: LinkedDeleteChoice.optional() };
export const QueryTransactionDeleteSchema = z.strictObject(linkedDeleteFields).refine((value) => !value.currentChoice || Boolean(value.proof));
export const QueryLinkedDeletePreviewSchema = z.strictObject({ accountId: ObjId, ...linkedDeleteFields }).refine((value) => !value.currentChoice || Boolean(value.proof));
export const LinkedDeletePreviewSchema = z.discriminatedUnion('state', [
    z.strictObject({
        state: z.literal('ready'),
        transactionId: ObjId,
        title: TxTitle,
        amountMinor: MoneyMinor,
        bookDate: z.string().datetime().nullable(),
        childCount: z.number().int().nonnegative(),
        occurrence: z.strictObject({ recurrenceId: ObjId, occurrenceKey: MonthKeySchema, title: z.string() }),
        currency: z.string(),
        isCurrent: z.boolean(),
        proof: LinkedDeleteProof
    }),
    z.strictObject({ state: z.enum(['deleted', 'unconfirmed']) })
]);
export type TransactionWithChildren = z.infer<typeof TransactionWithChildrenSchema>;
export type TransactionsPagedResponse = z.infer<typeof TransactionsPagedResponseSchema>;
export type CreateTransactionDto = z.input<typeof CreateTx>;
export type ValidatedCreateTransaction = z.output<typeof CreateTx>;
export type PatchTransactionDto = z.input<typeof PatchTx>;
export type TransactionType = z.infer<typeof TxType>;
export type TransactionStatus = z.infer<typeof TxStatus>;
export type TransactionSort = z.output<typeof QueryTx>['sort'];
