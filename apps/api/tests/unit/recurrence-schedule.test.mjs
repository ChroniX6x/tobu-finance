import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { Settings } from 'luxon';
import { ZodError } from 'zod';
import { BankDateSchema, MonthKeySchema } from '@tobu/contracts/calendar';
import { isDue, listUpcoming } from '../../dist/src/services/recurrence-schedule.js';

const controlled = (error) => error instanceof RangeError || error instanceof ZodError;
const keys = (values) => values.map((value) => value.occurrenceKey);
const indexOf = (key) => {
    const [year, month] = key.split('-').map(Number);
    return year * 12 + month - 1;
};
const keyAt = (index) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

test('D04 partial IT-05/08: due months retain the original anchor across gaps, years and intervals', () => {
    for (const [month, start, interval, expected] of [
        ['2025-12', '2026-01', 1, false],
        ['2026-01', '2026-01', 600, true],
        ['2026-02', '2026-01', 2, false],
        ['2026-03', '2026-01', 2, true],
        ['2027-02', '2026-11', 3, true],
        ['2027-03', '2026-11', 3, false],
        ['2026-11', '2026-01', 5, true],
        ['2027-04', '2026-01', 5, true],
        ['2027-01', '2026-01', 6, true],
        ['2027-02', '2026-01', 12, false],
        ['2028-02', '2024-02', 24, true],
        ['9999-12', '1000-01', 600, false]
    ])
        assert.equal(isDue(month, start, interval), expected, `${start}/${interval} at ${month}`);
});

test('D04 partial IT-07/09: independent preview goldens clamp each slot without day drift or invented payment dates', () => {
    for (const [schedule, from, limit, expected] of [
        [
            { startMonth: '2024-01', intervalMonths: 1, dayOfMonth: 31 },
            '2024-01',
            4,
            [
                ['2024-01', 31],
                ['2024-02', 29],
                ['2024-03', 31],
                ['2024-04', 30]
            ]
        ],
        [
            { startMonth: '2025-01', intervalMonths: 1, dayOfMonth: 31 },
            '2025-01',
            4,
            [
                ['2025-01', 31],
                ['2025-02', 28],
                ['2025-03', 31],
                ['2025-04', 30]
            ]
        ],
        [
            { startMonth: '2025-01', intervalMonths: 1, dayOfMonth: 29 },
            '2025-02',
            3,
            [
                ['2025-02', 28],
                ['2025-03', 29],
                ['2025-04', 29]
            ]
        ],
        [
            { startMonth: '2025-01', intervalMonths: 1, dayOfMonth: 30 },
            '2025-02',
            3,
            [
                ['2025-02', 28],
                ['2025-03', 30],
                ['2025-04', 30]
            ]
        ],
        [
            { startMonth: '2024-02', intervalMonths: 12, dayOfMonth: 29 },
            '2025-01',
            4,
            [
                ['2025-02', 28],
                ['2026-02', 28],
                ['2027-02', 28],
                ['2028-02', 29]
            ]
        ],
        [
            { startMonth: '2026-01', intervalMonths: 5, dayOfMonth: 31 },
            '2026-07',
            4,
            [
                ['2026-11', 30],
                ['2027-04', 30],
                ['2027-09', 30],
                ['2028-02', 29]
            ]
        ],
        [
            { startMonth: '2026-11', intervalMonths: 3 },
            '2026-10',
            3,
            [
                ['2026-11', null],
                ['2027-02', null],
                ['2027-05', null]
            ]
        ],
        [
            { startMonth: '2026-11', intervalMonths: 3, dayOfMonth: null },
            '2027-03',
            3,
            [
                ['2027-05', null],
                ['2027-08', null],
                ['2027-11', null]
            ]
        ]
    ]) {
        const result = listUpcoming(schedule, from, limit);
        assert.deepEqual(
            result,
            expected.map(([occurrenceKey, dayOfMonth]) => ({ occurrenceKey, dayOfMonth }))
        );
        for (const row of result) assert.deepEqual(Object.keys(row).sort(), ['dayOfMonth', 'occurrenceKey'], 'no bookDate, timestamp or invented lifecycle state');
    }
});

