import { z } from 'zod';
import { ObjId, MoneyMinor, Role } from './common.js';
import { MonthKeySchema, BankDateSchema, BankDateCarrierSchema, CanonicalUtcMonthAnchorSchema, monthKeyFromAnchor, monthKeyFromBankDateCarrier, type MonthKey } from './calendar.js';
import { ActivityItemSchema, isRecurrenceActivityCode } from './activity.js';
import { PatchTx, TransactionSchema } from './transactions.js';
import { AccountZoneStateSchema, ChangeAccountTimeZoneSchema, DEFAULT_ACCOUNT_TIME_ZONE } from './account-time-zone.js';

// P03 contract-only domain. These schemas do not expose a writer or replace legacy recurrences.ts.
const Version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const Count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const Minor = MoneyMinor.max(Number.MAX_SAFE_INTEGER);
const Instant = z.string().datetime();
export const RecurrenceCommandIdSchema = z.string().uuid();
export const RecurrenceIntervalSchema = z.number().int().min(1).max(600);

/** Whether a calendar month is a recurrence slot. Shared by the API and UI so the same MonthKey rule is used at both boundaries. */
export function isRecurrenceDue(occurrenceMonth: MonthKey, startMonth: MonthKey, intervalMonths: number): boolean {
    const occurrence = MonthKeySchema.parse(occurrenceMonth);
    const start = MonthKeySchema.parse(startMonth);
    const interval = RecurrenceIntervalSchema.parse(intervalMonths);
    const monthIndex = (month: MonthKey) => {
        const year = Number(month.slice(0, 4));
        const monthNumber = Number(month.slice(5, 7));
        return year * 12 + monthNumber - 1;
    };
    const elapsed = monthIndex(occurrence) - monthIndex(start);
    return elapsed >= 0 && elapsed % interval === 0;
}

const configObject = z.strictObject({
    title: z.string().min(1).max(80),
    type: z.enum(['income', 'expense']),
    expectedAmountMinor: Minor,
    categoryId: ObjId,
    source: z.enum(['shared', 'private']),
    paidByMemberId: ObjId.nullable().default(null),
    startMonth: MonthKeySchema,
    intervalMonths: RecurrenceIntervalSchema,
    dayOfMonth: z.number().int().min(1).max(31).nullable().default(null),
    notes: z.string().max(1000).nullable().default(null)
});
export const RecurrenceConfigSchema = configObject.superRefine((value, ctx) => {
    if ((value.source === 'private') !== (value.paidByMemberId !== null)) ctx.addIssue({ code: 'custom', path: ['paidByMemberId'], message: 'Private requires a payer; shared requires null' });
});
export const RecurrenceConfigPatchSchema = configObject
    .partial()
    .extend({
        paidByMemberId: ObjId.nullable().optional(),
        dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
        notes: z.string().max(1000).nullable().optional()
    })
    .superRefine((value, ctx) => {
        if (!Object.keys(value).length) ctx.addIssue({ code: 'custom', message: 'Configuration patch must not be empty' });
        if (value.source === 'shared' && value.paidByMemberId != null) ctx.addIssue({ code: 'custom', path: ['paidByMemberId'], message: 'Shared cannot have a payer' });
        // The domain must validate the complete merged configuration, including the stored payer.
    });
export const RecurrenceRevisionSchema = z.strictObject({
    id: ObjId,
    accountId: ObjId,
    recurrenceId: ObjId,
    ordinal: Version,
    config: RecurrenceConfigSchema,
    createdAt: Instant,
    actorUserId: ObjId,
    discardedAt: Instant.nullable()
});
export const RecurrenceRootSchema = z
    .strictObject({
        id: ObjId,
        accountId: ObjId,
        isActive: z.boolean(),
        mutationVersion: Version,
        nextRevisionOrdinal: Version,
        currentRevision: RecurrenceRevisionSchema,
        createdAt: Instant,
        updatedAt: Instant
    })
    .superRefine((root, ctx) => {
        if (root.currentRevision.recurrenceId !== root.id || root.currentRevision.accountId !== root.accountId || root.currentRevision.discardedAt !== null || root.nextRevisionOrdinal <= root.currentRevision.ordinal)
            ctx.addIssue({ code: 'custom', message: 'Current revision must be valid, scoped, and below the next ordinal' });
    });
