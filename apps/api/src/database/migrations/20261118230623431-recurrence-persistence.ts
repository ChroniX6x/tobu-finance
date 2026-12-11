import type { StructuralMigration, StructuralContext, CollectionSchema, StructuralStep } from '../structural-types.js';
// Frozen D05 definitions. No runtime imports or legacy data conversion.
const beforeTransactions: CollectionSchema = {
    name: 'transactions',
    validator: {
        $jsonSchema: {
            required: ['accountId', 'title', 'type', 'amountMinor', 'month', 'isFromSharedAccount', '_id'],
            properties: {
                accountId: {
                    bsonType: 'objectId'
                },
                categoryId: {
                    bsonType: ['objectId', 'null']
                },
                title: {
                    bsonType: 'string'
                },
                notes: {
                    bsonType: ['string', 'null']
                },
                type: {
                    bsonType: 'string',
                    enum: ['income', 'expense']
                },
                amountMinor: {
                    bsonType: 'number'
                },
                month: {
                    bsonType: 'date'
                },
                bookDate: {
                    bsonType: ['date', 'null']
                },
                status: {
                    bsonType: ['string', 'null'],
                    enum: ['booked', 'pending', null]
                },
                isFromSharedAccount: {
                    bsonType: 'bool'
                },
                paidByMemberId: {
                    bsonType: ['objectId', 'null']
                },
                parentTransactionId: {
                    bsonType: ['objectId', 'null']
                },
                recurrenceId: {
                    bsonType: ['objectId', 'null']
                },
                _id: {
                    bsonType: 'objectId'
                },
                createdAt: {
                    bsonType: ['date', 'null']
                },
                updatedAt: {
                    bsonType: ['date', 'null']
                },
                mutationVersion: {
                    bsonType: ['int', 'double'],
                    multipleOf: 1,
                    minimum: 0,
                    maximum: 9007199254740991
                }
            }
        }
    },
    indexes: [
        {
            key: {
                accountId: 1,
                month: 1,
                status: 1
            },
            background: true
        },
        {
            key: {
                accountId: 1,
                bookDate: -1
            },
            background: true
        },
        {
            key: {
                categoryId: 1,
                month: 1
            },
            background: true
        },
        {
            key: {
                paidByMemberId: 1,
                month: 1
            },
            background: true
        },
        {
            key: {
                accountId: 1,
                parentTransactionId: 1
            },
            background: true
        },
        {
            key: {
                parentTransactionId: 1
            },
            background: true
        }
    ]
};
const expandedTransactions: CollectionSchema = {
    name: 'transactions',
    validator: {
        $and: [
            {
                $jsonSchema: {
                    required: ['accountId', 'title', 'type', 'amountMinor', 'month', 'isFromSharedAccount', '_id'],
                    properties: {
                        accountId: {
                            bsonType: 'objectId'
                        },
                        categoryId: {
                            bsonType: ['objectId', 'null']
                        },
                        title: {
                            bsonType: 'string'
                        },
                        notes: {
                            bsonType: ['string', 'null']
                        },
                        type: {
                            bsonType: 'string',
                            enum: ['income', 'expense']
                        },
                        amountMinor: {
                            bsonType: 'number'
                        },
                        month: {
                            bsonType: 'date'
                        },
                        bookDate: {
                            bsonType: ['date', 'null']
                        },
                        status: {
                            bsonType: ['string', 'null'],
                            enum: ['booked', 'pending', null]
                        },
                        isFromSharedAccount: {
                            bsonType: 'bool'
                        },
                        paidByMemberId: {
                            bsonType: ['objectId', 'null']
                        },
                        parentTransactionId: {
                            bsonType: ['objectId', 'null']
                        },
                        recurrenceId: {
                            bsonType: ['objectId', 'null']
                        },
                        _id: {
                            bsonType: 'objectId'
                        },
                        createdAt: {
                            bsonType: ['date', 'null']
                        },
                        updatedAt: {
                            bsonType: ['date', 'null']
                        },
                        mutationVersion: {
                            bsonType: ['int', 'double'],
                            multipleOf: 1,
                            minimum: 0,
                            maximum: 9007199254740991
                        }
                    }
                }
            },
            {
                $jsonSchema: {
                    properties: {
                        provenance: {
                            bsonType: 'object',
                            required: ['origin', 'generatedFrom', 'currentAssignment'],
                            additionalProperties: false,
                            properties: {
                                origin: {
                                    enum: ['manual', 'generated']
                                },
                                generatedFrom: {
                                    anyOf: [
                                        {
                                            bsonType: 'object',
                                            required: ['recurrenceId', 'occurrenceKey', 'sourceRevisionId'],
                                            additionalProperties: false,
                                            properties: {
                                                recurrenceId: {
                                                    bsonType: 'objectId'
                                                },
                                                occurrenceKey: {
                                                    bsonType: 'string',
                                                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                                                },
                                                sourceRevisionId: {
                                                    bsonType: 'objectId'
                                                }
                                            }
                                        },
                                        {
                                            bsonType: 'null'
                                        }
                                    ]
                                },
                                currentAssignment: {
                                    anyOf: [
                                        {
                                            bsonType: 'object',
                                            required: ['recurrenceId', 'occurrenceKey', 'sourceRevisionId'],
                                            additionalProperties: false,
                                            properties: {
                                                recurrenceId: {
                                                    bsonType: 'objectId'
                                                },
                                                occurrenceKey: {
                                                    bsonType: 'string',
                                                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                                                },
                                                sourceRevisionId: {
                                                    bsonType: 'objectId'
                                                }
                                            }
                                        },
                                        {
                                            bsonType: 'null'
                                        }
                                    ]
                                }
                            },
                            oneOf: [
                                {
                                    properties: {
                                        origin: {
                                            enum: ['manual']
                                        },
                                        generatedFrom: {
                                            bsonType: 'null'
                                        }
                                    }
                                },
                                {
                                    properties: {
                                        origin: {
                                            enum: ['generated']
                                        },
                                        generatedFrom: {
                                            bsonType: 'object',
                                            required: ['recurrenceId', 'occurrenceKey', 'sourceRevisionId'],
                                            additionalProperties: false,
                                            properties: {
                                                recurrenceId: {
                                                    bsonType: 'objectId'
                                                },
                                                occurrenceKey: {
                                                    bsonType: 'string',
                                                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                                                },
                                                sourceRevisionId: {
                                                    bsonType: 'objectId'
                                                }
                                            }
                                        }
                                    }
                                }
                            ]
                        }
                    }
                }
            },
            {
                $or: [
                    {
                        provenance: {
                            $exists: false
                        }
                    },
                    {
                        parentTransactionId: null
                    }
                ]
            }
        ]
    },
    indexes: [
        {
            key: {
                accountId: 1,
                month: 1,
                status: 1
            },
            background: true
        },
        {
            key: {
                accountId: 1,
                bookDate: -1
            },
            background: true
        },
        {
            key: {
                categoryId: 1,
                month: 1
            },
            background: true
        },
        {
            key: {
                paidByMemberId: 1,
                month: 1
            },
            background: true
        },
        {
            key: {
                accountId: 1,
                parentTransactionId: 1
            },
            background: true
        },
        {
            key: {
                parentTransactionId: 1
            },
            background: true
        }
    ]
};
const afterTransactions: CollectionSchema = {
    name: 'transactions',
    validator: {
        $and: [
            {
                $jsonSchema: {
                    required: ['accountId', 'title', 'type', 'amountMinor', 'month', 'isFromSharedAccount', '_id'],
                    properties: {
                        accountId: {
                            bsonType: 'objectId'
                        },
                        categoryId: {
                            bsonType: ['objectId', 'null']
                        },
                        title: {
                            bsonType: 'string'
                        },
                        notes: {
                            bsonType: ['string', 'null']
                        },
                        type: {
                            bsonType: 'string',
                            enum: ['income', 'expense']
                        },
                        amountMinor: {
                            bsonType: 'number'
                        },
                        month: {
                            bsonType: 'date'
                        },
                        bookDate: {
                            bsonType: ['date', 'null']
                        },
                        status: {
                            bsonType: ['string', 'null'],
                            enum: ['booked', 'pending', null]
                        },
                        isFromSharedAccount: {
                            bsonType: 'bool'
                        },
                        paidByMemberId: {
                            bsonType: ['objectId', 'null']
                        },
                        parentTransactionId: {
                            bsonType: ['objectId', 'null']
                        },
                        recurrenceId: {
                            bsonType: ['objectId', 'null']
                        },
                        _id: {
                            bsonType: 'objectId'
                        },
                        createdAt: {
                            bsonType: ['date', 'null']
                        },
                        updatedAt: {
                            bsonType: ['date', 'null']
                        },
                        mutationVersion: {
                            bsonType: ['int', 'double'],
                            multipleOf: 1,
                            minimum: 0,
                            maximum: 9007199254740991
                        }
                    }
                }
            },
            {
                $jsonSchema: {
                    properties: {
                        provenance: {
                            bsonType: 'object',
                            required: ['origin', 'generatedFrom', 'currentAssignment'],
                            additionalProperties: false,
                            properties: {
                                origin: {
                                    enum: ['manual', 'generated']
                                },
                                generatedFrom: {
                                    anyOf: [
                                        {
                                            bsonType: 'object',
                                            required: ['recurrenceId', 'occurrenceKey', 'sourceRevisionId'],
                                            additionalProperties: false,
                                            properties: {
                                                recurrenceId: {
                                                    bsonType: 'objectId'
                                                },
                                                occurrenceKey: {
                                                    bsonType: 'string',
                                                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                                                },
                                                sourceRevisionId: {
                                                    bsonType: 'objectId'
                                                }
                                            }
                                        },
                                        {
                                            bsonType: 'null'
                                        }
                                    ]
                                },
                                currentAssignment: {
                                    anyOf: [
                                        {
                                            bsonType: 'object',
                                            required: ['recurrenceId', 'occurrenceKey', 'sourceRevisionId'],
                                            additionalProperties: false,
                                            properties: {
                                                recurrenceId: {
                                                    bsonType: 'objectId'
                                                },
                                                occurrenceKey: {
                                                    bsonType: 'string',
                                                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                                                },
                                                sourceRevisionId: {
                                                    bsonType: 'objectId'
                                                }
                                            }
                                        },
                                        {
                                            bsonType: 'null'
                                        }
                                    ]
                                }
                            },
                            oneOf: [
                                {
                                    properties: {
                                        origin: {
                                            enum: ['manual']
                                        },
                                        generatedFrom: {
                                            bsonType: 'null'
                                        }
                                    }
                                },
                                {
                                    properties: {
                                        origin: {
                                            enum: ['generated']
                                        },
                                        generatedFrom: {
                                            bsonType: 'object',
                                            required: ['recurrenceId', 'occurrenceKey', 'sourceRevisionId'],
                                            additionalProperties: false,
                                            properties: {
                                                recurrenceId: {
                                                    bsonType: 'objectId'
                                                },
                                                occurrenceKey: {
                                                    bsonType: 'string',
                                                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                                                },
                                                sourceRevisionId: {
                                                    bsonType: 'objectId'
                                                }
                                            }
                                        }
                                    }
                                }
                            ]
                        }
                    }
                }
            },
            {
                $or: [
                    {
                        provenance: {
                            $exists: false
                        }
                    },
                    {
                        parentTransactionId: null
                    }
                ]
            }
        ]
    },
    indexes: [
        {
            key: {
                accountId: 1,
                month: 1,
                status: 1
            },
            background: true
        },
        {
            key: {
                accountId: 1,
                bookDate: -1
            },
            background: true
        },
        {
            key: {
                categoryId: 1,
                month: 1
            },
            background: true
        },
        {
            key: {
                paidByMemberId: 1,
                month: 1
            },
            background: true
        },
        {
            key: {
                accountId: 1,
                parentTransactionId: 1
            },
            background: true
        },
        {
            key: {
                parentTransactionId: 1
            },
            background: true
        },
        {
            key: {
                'provenance.currentAssignment.recurrenceId': 1,
                'provenance.currentAssignment.occurrenceKey': 1
            },
            name: 'transaction_recurrence_assignment',
            unique: true,
            partialFilterExpression: {
                'provenance.currentAssignment.recurrenceId': {
                    $type: 'objectId'
                }
            }
        }
    ]
};
const roots: CollectionSchema = {
    name: 'recurrence_roots',
    validator: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['_id', 'accountId', 'isActive', 'mutationVersion', 'nextRevisionOrdinal', 'currentRevisionId', 'createdAt', 'updatedAt'],
            additionalProperties: false,
            properties: {
                _id: {
                    bsonType: 'objectId'
                },
                accountId: {
                    bsonType: 'objectId'
                },
                isActive: {
                    bsonType: 'bool'
                },
                mutationVersion: {
                    bsonType: ['int', 'long', 'double'],
                    multipleOf: 1,
                    minimum: 1,
                    maximum: 9007199254740991
                },
                nextRevisionOrdinal: {
                    bsonType: ['int', 'long', 'double'],
                    multipleOf: 1,
                    minimum: 2,
                    maximum: 9007199254740991
                },
                currentRevisionId: {
                    bsonType: 'objectId'
                },
                createdAt: {
                    bsonType: 'date'
                },
                updatedAt: {
                    bsonType: 'date'
                }
            }
        }
    },
    indexes: [
        {
            key: {
                accountId: 1,
                _id: 1
            },
            name: 'recurrence_roots_account'
        }
    ]
};
const revisions: CollectionSchema = {
    name: 'recurrence_revisions',
    validator: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['_id', 'accountId', 'recurrenceId', 'ordinal', 'config', 'actorUserId', 'createdAt', 'discardedAt'],
            additionalProperties: false,
            properties: {
                _id: {
                    bsonType: 'objectId'
                },
                accountId: {
                    bsonType: 'objectId'
                },
                recurrenceId: {
                    bsonType: 'objectId'
                },
                ordinal: {
                    bsonType: ['int', 'long', 'double'],
                    multipleOf: 1,
                    minimum: 1,
                    maximum: 9007199254740991
                },
                config: {
                    bsonType: 'object',
                    required: ['title', 'type', 'expectedAmountMinor', 'categoryId', 'source', 'paidByMemberId', 'startMonth', 'intervalMonths', 'dayOfMonth', 'notes'],
                    additionalProperties: false,
                    properties: {
                        title: {
                            bsonType: 'string',
                            minLength: 1,
                            maxLength: 80
                        },
                        type: {
                            enum: ['income', 'expense']
                        },
                        expectedAmountMinor: {
                            bsonType: ['int', 'long', 'double'],
                            multipleOf: 1,
                            minimum: 0,
                            maximum: 9007199254740991
                        },
                        categoryId: {
                            bsonType: 'objectId'
                        },
                        source: {
                            enum: ['shared', 'private']
                        },
                        paidByMemberId: {
                            bsonType: ['objectId', 'null']
                        },
                        startMonth: {
                            bsonType: 'string',
                            pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                        },
                        intervalMonths: {
                            bsonType: ['int', 'long', 'double'],
                            multipleOf: 1,
                            minimum: 1,
                            maximum: 600
                        },
                        dayOfMonth: {
                            anyOf: [
                                {
                                    bsonType: ['int', 'long', 'double'],
                                    multipleOf: 1,
                                    minimum: 1,
                                    maximum: 31
                                },
                                {
                                    bsonType: 'null'
                                }
                            ]
                        },
                        notes: {
                            anyOf: [
                                {
                                    bsonType: 'string',
                                    minLength: 0,
                                    maxLength: 1000
                                },
                                {
                                    bsonType: 'null'
                                }
                            ]
                        }
                    },
                    oneOf: [
                        {
                            properties: {
                                source: {
                                    enum: ['shared']
                                },
                                paidByMemberId: {
                                    bsonType: 'null'
                                }
                            }
                        },
                        {
                            properties: {
                                source: {
                                    enum: ['private']
                                },
                                paidByMemberId: {
                                    bsonType: 'objectId'
                                }
                            }
                        }
                    ]
                },
                actorUserId: {
                    bsonType: 'objectId'
                },
                createdAt: {
                    bsonType: 'date'
                },
                discardedAt: {
                    anyOf: [
                        {
                            bsonType: 'date'
                        },
                        {
                            bsonType: 'null'
                        }
                    ]
                }
            }
        }
    },
    indexes: [
        {
            key: {
                recurrenceId: 1,
                ordinal: 1
            },
            name: 'recurrence_revision_ordinal',
            unique: true
        },
        {
            key: {
                accountId: 1,
                recurrenceId: 1
            },
            name: 'recurrence_revision_account'
        }
    ]
};
const occurrences: CollectionSchema = {
    name: 'recurrence_occurrences',
    validator: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['_id', 'accountId', 'recurrenceId', 'occurrenceKey', 'sourceRevisionId', 'resolution', 'parentTransactionId'],
            additionalProperties: false,
            properties: {
                _id: {
                    bsonType: 'objectId'
                },
                accountId: {
                    bsonType: 'objectId'
                },
                recurrenceId: {
                    bsonType: 'objectId'
                },
                occurrenceKey: {
                    bsonType: 'string',
                    pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
                },
                sourceRevisionId: {
                    bsonType: 'objectId'
                },
                resolution: {
                    enum: ['generated', 'manualLinked', 'skipped', 'intentionallyReleased']
                },
                parentTransactionId: {
                    bsonType: ['objectId', 'null']
                }
            },
            oneOf: [
                {
                    properties: {
                        resolution: {
                            enum: ['generated', 'manualLinked']
                        },
                        parentTransactionId: {
                            bsonType: 'objectId'
                        }
                    }
                },
                {
                    properties: {
                        resolution: {
                            enum: ['skipped', 'intentionallyReleased']
                        },
                        parentTransactionId: {
                            bsonType: 'null'
                        }
                    }
                }
            ]
        }
    },
    indexes: [
        {
            key: {
                recurrenceId: 1,
                occurrenceKey: 1
            },
            name: 'recurrence_occurrence_slot',
            unique: true
        },
        {
            key: {
                parentTransactionId: 1
            },
            name: 'recurrence_occurrence_parent',
            unique: true,
            partialFilterExpression: {
                parentTransactionId: {
                    $type: 'objectId'
                }
            }
        },
        {
            key: {
                accountId: 1,
                recurrenceId: 1,
                occurrenceKey: -1
            },
            name: 'recurrence_occurrence_account'
        }
    ]
};
const canonical = (value: unknown) => JSON.stringify(value, (_key, item) => (item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item));
async function matches(context: StructuralContext, schema: CollectionSchema) {
    const info = await context.info(schema.name);
    if (!info || canonical(info.options?.validator) !== canonical(schema.validator) || (info.options?.validationLevel ?? 'strict') !== 'strict' || (info.options?.validationAction ?? 'error') !== 'error') return false;
    const actual = (await context.indexes(schema.name)).map((index) => Object.fromEntries(Object.entries(index).filter(([key]) => key !== 'v')));
    const expected = [
        { key: { _id: 1 }, name: '_id_' },
        ...schema.indexes.map((index) => ({
            ...index,
            name:
                index.name ??
                Object.entries(index.key)
                    .map(([key, value]) => key + '_' + value)
                    .join('_')
        }))
    ];
    const order = (values: Record<string, unknown>[]) => values.sort((a, b) => String(a.name).localeCompare(String(b.name))).map((value) => ({ ...value, key: Object.entries(value.key as Record<string, unknown>) }));
    return canonical(order(actual)) === canonical(order(expected));
}

