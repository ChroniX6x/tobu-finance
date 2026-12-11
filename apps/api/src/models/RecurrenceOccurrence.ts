import { Schema, model, Types } from 'mongoose';
import { monthKey, protectImmutableFields } from './recurrence-fields.js';

const schema = new Schema(
    {
        accountId: { type: Types.ObjectId, required: true, immutable: true },
        recurrenceId: { type: Types.ObjectId, required: true, immutable: true },
        occurrenceKey: { ...monthKey, immutable: true },
        sourceRevisionId: { type: Types.ObjectId, required: true, immutable: true },
        resolution: { type: String, required: true, enum: ['generated', 'manualLinked', 'skipped', 'intentionallyReleased'] },
        parentTransactionId: { type: Types.ObjectId, default: null }
    },
    { versionKey: false, strict: 'throw' }
);
protectImmutableFields(schema, ['accountId', 'recurrenceId', 'occurrenceKey', 'sourceRevisionId']);
schema.pre('validate', function () {
    if (['generated', 'manualLinked'].includes(this.resolution) !== (this.parentTransactionId != null)) this.invalidate('parentTransactionId', 'Resolution and parent must agree');
});
schema.index({ recurrenceId: 1, occurrenceKey: 1 }, { unique: true, name: 'recurrence_occurrence_slot' });
schema.index({ parentTransactionId: 1 }, { unique: true, name: 'recurrence_occurrence_parent', partialFilterExpression: { parentTransactionId: { $type: 'objectId' } } });
schema.index({ accountId: 1, recurrenceId: 1, occurrenceKey: -1 }, { name: 'recurrence_occurrence_account' });
export default model('RecurrenceOccurrence', schema, 'recurrence_occurrences');