const assignment = z.strictObject({ recurrenceId: ObjId, occurrenceKey: MonthKeySchema, sourceRevisionId: ObjId });
export const RecurrenceProvenanceSchema = z.discriminatedUnion('origin', [
    z.strictObject({ origin: z.literal('manual'), generatedFrom: z.null(), currentAssignment: assignment.nullable() }),
    z.strictObject({ origin: z.literal('generated'), generatedFrom: assignment, currentAssignment: assignment.nullable() })
]);
export const RecurrenceParentSchema = z
    .strictObject({
        ...TransactionSchema.pick({ title: true, categoryId: true, isFromSharedAccount: true, paidByMemberId: true }).shape,
        id: ObjId,
        accountId: ObjId,
        status: z.enum(['pending', 'booked']),
        type: z.enum(['income', 'expense']),
        amountMinor: Minor,
        bookDate: BankDateCarrierSchema.nullable(),
        month: CanonicalUtcMonthAnchorSchema,
        mutationVersion: z.number().int().nonnegative().optional(),
        provenance: RecurrenceProvenanceSchema
    })
    .superRefine((parent, ctx) => {
        if (parent.status === 'booked' && !parent.bookDate) ctx.addIssue({ code: 'custom', path: ['bookDate'], message: 'Booked requires a BankDate carrier' });
        if (BankDateCarrierSchema.safeParse(parent.bookDate).success && CanonicalUtcMonthAnchorSchema.safeParse(parent.month).success && monthKeyFromBankDateCarrier(parent.bookDate!) !== monthKeyFromAnchor(parent.month))
            ctx.addIssue({ code: 'custom', path: ['month'], message: 'Financial month follows BankDate, not occurrenceKey' });
    });
const occurrenceFields = {
    id: ObjId,
    accountId: ObjId,
    recurrenceId: ObjId,
    occurrenceKey: MonthKeySchema,
    sourceRevisionId: ObjId,
    planned: z.strictObject({ dueDate: BankDateSchema.nullable(), amountMinor: Minor, revisionOrdinal: z.number().int().positive() }).optional()
};
export const RecurrenceOccurrenceSchema = z
    .discriminatedUnion('resolution', [
        z.strictObject({ ...occurrenceFields, resolution: z.literal('generated'), parent: RecurrenceParentSchema }),
        z.strictObject({ ...occurrenceFields, resolution: z.literal('manualLinked'), parent: RecurrenceParentSchema }),
        z.strictObject({ ...occurrenceFields, resolution: z.literal('skipped'), parent: z.null() }),
        z.strictObject({ ...occurrenceFields, resolution: z.literal('intentionallyReleased'), parent: z.null() })
    ])
    .superRefine((occurrence, ctx) => {
        if (occurrence.parent) {
            const parent = occurrence.parent;
            const link = parent.provenance.currentAssignment;
            const origin = parent.provenance.generatedFrom;
            if (occurrence.resolution === 'generated' && (!origin || origin.recurrenceId !== occurrence.recurrenceId || origin.occurrenceKey !== occurrence.occurrenceKey || origin.sourceRevisionId !== occurrence.sourceRevisionId))
                ctx.addIssue({ code: 'custom', path: ['parent', 'provenance'], message: 'Generated resolution requires matching immutable generator provenance' });
            if (parent.accountId !== occurrence.accountId || link?.recurrenceId !== occurrence.recurrenceId || link?.occurrenceKey !== occurrence.occurrenceKey || link?.sourceRevisionId !== occurrence.sourceRevisionId)
                ctx.addIssue({ code: 'custom', path: ['parent'], message: 'Parent must fulfill exactly this account occurrence' });
        }
    });