test('D04 interval range: 1/2/3/5/6/12/24/120/600 preserve spacing and nearest inclusive candidate', () => {
    for (const intervalMonths of [1, 2, 3, 5, 6, 12, 24, 120, 600]) {
        for (const startMonth of ['1000-01', '1600-02', '1900-02', '2000-02', '2024-01', '2025-12', '9700-06']) {
            for (const delta of [-1, 0, 1, intervalMonths - 1, intervalMonths, intervalMonths + 1, 2401]) {
                const fromIndex = indexOf(startMonth) + delta;
                if (fromIndex < indexOf('1000-01') || fromIndex > indexOf('9800-01')) continue;
                const from = keyAt(fromIndex);
                const rows = listUpcoming({ startMonth, intervalMonths, dayOfMonth: 31 }, from, 4);
                assert.equal(rows.length, 4);
                assert.equal(new Set(keys(rows)).size, 4);
                assert.ok(indexOf(rows[0].occurrenceKey) >= Math.max(indexOf(startMonth), fromIndex));
                const preceding = indexOf(rows[0].occurrenceKey) - intervalMonths;
                assert.ok(preceding < fromIndex || preceding < indexOf(startMonth), 'first candidate is the nearest eligible slot');
                for (const [i, row] of rows.entries()) {
                    MonthKeySchema.parse(row.occurrenceKey);
                    assert.equal(isDue(row.occurrenceKey, startMonth, intervalMonths), true);
                    if (i) assert.equal(indexOf(row.occurrenceKey) - indexOf(rows[i - 1].occurrenceKey), intervalMonths);
                    BankDateSchema.parse(`${row.occurrenceKey}-${String(row.dayOfMonth).padStart(2, '0')}`);
                }
            }
        }
    }
});

test('D04 large jumps and canonical calendar boundaries fail closed without partial preview', () => {
    assert.deepEqual(keys(listUpcoming({ startMonth: '1000-01', intervalMonths: 600 }, '9700-06', 4)), ['9750-01', '9800-01', '9850-01', '9900-01']);
    assert.deepEqual(keys(listUpcoming({ startMonth: '1000-01', intervalMonths: 1 }, '9999-09', 4)), ['9999-09', '9999-10', '9999-11', '9999-12']);
    for (const from of ['9999-11', '9999-12']) assert.throws(() => listUpcoming({ startMonth: '1000-01', intervalMonths: 1 }, from), controlled);
    assert.throws(() => listUpcoming({ startMonth: '9970-01', intervalMonths: 600 }, '9970-01'), controlled);
});

test('D04 rejects invalid intervals, months, schedule fields, optional days and preview counts', () => {
    const schedule = { startMonth: '2026-01', intervalMonths: 1 };
    for (const interval of [0, -1, 1.5, 601, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER, '1', true, false, null, undefined]) {
        assert.throws(() => isDue('2026-01', '2026-02', interval), controlled, String(interval));
        assert.throws(() => listUpcoming({ ...schedule, intervalMonths: interval }, '2026-01'), controlled, String(interval));
    }
    for (const month of ['', '2026-00', '2026-13', '2026-1', '0999-12', '10000-01', '2026-01-01T00:00:00.000Z', null, undefined, 1, new Date('2026-01-01T00:00:00Z')]) {
        assert.throws(() => isDue(month, '2026-01', 1), controlled);
        assert.throws(() => isDue('2026-01', month, 1), controlled);
        assert.throws(() => listUpcoming({ ...schedule, startMonth: month }, '2026-01'), controlled);
        assert.throws(() => listUpcoming(schedule, month), controlled);
    }
    for (const bad of [null, [], {}, 'schedule', { ...schedule, lastBookDate: '2026-02-01' }]) assert.throws(() => listUpcoming(bad, '2026-01'), controlled);
    for (const dayOfMonth of [0, -1, 32, 1.5, NaN, Infinity, '31', true]) assert.throws(() => listUpcoming({ ...schedule, dayOfMonth }, '2026-01'), controlled);
    for (const count of [0, 1, 2, 5, -1, 3.5, '3', null, true, NaN, Infinity]) assert.throws(() => listUpcoming(schedule, '2026-01', count), controlled);
    assert.equal(listUpcoming(schedule, '2026-01').length, 3);
    assert.equal(listUpcoming(schedule, '2026-01', 4).length, 4);
});

