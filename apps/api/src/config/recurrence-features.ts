// Normal startup enables the complete feature. Isolated tests can still select
// individual capabilities for their fixtures.
const isolatedTest = process.env.NODE_ENV === 'test';
const available = (testSwitch: string) => !isolatedTest || process.env[testSwitch] === '1';

export const recurrenceWriteEnabled = available('TOBU_TEST_ENABLE_V08');
export const recurrenceDetailReadEnabled = available('TOBU_TEST_ENABLE_V11_DETAIL');
export const recurrenceAmountAdoptionEnabled = available('TOBU_TEST_ENABLE_V18_AMOUNT');
export const recurrenceCandidateReadEnabled = available('TOBU_TEST_ENABLE_V19_CANDIDATES');
export const recurrenceLinkEnabled = recurrenceCandidateReadEnabled && available('TOBU_TEST_ENABLE_V20_LINK');
export const recurrenceAssignmentEnabled = recurrenceLinkEnabled && available('TOBU_TEST_ENABLE_V21_ASSIGNMENT');
export const recurrenceLinkedDeleteEnabled = recurrenceAssignmentEnabled && available('TOBU_TEST_ENABLE_V22_LINKED_DELETE');
export const recurrenceDeleteEnabled = recurrenceDetailReadEnabled && available('TOBU_TEST_ENABLE_V23_DELETE');
export const recurrenceDiscardEnabled = recurrenceDetailReadEnabled && available('TOBU_TEST_ENABLE_V24_DISCARD');
export const recurrenceInteropEnabled = recurrenceDetailReadEnabled && available('TOBU_TEST_ENABLE_V25_INTEROP');

export const recurrenceFeatures = Object.freeze({
    implemented: !isolatedTest,
    enabled: !isolatedTest,
    accountEntryEnabled: available('TOBU_TEST_ENABLE_V09_UI'),
    autoEnsureEnabled: available('TOBU_TEST_ENABLE_V09_AUTOENSURE'),
    listEnabled: available('TOBU_TEST_ENABLE_V10_LIST')
});