export const RecurrencePreviewSchema = z.strictObject({
    occurrenceKey: MonthKeySchema,
    dayOfMonth: z.number().int().min(1).max(31).nullable(),
    expectedAmountMinor: Minor,
    state: z.enum(['planned', 'skipped'])
});
const Cursor = z.string().min(1).max(512).nullable();
export const RecurrenceListQuerySchema = z.strictObject({
    q: z.string().min(1).max(200).optional(),
    preset: z.enum(['active', 'all', 'inactive', 'openTasks', 'dueThisMonth']).default('active'),
    categoryId: ObjId.optional(),
    type: z.enum(['income', 'expense']).optional(),
    source: z.enum(['shared', 'private']).optional(),
    paidByMemberId: ObjId.optional(),
    intervalMonths: z.coerce.number().int().min(1).max(600).optional(),
    sort: z.enum(['nextDue', 'title', 'amount', 'category', 'updated', 'openTasks']).default('nextDue'),
    direction: z.enum(['asc', 'desc']).optional(),
    cursor: Cursor.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20)
});
export const RecurrenceListItemSchema = z.strictObject({ recurrence: RecurrenceRootSchema, pendingCount: Count, openTaskCount: Count, nextDue: RecurrencePreviewSchema.nullable() }).superRefine((item, ctx) => {
    if (!item.recurrence.isActive && item.nextDue !== null) ctx.addIssue({ code: 'custom', path: ['nextDue'], message: 'Inactive has no next automatic due date' });
});
export const RecurrenceListSchema = z.strictObject({ callerRole: Role, items: z.array(RecurrenceListItemSchema).max(100), totalCount: Count, previousCursor: Cursor, nextCursor: Cursor });
export const RecurrenceDetailSchema = z
    .strictObject({
        recurrence: RecurrenceRootSchema,
        callerRole: Role,
        deleteAvailable: z.literal(true).optional(),
        currentMonth: MonthKeySchema.optional(),
        pendingCount: Count,
        openTaskCount: Count,
        nextDue: RecurrencePreviewSchema.nullable(),
        recent: z.array(RecurrenceOccurrenceSchema).max(5),
        upcoming: z.array(RecurrencePreviewSchema).max(3)
    })
    .superRefine((detail, ctx) => {
        if (!detail.recurrence.isActive && detail.nextDue !== null) ctx.addIssue({ code: 'custom', path: ['nextDue'], message: 'Inactive has no next automatic due date' });
        if (detail.deleteAvailable && detail.callerRole !== 'owner') ctx.addIssue({ code: 'custom', path: ['deleteAvailable'], message: 'Only the owner can delete a template' });
    });
