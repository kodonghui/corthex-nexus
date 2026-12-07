import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextNamesOf, reviewContextText, reviewText } from '../web/review-text.js';

test('DDD references use names from this drawing and retain IDs without usable context names', () => {
  const contexts = contextNamesOf([
    { kind: 'context', trace_id: 'CTX-001', name: 'CTX-001 예약' },
    { kind: 'context', trace_id: 'CTX-002', name: '정산' },
    { kind: 'context', trace_id: 'CTX-003', name: 'CTX-003' },
    { kind: 'event', trace_id: 'CTX-004', name: 'Not a context' },
  ]);
  assert.deepEqual([...contexts], [['CTX-001', '예약'], ['CTX-002', '정산']]);
  for (const [source, expected] of [
    ['요청됨이면 (CTX-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (CTX-002, 한 트랜잭션)', '요청됨이면 (정산, 한 트랜잭션)'],
    ['요청됨이면 (CTX-001, CTX-002)', '요청됨이면 (예약, 정산)'],
    ['요청됨이면 (자동 승인)', '요청됨이면 (자동 승인)'],
    ['CTX-001에서 요청됨', '예약에서 요청됨'],
    ['CTX-001·CTX-002·CTX-003·CTX-004', '예약·정산·CTX-003·CTX-004'],
    ['요청됨이면 (CTX-999, 한 트랜잭션)', '요청됨이면 (CTX-999, 한 트랜잭션)'],
    ['요청됨이면 (CTX-999, SPEC-001)', '요청됨이면 (CTX-999)'],
    ['요청됨이면 (SPEC-001, CTX-001)', '요청됨이면 (예약)'],
    ['요청됨이면 (SPEC-001, SPEC-002)', '요청됨이면'],
  ]) {
    assert.equal(reviewContextText(source, contexts), expected, source);
  }
  assert.equal(reviewContextText(null, contexts, 'fallback'), 'fallback');
});

test('ordinary review headings still hide tracking metadata', () => {
  assert.equal(reviewText('CTX-001 REQ-002 예약'), '예약');
  assert.equal(reviewText('REQ-002 (CTX-001)', 'fallback'), 'fallback');
});
