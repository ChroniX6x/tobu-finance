import type { ClientSession, Types } from 'mongoose';
import { isRecurrenceActivityCode, type RecurrenceActivityCode } from '@tobu/contracts/activity';
import { activityCommand, commitActivity, writeActivityInSession, reconcileActivity, type ActivityAuthority, type ActivityIntent } from './activity-writer.js';
import { RecurrenceActivityScopeError, type RecurrenceScopePort } from './recurrence-activity-scope.js';
import RecurrenceRoot from '../models/RecurrenceRoot.js';

export type RecurrenceActivityIntent = Extract<ActivityIntent, { code: RecurrenceActivityCode }>;
const checked = (intents: readonly RecurrenceActivityIntent[]) => {
    if (!intents.length || intents.some((intent) => !isRecurrenceActivityCode(intent.code))) throw new Error('RECURRENCE_ACTIVITY_INTENTS_REQUIRED');
    return intents;
};
type Command = ReturnType<typeof activityCommand>;
/** Emit adapter only. The caller supplies the real domain guard/mutation and the same-session scope port. */
export const commitRecurrenceActivity = (context: ActivityAuthority, command: Command, intents: readonly RecurrenceActivityIntent[], scope: RecurrenceScopePort, mutate: (session: ClientSession) => Promise<boolean>) =>
    commitActivity(context, command, checked(intents), mutate, scope);
export const writeRecurrenceActivityInSession = (session: ClientSession, context: ActivityAuthority, command: Command, intents: readonly RecurrenceActivityIntent[], scope: RecurrenceScopePort, mutate: (session: ClientSession) => Promise<boolean>) =>
    writeActivityInSession(session, context, command, checked(intents), mutate, scope);
export const reconcileRecurrenceActivity = (context: ActivityAuthority, command: Command, intents: readonly RecurrenceActivityIntent[], scope: RecurrenceScopePort, session?: ClientSession) =>
    reconcileActivity(context, command, checked(intents), session, scope);

export function isRecurrenceActivityReferenceError(error: unknown): boolean {
    return (
        error instanceof RecurrenceActivityScopeError &&
        [
            'ACTIVITY_E07_SUBJECT_PHASE_INVALID',
            'ACTIVITY_E07_REVISION_UNAVAILABLE',
            'ACTIVITY_E07_PARENT_UNAVAILABLE',
            'ACTIVITY_E07_OCCURRENCE_UNAVAILABLE',
            'ACTIVITY_E07_PREVIOUS_RECURRENCE_UNAVAILABLE',
            'ACTIVITY_E07_PREVIOUS_OCCURRENCE_UNAVAILABLE'
        ].includes(error.message)
    );
}

/** Activity can recheck references before the writer reaches the domain version check. */
export async function changedRecurrenceActivityTarget(error: unknown, accountId: Types.ObjectId, targets: readonly { recurrenceId: string | Types.ObjectId; expectedVersion: number }[]) {
    if (!isRecurrenceActivityReferenceError(error)) return null;
    const roots = await RecurrenceRoot.find({ accountId, _id: { $in: targets.map(({ recurrenceId }) => recurrenceId) } }, { mutationVersion: 1 })
        .read('primary')
        .lean();
    const versions = new Map(roots.map((root) => [String(root._id), root.mutationVersion]));
    if (targets.some(({ recurrenceId }) => !versions.has(String(recurrenceId)))) return 404;
    return targets.some(({ recurrenceId, expectedVersion }) => versions.get(String(recurrenceId)) !== expectedVersion) ? 409 : null;
}