export const RecurrencePageQuerySchema = z.strictObject({ cursor: Cursor.optional(), limit: z.coerce.number().int().min(1).max(100).default(20) });
export const RecurrenceRevisionsQuerySchema = RecurrencePageQuerySchema.extend({ revisionId: ObjId.optional() });
export const RecurrenceHistoryQuerySchema = RecurrencePageQuerySchema.extend({
    fromMonth: MonthKeySchema.optional(),
    toMonth: MonthKeySchema.optional(),
    status: z.enum(['pending', 'booked', 'skipped', 'released']).optional(),
    source: z.enum(['generated', 'manualLinked']).optional(),
    direction: z.enum(['asc', 'desc']).default('desc')
}).refine((query) => !query.fromMonth || !query.toMonth || query.fromMonth <= query.toMonth, { path: ['toMonth'], message: 'End month must follow start month' });
export const RecurrenceCandidatesQuerySchema = RecurrencePageQuerySchema.extend({
    mode: z.enum(['suggestions', 'search']).default('suggestions'),
    q: z.string().trim().min(1).max(200).optional(),
    fromMonth: MonthKeySchema.optional(),
    toMonth: MonthKeySchema.optional(),
    status: z.enum(['pending', 'booked']).optional(),
    amountMinor: z.string().regex(/^\d+$/).transform(Number).pipe(Minor).optional(),
    categoryId: ObjId.optional(),
    bookDate: BankDateSchema.optional()
}).refine((query) => !query.fromMonth || !query.toMonth || query.fromMonth <= query.toMonth, { path: ['toMonth'], message: 'End month must follow start month' });
export const RecurrencePreviewListSchema = z.strictObject({ items: z.array(RecurrencePreviewSchema).max(4) });
export const RecurrenceHistorySchema = z.strictObject({
    items: z.array(RecurrenceOccurrenceSchema).max(100),
    totalCount: Count.optional(),
    hasHistory: z.boolean().optional(),
    previousCursor: Cursor,
    nextCursor: Cursor,
    currentMonth: MonthKeySchema.optional(),
    isActive: z.boolean().optional(),
    mutationVersion: Version.optional(),
    candidateSearchEnabled: z.boolean().optional(),
    assignmentActionsEnabled: z.literal(true).optional()
});
export const RecurrenceRevisionsSchema = z.strictObject({
    items: z.array(RecurrenceRevisionSchema).max(100),
    previousCursor: Cursor,
    nextCursor: Cursor,
    currentRevisionId: ObjId.optional(),
    discardAvailable: z.literal(true).optional(),
    selection: z.strictObject({ revision: RecurrenceRevisionSchema, previousRevision: RecurrenceRevisionSchema.nullable(), actorName: z.string().nullable() }).nullable().optional()
});
const candidate = z.strictObject({
    ...TransactionSchema.pick({ title: true, status: true, type: true, amountMinor: true, month: true, bookDate: true, isFromSharedAccount: true }).shape,
    id: ObjId,
    categoryName: z.string().nullable(),
    paidByName: z.string().nullable(),
    availability: z.enum(['available', 'assigned', 'legacy'])
});
export const RecurrenceCandidatesSchema = z.strictObject({
    target: z.strictObject({
        accountId: ObjId,
        recurrenceId: ObjId,
        occurrenceKey: MonthKeySchema,
        title: z.string(),
        expectedAmountMinor: Minor,
        dueDate: BankDateSchema.nullable(),
        currency: z.string(),
        state: z.enum(['open', 'generatedPending', 'filled', 'unavailable']),
        pending: RecurrenceParentSchema.nullable()
    }),
    items: z.array(candidate).max(100),
    nextCursor: Cursor,
    linkEnabled: z.literal(true).optional()
});
const mutation = { expectedVersion: Version, commandId: RecurrenceCommandIdSchema };
const currentChoice = z.enum(['create', 'skip']);
const releaseChoice = z.enum(['generate', 'release']);
export const RecurrenceCreateSchema = z.strictObject({ config: RecurrenceConfigSchema, currentChoice: currentChoice.optional(), commandId: RecurrenceCommandIdSchema });
export const RecurrenceUpdateSchema = z.strictObject({ ...mutation, config: RecurrenceConfigPatchSchema, currentChoice: currentChoice.optional(), confirmPendingConflicts: z.boolean() });
export const RecurrenceLifecycleSchema = z.strictObject({ ...mutation, currentChoice: currentChoice.optional() });
export const RecurrenceDeactivateSchema = z.strictObject(mutation);
export const RecurrenceSkipSchema = z.strictObject({
    ...mutation,
    confirmPendingRemoval: z.boolean(),
    pending: z.strictObject({ id: ObjId, version: z.number().int().nonnegative() }).optional()
});
export const RecurrenceUnskipSchema = z.strictObject({ ...mutation, currentChoice: releaseChoice.optional() });
const LinkProof = z.string().regex(/^[a-f0-9]{64}$/);
const PendingRemoval = z.strictObject({ id: ObjId, title: z.string(), amountMinor: Minor, childCount: Count, editedFields: z.array(z.string()) });
export const RecurrenceLinkPreviewQuerySchema = z.strictObject({ transactionId: ObjId });
export const RecurrenceLinkPreviewSchema = z.strictObject({
    transaction: candidate,
    expectedVersion: Version,
    proof: LinkProof,
    pending: PendingRemoval.nullable()
});
export const RecurrenceLinkSchema = z.strictObject({ ...mutation, transactionId: ObjId, confirmPendingRemoval: z.boolean(), proof: LinkProof });
export const RecurrenceReassignSchema = z.strictObject({
    ...mutation,
    target: z.strictObject({ recurrenceId: ObjId, occurrenceKey: MonthKeySchema, expectedVersion: Version }),
    currentChoice: releaseChoice.optional(),
    confirmPendingRemoval: z.boolean(),
    proof: LinkProof
});
export const RecurrenceUnlinkSchema = z.strictObject({ ...mutation, currentChoice: releaseChoice.optional(), proof: LinkProof });
export const RecurrenceAssignmentPreviewQuerySchema = z
    .strictObject({ targetRecurrenceId: ObjId.optional(), targetOccurrenceKey: MonthKeySchema.optional() })
    .refine((value) => Boolean(value.targetRecurrenceId) === Boolean(value.targetOccurrenceKey));
