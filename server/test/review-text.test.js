import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextNamesOf, documentReferences, documentText, reviewContextText, reviewText } from '../web/review-text.js';

test('DDD references use names from this drawing and retain IDs without usable context names', () => {
  const contexts = contextNamesOf([
    { kind: 'context', trace_id: 'CTX-001', name: 'CTX-001 예약' },
    { kind: 'context', trace_id: 'CTX-002', name: '정산' },
    { kind: 'context', trace_id: 'CTX-003', name: 'CTX-003' },
    { kind: 'event', trace_id: 'CTX-004', name: 'Not a context' },
    { kind: 'context', trace_id: 'CTX-005', name: '폐기', status: 'removed' },
    { kind: 'context', trace_id: 'CTX-006', name: '입고' },
    { kind: 'context', trace_id: 'CTX-006', name: '출고' },
  ]);
  assert.equal(contexts.get('CTX-001'), '예약');
  assert.equal(contexts.get('CTX-002'), '정산');
  for (const [source, expected] of [
    ['요청됨이면 (CTX-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (CTX-002, 한 트랜잭션)', '요청됨이면 (정산, 한 트랜잭션)'],
    ['요청됨이면 (CTX-001, CTX-002)', '요청됨이면 (예약, 정산)'],
    ['요청됨이면 (자동 승인)', '요청됨이면 (자동 승인)'],
    ['CTX-001에서 요청됨', '예약에서 요청됨'],
    ['CTX-001·CTX-002·CTX-003·CTX-004', '예약·정산·CTX-003·CTX-004'],
    ['CTX-005·CTX-006', 'CTX-005·CTX-006'],
    ['요청됨이면 (CTX-999, 한 트랜잭션)', '요청됨이면 (CTX-999, 한 트랜잭션)'],
    ['요청됨이면 (CTX-999, SPEC-001)', '요청됨이면 (CTX-999)'],
    ['요청됨이면 (SPEC-001, CTX-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (SPEC-001, SPEC-002)', '요청됨이면'],
    ['요청됨이면 (CTX-001, SPEC-001, CTX-002)', '요청됨이면 (예약, 정산)'],
    ['요청됨이면 [SPEC-001, CTX-001]', '요청됨이면 [예약]'],
    ['요청됨이면 [SPEC-001, SPEC-002]', '요청됨이면'],
    ['CTX-001·SPEC-003의 규칙은 같은가?', '예약의 규칙은 같은가?'],
    ['SPEC-003, CTX-002에 요청', '정산에 요청'],
    ['요청됨이면 (CTX-001 SPEC-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (SPEC-001 CTX-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (CTX-001/SPEC-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (SPEC-001; CTX-001)', '요청됨이면 (예약)'],
    ['조건 (·참고) 확인', '조건 (·참고) 확인'],
  ]) {
    assert.equal(reviewContextText(source, contexts), expected, source);
  }
  assert.equal(reviewContextText(null, contexts, 'fallback'), 'fallback');
});

test('ordinary review headings still hide tracking metadata', () => {
  assert.equal(reviewText('CTX-001 REQ-002 예약'), '예약');
  assert.equal(reviewText('REQ-002 (CTX-001)', 'fallback'), 'fallback');
});

test('server contract IDs are document references and ordinary prose keeps them', () => {
  const text = 'IAPI-201 Reserve stock · JOB-301';
  assert.equal(reviewText(text), text);
  assert.equal(reviewContextText('Calls IAPI-201 and starts JOB-301', new Map()),
    'Calls IAPI-201 and starts JOB-301');
  assert.equal(documentText(text), text);
  assert.deepEqual(documentReferences(text), []);
  assert.equal(documentText(text, true), 'Reserve stock');
  assert.deepEqual(documentReferences(text, true), ['IAPI-201', 'JOB-301']);
  assert.equal(documentText('JOB-301 · 500 retries', true), '500 retries');
  assert.deepEqual(documentReferences('JOB-301 · 500 retries', true), ['JOB-301']);
});
