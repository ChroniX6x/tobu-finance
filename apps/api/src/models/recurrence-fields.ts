import { Schema, Types } from 'mongoose';
import { MonthKeySchema } from '@tobu/contracts/calendar';
import { RecurrenceConfigSchema } from '@tobu/contracts/recurrences';

export const integer = (min: number) => ({ type: Number, required: true, min, max: Number.MAX_SAFE_INTEGER, validate: Number.isSafeInteger });
export const monthKey = { type: String, required: true, validate: (value: string) => MonthKeySchema.safeParse(value).success };
// Transaction rollback must not restore a version key on a strict embedded document.
export const assignmentSchema = new Schema({ recurrenceId: { type: Types.ObjectId, required: true }, occurrenceKey: monthKey, sourceRevisionId: { type: Types.ObjectId, required: true } }, { _id: false, strict: 'throw', versionKey: false });
export const configSchema = new Schema(
    {
        title: { type: String, required: true, maxlength: 80 },
        type: { type: String, required: true, enum: ['income', 'expense'] },
        expectedAmountMinor: integer(0),
        categoryId: { type: Types.ObjectId, required: true },
        source: { type: String, required: true, enum: ['shared', 'private'] },
        paidByMemberId: { type: Types.ObjectId, default: null },
        startMonth: monthKey,
        intervalMonths: { ...integer(1), max: 600 },
        dayOfMonth: { type: Number, default: null, min: 1, max: 31, validate: (value: number | null) => value === null || Number.isInteger(value) },
        notes: { type: String, default: null, maxlength: 1000 }
    },
    { _id: false, strict: 'throw', versionKey: false }
);
configSchema.pre('validate', function () {
    const value = this.toObject();
    const result = RecurrenceConfigSchema.safeParse({ ...value, categoryId: value.categoryId?.toString(), paidByMemberId: value.paidByMemberId?.toString() ?? null });
    if (!result.success) this.invalidate('source', 'Invalid complete recurrence configuration');
});
// Snapshot fields are immutable individually as well as at the containing path.
configSchema.eachPath((_name, path) => path.immutable(true));
const sourceAssignmentSchema = assignmentSchema.clone();
sourceAssignmentSchema.eachPath((_name, path) => path.immutable(true));
export const provenanceSchema = new Schema(
    {
        origin: { type: String, required: true, immutable: true, enum: ['manual', 'generated'] },
        generatedFrom: { type: sourceAssignmentSchema, default: null, immutable: true },
        currentAssignment: { type: assignmentSchema, default: null }
    },
    { _id: false, strict: 'throw', versionKey: false }
);
provenanceSchema.pre('validate', function () {
    if ((this.origin === 'generated') !== (this.generatedFrom != null)) this.invalidate('generatedFrom', 'Generated origin requires its immutable source');
});

// Mongo validators cannot compare a write with its previous document. Protect the
// supported Mongoose writers too; future domain services still enforce ACL/CAS
// and reference integrity in their transaction. Raw collection writes are trusted.
export function protectImmutableFields(schema: Schema, paths: string[], allowProvenanceInitialization = false) {
    const touches = (path: string) => paths.some((field) => field === path || field.startsWith(path + '.') || path.startsWith(field + '.'));
    schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
        const update = this.getUpdate();
        if (!update) return;
        if (Array.isArray(update) || Object.keys(update).some((key) => !key.startsWith('$'))) throw new Error('Replacement/pipeline updates require an explicit reviewed domain writer');
        const initializing = allowProvenanceInitialization && this.getFilter().provenance?.$exists === false && !this.getOptions().upsert;
        for (const [operator, changes] of Object.entries(update)) {
            for (const [path, value] of Object.entries(changes as Record<string, unknown>)) {
                if (!initializing && (touches(path) || (operator === '$rename' && typeof value === 'string' && touches(value)))) throw new Error('Immutable recurrence identity/snapshot/provenance');
            }
        }
    });
    schema.pre(['replaceOne', 'findOneAndReplace'], function () {
        throw new Error('Replacement requires an explicit reviewed domain writer');
    });
    schema.pre('bulkWrite', function () {
        throw new Error('Bulk writes require an explicit reviewed domain writer');
    });
    schema.pre('validate', function () {
        if (!this.isNew && paths.some((path) => this.isModified(path))) throw new Error('Immutable recurrence identity/snapshot/provenance');
    });
    schema.pre('save', function () {
        if (!this.isNew && paths.some((path) => this.isModified(path))) throw new Error('Immutable recurrence identity/snapshot/provenance');
    });
}