const assignmentPreviewSlot = z.strictObject({ recurrenceId: ObjId, occurrenceKey: MonthKeySchema, title: z.string(), expectedVersion: Version });
export const RecurrenceAssignmentPreviewSchema = z.strictObject({
    source: assignmentPreviewSlot,
    target: assignmentPreviewSlot.nullable(),
    parent: RecurrenceParentSchema,
    currency: z.string(),
    current: z.boolean(),
    canGenerate: z.boolean(),
    pending: PendingRemoval.nullable(),
    proof: LinkProof
});
export const RecurrenceDeleteSchema = z.strictObject({ expectedVersion: Version, confirm: z.literal(true), confirmedTitle: z.string().min(1).max(80), proof: LinkProof });
export const RecurrenceDiscardSchema = z.strictObject({ ...mutation, confirmPendingRemoval: z.boolean(), currentChoice: currentChoice.optional(), proof: LinkProof });
export const RecurrenceEnsureSchema = z.strictObject({}); // Trusted server clock determines CURRENT. No client month, actor, or batch.
export const RecurrenceMutationResultSchema = z.strictObject({ recurrence: RecurrenceRootSchema, occurrence: RecurrenceOccurrenceSchema.nullable(), changed: z.boolean() });
const preflight = { recurrenceId: ObjId, expectedVersion: Version, generatedPendingCount: Count, editedPendingIds: z.array(ObjId), skipCount: Count, bookedCount: Count, manualLinkedCount: Count, protectedReferenceCount: Count };
export const RecurrenceDeletePreviewSchema = z
    .strictObject({
        ...preflight,
        state: z.literal('ready'),
        title: z.string().min(1).max(80),
        isActive: z.boolean(),
        childCount: Count,
        editedPending: z.array(z.strictObject({ id: ObjId, title: z.string().min(1) })),
        proof: LinkProof,
        canDelete: z.boolean()
    })
    .superRefine((value, ctx) => {
        if (value.canDelete !== (value.bookedCount + value.manualLinkedCount + value.protectedReferenceCount === 0)) ctx.addIssue({ code: 'custom', path: ['canDelete'], message: 'Financial blockers prohibit full delete' });
        if (value.editedPendingIds.length !== value.editedPending.length || value.editedPending.some((entry, index) => entry.id !== value.editedPendingIds[index]) || value.editedPending.length > value.generatedPendingCount) {
            ctx.addIssue({ code: 'custom', path: ['editedPending'], message: 'Edited pendings must match the generated pendings being deleted' });
        }
    });
