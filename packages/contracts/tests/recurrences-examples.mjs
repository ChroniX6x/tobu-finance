// Independent transport examples; not manufactured by schema parsing.
export const ids = {
    recurrence: '100000000000000000000001',
    account: '100000000000000000000002',
    revision: '100000000000000000000003',
    user: '100000000000000000000004',
    parent: '100000000000000000000005',
    member: '100000000000000000000006',
    category: '100000000000000000000007',
    occurrence: '100000000000000000000008'
};
export const commandId = '17cc943a-7f02-4c21-83d2-ef9b744164b8';
export const config = { title: 'Miete', type: 'expense', expectedAmountMinor: 0, categoryId: ids.category, source: 'shared', paidByMemberId: null, startMonth: '2026-10', intervalMonths: 1, dayOfMonth: 31, notes: null };
export const revision = { id: ids.revision, accountId: ids.account, recurrenceId: ids.recurrence, ordinal: 1, config, createdAt: '2026-10-01T10:00:00.000Z', actorUserId: ids.user, discardedAt: null };
export const root = { id: ids.recurrence, accountId: ids.account, isActive: true, mutationVersion: 1, nextRevisionOrdinal: 2, currentRevision: revision, createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z' };
export const assignment = { recurrenceId: ids.recurrence, sourceRevisionId: ids.revision, occurrenceKey: '2026-10' };
export const provenance = { origin: 'generated', generatedFrom: assignment, currentAssignment: assignment };
export const parent = {
    id: ids.parent,
    accountId: ids.account,
    title: 'Tatsächliche Zahlung',
    categoryId: ids.category,
    isFromSharedAccount: true,
    paidByMemberId: null,
    status: 'pending',
    type: 'expense',
    amountMinor: 0,
    bookDate: null,
    month: '2026-10-01T00:00:00.000Z',
    provenance
};
export const occurrence = { id: ids.occurrence, accountId: ids.account, ...assignment, resolution: 'generated', parent };
export const preview = { occurrenceKey: '2026-11', dayOfMonth: 30, expectedAmountMinor: 0, state: 'planned' };
const mutation = { expectedVersion: 1, commandId };
const preflight = { recurrenceId: ids.recurrence, expectedVersion: 1, generatedPendingCount: 1, editedPendingIds: [], skipCount: 2, bookedCount: 0, manualLinkedCount: 0, protectedReferenceCount: 0 };
export const recurrenceExamples = {
    RecurrenceConfig: config,
    RecurrenceRoot: root,
    RecurrenceRevision: revision,
    RecurrenceOccurrence: occurrence,
    RecurrenceProvenance: provenance,
    RecurrenceParent: parent,
    RecurrencePreview: preview,
    RecurrenceListQuery: { preset: 'active', sort: 'nextDue', limit: '20' },
    RecurrenceListItem: { recurrence: root, pendingCount: 1, openTaskCount: 0, nextDue: preview, lastExecutionDate: null },
    RecurrenceList: { callerRole: 'member', items: [{ recurrence: root, pendingCount: 1, openTaskCount: 0, nextDue: preview, lastExecutionDate: null }], totalCount: 1, previousCursor: null, nextCursor: null },
    RecurrencePageQuery: { limit: '20' },
    RecurrenceRevisionsQuery: { limit: '20', revisionId: ids.revision },
    RecurrenceHistoryQuery: { fromMonth: '2026-10', toMonth: '2026-11', status: 'pending' },
    RecurrenceCandidatesQuery: { mode: 'search', q: 'abweichender Titel', amountMinor: '12500', bookDate: '2026-11-03' },
    RecurrencePreviewList: { items: [preview] },
    RecurrenceBook: { status: 'booked', bookDate: '2026-11-01T00:00:00.000Z', amountMinor: 12500, useActualAmountForFuture: true, expectedRecurrenceVersion: 1 },
    RecurrenceDetail: { recurrence: root, callerRole: 'owner', pendingCount: 1, openTaskCount: 0, nextDue: preview, recent: [occurrence], upcoming: [preview] },
    RecurrenceHistory: { items: [occurrence], previousCursor: null, nextCursor: null },
    RecurrenceRevisions: { items: [revision], previousCursor: null, nextCursor: null, currentRevisionId: revision.id, selection: { revision, previousRevision: null, actorName: null } },
    RecurrenceCandidates: {
        target: { accountId: ids.account, recurrenceId: ids.recurrence, occurrenceKey: '2026-10', title: 'Miete', expectedAmountMinor: 0, dueDate: '2026-10-31', currency: 'EUR', state: 'generatedPending', pending: parent },
        items: [
            {
                id: '100000000000000000000009',
                title: 'Abweichender Titel',
                type: 'expense',
                status: 'booked',
                amountMinor: 12500,
                bookDate: '2026-11-03T00:00:00.000Z',
                month: '2026-11-01T00:00:00.000Z',
                categoryName: null,
                isFromSharedAccount: true,
                paidByName: null,
                availability: 'available'
            }
        ],
        nextCursor: null
    },
    RecurrenceCreate: { config, commandId, currentChoice: 'create' },
    RecurrenceUpdate: { ...mutation, config: { expectedAmountMinor: 12500 }, confirmPendingConflicts: true },
    RecurrenceLifecycle: mutation,
    RecurrenceDeactivate: mutation,
    RecurrenceSkip: { ...mutation, confirmPendingRemoval: true },
    RecurrenceUnskip: { ...mutation, currentChoice: 'release' },
    RecurrenceLinkPreviewQuery: { transactionId: ids.parent },
    RecurrenceLinkPreview: {
        transaction: {
            id: ids.parent,
            title: parent.title,
            type: parent.type,
            status: parent.status,
            amountMinor: parent.amountMinor,
            month: parent.month,
            bookDate: parent.bookDate,
            isFromSharedAccount: parent.isFromSharedAccount,
            categoryName: null,
            paidByName: null,
            availability: 'available'
        },
        expectedVersion: 1,
        proof: 'a'.repeat(64),
        pending: null
    },
    RecurrenceLink: { ...mutation, transactionId: ids.parent, confirmPendingRemoval: true, proof: 'a'.repeat(64) },
    RecurrenceReassign: { ...mutation, target: { recurrenceId: ids.recurrence, occurrenceKey: '2026-11', expectedVersion: 1 }, currentChoice: 'release', confirmPendingRemoval: true, proof: 'a'.repeat(64) },
    RecurrenceUnlink: { ...mutation, currentChoice: 'generate', proof: 'a'.repeat(64) },
    RecurrenceAssignmentPreviewQuery: { targetRecurrenceId: ids.recurrence, targetOccurrenceKey: '2026-11' },
    RecurrenceAssignmentPreview: {
        source: { recurrenceId: ids.recurrence, occurrenceKey: '2026-10', title: 'Source template', expectedVersion: 1 },
        target: null,
        parent,
        currency: 'EUR',
        current: true,
        canGenerate: true,
        pending: null,
        proof: 'a'.repeat(64)
    },
    RecurrenceDelete: { expectedVersion: 1, confirm: true, confirmedTitle: 'Miete', proof: 'a'.repeat(64) },
    RecurrenceDiscard: { ...mutation, confirmPendingRemoval: true, currentChoice: 'skip', proof: 'a'.repeat(64) },
    RecurrenceEnsure: {},
    RecurrenceMutationResult: { recurrence: root, occurrence, changed: true },
    RecurrenceDeletePreview: { ...preflight, state: 'ready', title: 'Miete', isActive: true, childCount: 0, editedPending: [], proof: 'a'.repeat(64), canDelete: true },
    RecurrenceDeletePreviewQuery: { proof: 'a'.repeat(64) },
    RecurrenceDeletePreviewResult: { state: 'deleted' },
    RecurrenceDiscardPreview: {
        ...preflight,
        canDiscard: true,
        previousRevisionId: ids.occurrence,
        previousRevision: { ordinal: 1, title: 'Miete' },
        discardedRevisionId: ids.revision,
        requiresCurrentChoice: true,
        currentMonth: '2026-10',
        childCount: 0,
        editedPending: [],
        proof: 'a'.repeat(64)
    },
    RecurrenceEnsureResult: {
        accountId: ids.account,
        currentMonth: '2026-10',
        outcomes: [
            { recurrenceId: ids.recurrence, occurrenceKey: '2026-10', result: 'created', transactionId: ids.parent },
            { recurrenceId: ids.occurrence, occurrenceKey: '2026-10', result: 'error', transactionId: null, code: 'ROOT_FAILED' }
        ]
    },
    RecurrenceError: { code: 'VERSION_STALE', message: 'Bitte neu laden.' },
    RecurrenceAccountZone: { effectiveZone: 'Europe/Berlin', pendingZone: 'America/New_York', effectiveAtUTC: '2026-11-01T04:00:00.000Z', accountVersion: 1 },
    RecurrenceZoneUpdate: { timeZone: 'Europe/Berlin', ...mutation }
};