test('D04 preview is synchronous, repeatable and does not mutate inputs or share mutable results', () => {
    const schedule = Object.freeze({ startMonth: '2024-01', intervalMonths: 1, dayOfMonth: 31 });
    const first = listUpcoming(schedule, '2024-02');
    assert.ok(Array.isArray(first));
    assert.deepEqual(listUpcoming(schedule, '2024-02'), first);
    first[0].dayOfMonth = 1;
    assert.equal(listUpcoming(schedule, '2024-02')[0].dayOfMonth, 29);
    assert.deepEqual(schedule, { startMonth: '2024-01', intervalMonths: 1, dayOfMonth: 31 });
});

test('D04 explicit month arithmetic is independent of process clock and default zone', () => {
    const originalNow = Settings.now,
        originalZone = Settings.defaultZone;
    try {
        for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo', 'Europe/Berlin']) {
            Settings.defaultZone = zone;
            for (const instant of ['2023-12-31T23:59:59Z', '2035-07-01T00:00:00Z']) {
                Settings.now = () => Date.parse(instant);
                assert.deepEqual(listUpcoming({ startMonth: '2024-01', intervalMonths: 1, dayOfMonth: 31 }, '2024-02'), [
                    { occurrenceKey: '2024-02', dayOfMonth: 29 },
                    { occurrenceKey: '2024-03', dayOfMonth: 31 },
                    { occurrenceKey: '2024-04', dayOfMonth: 30 }
                ]);
                assert.equal(isDue('2027-02', '2026-11', 3), true);
            }
        }
    } finally {
        Settings.now = originalNow;
        Settings.defaultZone = originalZone;
    }
});

test('D04 unit-only negative: actual calculation needs no DB, writer, auth, filesystem or network module', () => {
    const target = new URL('../../dist/src/services/recurrence-schedule.js', import.meta.url).href;
    const api = new URL('../../dist/src/', import.meta.url).href;
    const script = `
        import assert from 'node:assert/strict';
        import { registerHooks, builtinModules } from 'node:module';
        const target=${JSON.stringify(target)}, api=${JSON.stringify(api)};
        const builtins=new Set(builtinModules.map(name=>name.replace(/^node:/,'')));
        registerHooks({ resolve(specifier,context,nextResolve) {
            if(builtins.has(specifier.replace(/^node:/,'')) || ['mongoose','mongodb','express','dotenv'].includes(specifier.split('/')[0])) throw new Error('IMPURE_DEPENDENCY');
            const result=nextResolve(specifier,context);
            if(result.url.startsWith(api)&&result.url!==target) throw new Error('IMPURE_DEPENDENCY');
            return result;
        }});
        await assert.rejects(import('mongoose'),/IMPURE_DEPENDENCY/);
        await assert.rejects(import('node:net'),/IMPURE_DEPENDENCY/);
        let network=0;
        globalThis.fetch=()=>{network++;throw new Error('NETWORK_FORBIDDEN');};
        const calc=await import(target);
        assert.equal(calc.isDue('2027-02','2026-11',3),true);
        for(let i=0;i<4;i++) assert.deepEqual(calc.listUpcoming({startMonth:'2024-01',intervalMonths:1,dayOfMonth:31},'2024-02'),[
            {occurrenceKey:'2024-02',dayOfMonth:29},{occurrenceKey:'2024-03',dayOfMonth:31},{occurrenceKey:'2024-04',dayOfMonth:30}
        ]);
        assert.equal(network,0);
    `;
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (/MONGODB|^JWT_/.test(name)) delete env[name];
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env, encoding: 'utf8', windowsHide: true, timeout: 10000 });
    assert.equal(child.status, 0, child.stderr || String(child.error));
});