export const RecurrenceDeletePreviewQuerySchema = z.strictObject({ proof: LinkProof.optional() });
export const RecurrenceDeletePreviewResultSchema = z.union([RecurrenceDeletePreviewSchema, z.strictObject({ state: z.enum(['deleted', 'unconfirmed']) })]);
export const RecurrenceDiscardPreviewSchema = z
    .strictObject({
        ...preflight,
        discardedRevisionId: ObjId,
        previousRevisionId: ObjId.nullable(),
        previousRevision: z.strictObject({ ordinal: Version, title: z.string().min(1) }).nullable(),
        currentMonth: MonthKeySchema,
        childCount: Count,
        editedPending: z.array(z.strictObject({ id: ObjId, title: z.string().min(1) })),
        proof: LinkProof,
        canDiscard: z.boolean(),
        requiresCurrentChoice: z.boolean()
    })
    .superRefine((value, ctx) => {
        const permitted = value.previousRevisionId !== null && value.previousRevisionId !== value.discardedRevisionId && value.bookedCount === 0 && value.manualLinkedCount === 0 && value.protectedReferenceCount === 0;
        if (value.canDiscard !== permitted) ctx.addIssue({ code: 'custom', message: 'Discard requires a previous valid revision without financial blockers' });
        if ((value.previousRevisionId === null) !== (value.previousRevision === null) || (value.requiresCurrentChoice && !permitted)) ctx.addIssue({ code: 'custom', message: 'Invalid revision or current-month choice' });
    });
const outcomeFields = { recurrenceId: ObjId, occurrenceKey: MonthKeySchema };
const outcome = z.discriminatedUnion('result', [
    z.strictObject({ ...outcomeFields, result: z.literal('created'), transactionId: ObjId }),
    z.strictObject({ ...outcomeFields, result: z.literal('existing'), transactionId: ObjId }),
    z.strictObject({ ...outcomeFields, result: z.literal('skipped'), transactionId: z.null() }),
    z.strictObject({ ...outcomeFields, result: z.literal('released'), transactionId: z.null() }),
    z.strictObject({ ...outcomeFields, result: z.literal('blocked'), transactionId: z.null(), code: z.enum(['INVALID_REFERENCE', 'INVALID_STATE', 'VERSION_STALE']) }),
    z.strictObject({ ...outcomeFields, result: z.literal('error'), transactionId: z.null(), code: z.enum(['COMMIT_UNKNOWN', 'MAINTENANCE', 'ROOT_FAILED']) })
]);
export const RecurrenceEnsureResultSchema = z
    .strictObject({ accountId: ObjId, currentMonth: MonthKeySchema, outcomes: z.array(outcome) })
    .refine((value) => new Set(value.outcomes.map((item) => item.recurrenceId + ':' + item.occurrenceKey)).size === value.outcomes.length, 'Each slot has exactly one truthful outcome')
    .refine((value) => value.outcomes.every((item) => item.occurrenceKey === value.currentMonth), 'Ensure only resolves server CURRENT');
export const RecurrenceErrorCodeSchema = z.enum([
    'RECURRENCE_NOT_AVAILABLE',
    'UNAUTHENTICATED',
    'FORBIDDEN',
    'NOT_FOUND',
    'VERSION_STALE',
    'INVALID_REFERENCE',
    'INVALID_STATE',
    'CURRENT_CHOICE_REQUIRED',
    'PENDING_CONFLICTS',
    'FINANCIAL_REFERENCE_BLOCKS_DELETE',
    'REVISION_IN_USE',
    'COMMIT_UNKNOWN',
    'MAINTENANCE'
]);
export const RecurrenceErrorSchema = z.strictObject({ code: RecurrenceErrorCodeSchema, message: z.string().min(1).max(200) });
export const RecurrenceAvailabilitySchema = z.strictObject({ implemented: z.literal(false), enabled: z.literal(false), accountEntryEnabled: z.boolean(), autoEnsureEnabled: z.boolean(), listEnabled: z.boolean() });
export const RecurrenceAccountZoneSchema = AccountZoneStateSchema;
export const RecurrenceZoneUpdateSchema = ChangeAccountTimeZoneSchema;
export const RECURRENCE_DEFAULT_ACCOUNT_ZONE = DEFAULT_ACCOUNT_TIME_ZONE;
// Planned V14/V18 extension of the existing Transaction PATCH, never a second booking engine.
export const RecurrenceBookSchema = PatchTx.extend({
    status: z.literal('booked'),
    bookDate: BankDateCarrierSchema,
    amountMinor: Minor,
    useActualAmountForFuture: z.boolean().default(false),
    expectedRecurrenceVersion: Version.optional()
}).superRefine((body, ctx) => {
    if (body.useActualAmountForFuture && body.expectedRecurrenceVersion === undefined) ctx.addIssue({ code: 'custom', path: ['expectedRecurrenceVersion'], message: 'Template amount adoption requires its current version' });
});

