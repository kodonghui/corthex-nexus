import { h } from './dom.js';
import { legacyStageName } from './stages.js';

export const hasLegacyApproval = (row) => (row.checkpoints ?? []).some((entry) => entry.legacy) || Boolean(row.legacy_passes?.length);

function evidenceLink(where) {
  if (typeof where !== 'string') return null;
  try {
    const url = new URL(where);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      return h('a', { href: where, target: '_blank', rel: 'noopener noreferrer' }, '승인 근거');
    }
  } catch { /* An invalid link remains text, not a navigation target. */ }
  return h('span', {}, where);
}

export function stageEvidence(row) {
  const approvals = row?.checkpoints ?? [];
  const passes = row?.legacy_passes ?? [];
  const paths = [
    row?.source ? ['원본', row.source] : null,
    row?.screens ? ['화면 설계 원본', row.screens] : null,
  ].filter(Boolean);
  if (!paths.length && !approvals.length && !passes.length && !row?.legacy_unsupplied) return null;
  return h('section', { class: 'stage-evidence', 'aria-label': '원본과 승인 기록' },
    row.legacy_unsupplied ? h('p', { class: 'sec' }, row.stage === 'service-flow' ? '이전 형식에는 없음' : '이전 형식에는 통합 명세가 없어요.') : null,
    paths.length ? h('details', {}, h('summary', {}, '원본 경로'),
      h('dl', {}, paths.map(([name, path]) => [h('dt', {}, name), h('dd', {}, path)]))) : null,
    approvals.length || passes.length ? h('details', { open: hasLegacyApproval(row) && approvals.length + passes.length <= 4 },
      h('summary', {}, `승인 기록 (${approvals.length + passes.length})${hasLegacyApproval(row) ? ' · 옛 단계 승인' : ''}`),
      h('ul', {},
        approvals.map((entry) => h('li', {},
          h('strong', {}, entry.legacy ? `옛 단계 승인 · ${legacyStageName(entry.legacy)}` : '단계 승인'),
          h('p', {}, entry.approved), h('p', { class: 'sec' }, [entry.by, entry.date].filter(Boolean).join(' · ')),
          entry.where ? evidenceLink(entry.where) : null)),
        passes.map((entry) => h('li', {},
          h('strong', {}, `옛 단계 승인 · ${legacyStageName(entry.legacy)}`),
          h('p', { class: 'sec' }, entry.passed_at), entry.changed_at ? h('p', {}, `승인 후 변경 · ${entry.changed_at}`) : null)))) : null);
}
