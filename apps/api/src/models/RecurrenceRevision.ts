import { Schema, model, Types } from 'mongoose';
import { configSchema, integer, protectImmutableFields } from './recurrence-fields.js';

const schema = new Schema(
    {
        accountId: { type: Types.ObjectId, required: true, immutable: true },
        recurrenceId: { type: Types.ObjectId, required: true, immutable: true },
        ordinal: { ...integer(1), immutable: true },
        config: { type: configSchema, required: true, immutable: true },
        actorUserId: { type: Types.ObjectId, required: true, immutable: true },
        createdAt: { type: Date, required: true, immutable: true },
        discardedAt: { type: Date, default: null }
    },
    { versionKey: false, strict: 'throw' }
);
protectImmutableFields(schema, ['accountId', 'recurrenceId', 'ordinal', 'config', 'actorUserId', 'createdAt']);
schema.index({ recurrenceId: 1, ordinal: 1 }, { unique: true, name: 'recurrence_revision_ordinal' });
schema.index({ accountId: 1, recurrenceId: 1 }, { name: 'recurrence_revision_account' });
export default model('RecurrenceRevision', schema, 'recurrence_revisions');