// Existing activity envelope/catalog remains the ONLY event schema. No client event-write DTO.
export const RecurrenceActivitySchema = ActivityItemSchema.refine((item) => isRecurrenceActivityCode(item.code));
export const recurrenceMvpSchemas = {
    RecurrenceConfig: RecurrenceConfigSchema,
    RecurrenceRoot: RecurrenceRootSchema,
    RecurrenceRevision: RecurrenceRevisionSchema,
    RecurrenceOccurrence: RecurrenceOccurrenceSchema,
    RecurrenceProvenance: RecurrenceProvenanceSchema,
    RecurrenceParent: RecurrenceParentSchema,
    RecurrencePreview: RecurrencePreviewSchema,
    RecurrenceListQuery: RecurrenceListQuerySchema,
    RecurrenceListItem: RecurrenceListItemSchema,
    RecurrenceList: RecurrenceListSchema,
    RecurrenceDetail: RecurrenceDetailSchema,
    RecurrenceHistory: RecurrenceHistorySchema,
    RecurrenceRevisions: RecurrenceRevisionsSchema,
    RecurrenceCandidates: RecurrenceCandidatesSchema,
    RecurrencePageQuery: RecurrencePageQuerySchema,
    RecurrenceRevisionsQuery: RecurrenceRevisionsQuerySchema,
    RecurrenceHistoryQuery: RecurrenceHistoryQuerySchema,
    RecurrenceCandidatesQuery: RecurrenceCandidatesQuerySchema,
    RecurrencePreviewList: RecurrencePreviewListSchema,
    RecurrenceBook: RecurrenceBookSchema,
    RecurrenceCreate: RecurrenceCreateSchema,
    RecurrenceUpdate: RecurrenceUpdateSchema,
    RecurrenceLifecycle: RecurrenceLifecycleSchema,
    RecurrenceDeactivate: RecurrenceDeactivateSchema,
    RecurrenceSkip: RecurrenceSkipSchema,
    RecurrenceUnskip: RecurrenceUnskipSchema,
    RecurrenceLinkPreviewQuery: RecurrenceLinkPreviewQuerySchema,
    RecurrenceLinkPreview: RecurrenceLinkPreviewSchema,
    RecurrenceLink: RecurrenceLinkSchema,
    RecurrenceReassign: RecurrenceReassignSchema,
    RecurrenceUnlink: RecurrenceUnlinkSchema,
    RecurrenceAssignmentPreviewQuery: RecurrenceAssignmentPreviewQuerySchema,
    RecurrenceAssignmentPreview: RecurrenceAssignmentPreviewSchema,
    RecurrenceDelete: RecurrenceDeleteSchema,
    RecurrenceDiscard: RecurrenceDiscardSchema,
    RecurrenceEnsure: RecurrenceEnsureSchema,
    RecurrenceMutationResult: RecurrenceMutationResultSchema,
    RecurrenceDeletePreview: RecurrenceDeletePreviewSchema,
    RecurrenceDeletePreviewQuery: RecurrenceDeletePreviewQuerySchema,
    RecurrenceDeletePreviewResult: RecurrenceDeletePreviewResultSchema,
    RecurrenceDiscardPreview: RecurrenceDiscardPreviewSchema,
    RecurrenceEnsureResult: RecurrenceEnsureResultSchema,
    RecurrenceError: RecurrenceErrorSchema,
    RecurrenceAccountZone: RecurrenceAccountZoneSchema,
    RecurrenceZoneUpdate: RecurrenceZoneUpdateSchema
} as const;
type SchemaName = keyof typeof recurrenceMvpSchemas;
type PlannedOperation = { method: 'get' | 'post' | 'patch' | 'delete'; path: string; role: 'member' | 'owner'; request?: SchemaName; query?: SchemaName; response?: SchemaName; status: 200 | 201 | 204 };
const rootPath = '/api/accounts/:accountId/recurrences';
const itemPath = rootPath + '/:recurrenceId';
const slotPath = itemPath + '/occurrences/:occurrenceKey';
export const recurrenceMvpOperations = [
    { method: 'get', path: rootPath, role: 'member', query: 'RecurrenceListQuery', response: 'RecurrenceList', status: 200 },
    { method: 'post', path: rootPath + '/preview', role: 'member', request: 'RecurrenceConfig', response: 'RecurrencePreviewList', status: 200 },
    { method: 'post', path: rootPath, role: 'member', request: 'RecurrenceCreate', response: 'RecurrenceMutationResult', status: 201 },
    { method: 'get', path: itemPath, role: 'member', response: 'RecurrenceDetail', status: 200 },
    { method: 'patch', path: itemPath, role: 'member', request: 'RecurrenceUpdate', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'delete', path: itemPath, role: 'owner', request: 'RecurrenceDelete', status: 204 },
    { method: 'get', path: itemPath + '/history', role: 'member', query: 'RecurrenceHistoryQuery', response: 'RecurrenceHistory', status: 200 },
    { method: 'get', path: itemPath + '/revisions', role: 'member', query: 'RecurrenceRevisionsQuery', response: 'RecurrenceRevisions', status: 200 },
    { method: 'get', path: itemPath + '/revisions/:revisionId', role: 'member', response: 'RecurrenceRevision', status: 200 },
    { method: 'post', path: itemPath + '/activate', role: 'member', request: 'RecurrenceLifecycle', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'post', path: itemPath + '/deactivate', role: 'member', request: 'RecurrenceDeactivate', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'post', path: rootPath + '/ensure-current', role: 'member', request: 'RecurrenceEnsure', response: 'RecurrenceEnsureResult', status: 200 },
    { method: 'post', path: slotPath + '/skip', role: 'member', request: 'RecurrenceSkip', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'post', path: slotPath + '/unskip', role: 'member', request: 'RecurrenceUnskip', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'get', path: slotPath + '/link-candidates', role: 'member', query: 'RecurrenceCandidatesQuery', response: 'RecurrenceCandidates', status: 200 },
    { method: 'get', path: slotPath + '/link-preview', role: 'member', query: 'RecurrenceLinkPreviewQuery', response: 'RecurrenceLinkPreview', status: 200 },
    { method: 'post', path: slotPath + '/link', role: 'member', request: 'RecurrenceLink', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'get', path: slotPath + '/assignment-preview', role: 'member', query: 'RecurrenceAssignmentPreviewQuery', response: 'RecurrenceAssignmentPreview', status: 200 },
    { method: 'post', path: slotPath + '/reassign', role: 'member', request: 'RecurrenceReassign', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'post', path: slotPath + '/unlink', role: 'member', request: 'RecurrenceUnlink', response: 'RecurrenceMutationResult', status: 200 },
    { method: 'get', path: itemPath + '/delete-preview', role: 'owner', query: 'RecurrenceDeletePreviewQuery', response: 'RecurrenceDeletePreviewResult', status: 200 },
    { method: 'get', path: itemPath + '/revisions/latest/discard-preview', role: 'owner', response: 'RecurrenceDiscardPreview', status: 200 },
    { method: 'post', path: itemPath + '/revisions/latest/discard', role: 'owner', request: 'RecurrenceDiscard', response: 'RecurrenceMutationResult', status: 200 }
] as const satisfies readonly PlannedOperation[];
export type RecurrenceConfig = z.output<typeof RecurrenceConfigSchema>;
export type CreateRecurrenceMvpDto = z.input<typeof RecurrenceCreateSchema>;
export type UpdateRecurrenceMvpDto = z.input<typeof RecurrenceUpdateSchema>;
export type RecurrenceMvp = z.output<typeof RecurrenceRootSchema>;
export type RecurrenceOccurrence = z.output<typeof RecurrenceOccurrenceSchema>;
export const RecurrenceCallerRoleSchema = Role;