async function requireSchema(ctx: StructuralContext, s: CollectionSchema) {
    if (!(await matches(ctx, s))) throw new Error('Unexpected D05 schema state');
}
function validatorStep(id: string, before: CollectionSchema, after: CollectionSchema): StructuralStep {
    const later = after === expandedTransactions ? afterTransactions : after;
    return {
        id,
        async inspect(ctx) {
            return (await matches(ctx, before)) ? 'before' : (await matches(ctx, after)) || (await matches(ctx, later)) ? 'after' : 'ambiguous';
        },
        async apply(ctx) {
            await ctx.validator(after.name, after.validator);
        },
        async verify(ctx) {
            if (!(await matches(ctx, after)) && !(await matches(ctx, later))) throw new Error('Unexpected D05 validator target');
        }
    };
}
function indexStep(id: string, before: CollectionSchema, after: CollectionSchema): StructuralStep {
    const later = after === expandedTransactions ? beforeTransactions : after;
    return {
        id,
        async inspect(ctx) {
            return (await matches(ctx, before)) ? 'before' : (await matches(ctx, after)) || (await matches(ctx, later)) ? 'after' : 'ambiguous';
        },
        async apply(ctx) {
            const index = after.indexes.find((i) => !before.indexes.some((old) => old.name === i.name));
            if (index) await ctx.createIndexes(after.name, [index]);
            else {
                const removed = before.indexes.find((i) => !after.indexes.some((next) => next.name === i.name));
                if (!removed?.name) throw new Error('Missing D05 index transition');
                await ctx.dropIndex(before.name, removed.name);
            }
        },
        async verify(ctx) {
            if (!(await matches(ctx, after)) && !(await matches(ctx, later))) throw new Error('Unexpected D05 index target');
        }
    };
}
function collectionSteps(s: CollectionSchema): StructuralStep[] {
    const empty = { ...s, indexes: [] };
    return [
        {
            id: 'create-' + s.name.replaceAll('_', '-'),
            async inspect(ctx) {
                if (!(await ctx.info(s.name))) return 'before';
                return (await matches(ctx, empty)) || (await matches(ctx, s)) ? 'after' : 'ambiguous';
            },
            async apply(ctx) {
                await ctx.create(s.name, s.validator);
            },
            async verify(ctx) {
                if (!(await matches(ctx, empty)) && !(await matches(ctx, s))) throw new Error('Invalid created D05 collection');
            }
        },
        {
            id: 'index-' + s.name.replaceAll('_', '-'),
            async inspect(ctx) {
                return (await matches(ctx, empty)) ? 'before' : (await matches(ctx, s)) ? 'after' : 'ambiguous';
            },
            async apply(ctx) {
                await ctx.createIndexes(s.name, s.indexes);
            },
            async verify(ctx) {
                await requireSchema(ctx, s);
            }
        }
    ];
}
function dropStep(s: CollectionSchema): StructuralStep {
    return {
        id: 'drop-' + s.name.replaceAll('_', '-'),
        async inspect(ctx) {
            if (!(await ctx.info(s.name))) return 'after';
            return (await matches(ctx, s)) && (await ctx.count(s.name, {})) === 0 ? 'before' : 'ambiguous';
        },
        async apply(ctx) {
            if (await ctx.count(s.name, {})) throw new Error('New D05 data blocks Down');
            await ctx.drop(s.name);
        },
        async verify(ctx) {
            if (await ctx.info(s.name)) throw new Error('D05 collection retained');
        }
    };
}
const collections = [roots, revisions, occurrences];
export const migration: StructuralMigration = {
    type: 'structural',
    predecessor: '20261116235253618-account-time-zone',
    description: 'Add isolated recurrence persistence and safe optional financial provenance without rewriting legacy data',
    namespaces: ['transactions', ...collections.map((s) => s.name)],
    schemaChanges: Object.fromEntries([afterTransactions, ...collections].map((s) => [s.name, s])),
    async preUp(ctx) {
        await requireSchema(ctx, beforeTransactions);
        if (await ctx.count('transactions', { provenance: { $exists: true } })) throw new Error('Existing provenance requires audit');
        for (const s of collections) if (await ctx.info(s.name)) throw new Error('Unexpected existing D05 collection');
    },
    async preDown(ctx) {
        await requireSchema(ctx, afterTransactions);
        if (await ctx.count('transactions', { provenance: { $exists: true } })) throw new Error('Retained provenance blocks Down');
        for (const s of collections) {
            await requireSchema(ctx, s);
            if (await ctx.count(s.name, {})) throw new Error('Retained recurrence data blocks Down');
        }
    },
    up: [...collections.flatMap(collectionSteps), validatorStep('expand-transaction-provenance', beforeTransactions, expandedTransactions), indexStep('index-transaction-assignment', expandedTransactions, afterTransactions)],
    down: [indexStep('remove-transaction-assignment', afterTransactions, expandedTransactions), validatorStep('restore-transaction-validator', expandedTransactions, beforeTransactions), ...collections.slice().reverse().map(dropStep)],
    async verifyUp(ctx) {
        for (const s of [afterTransactions, ...collections]) {
            await requireSchema(ctx, s);
            if (await ctx.count(s.name, { $nor: [s.validator] })) throw new Error('Invalid D05 persisted data');
        }
    },
    async verifyDown(ctx) {
        await requireSchema(ctx, beforeTransactions);
        for (const s of collections) if (await ctx.info(s.name)) throw new Error('Unexpected D05 collection after Down');
        if (await ctx.count('transactions', { provenance: { $exists: true } })) throw new Error('Unexpected retained D05 provenance');
    }
};
