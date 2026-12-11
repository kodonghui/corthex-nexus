import { isRetryableOutcome, newRequestKey } from './api.js';
import { h } from './dom.js';
import { stageOf } from './stages.js';

const pages = new WeakMap();
const path = '/api/connector-credentials';
const pinStage = (id) => {
  const { number, name } = stageOf(id);
  return `${Number(number)}단계 ‘${name}’`;
};
function pageOf(shell) {
  let page = pages.get(shell);
  if (!page) {
    page = { name: '', issued: null, pending: false, asking: null, error: null, key: null, copied: false };
    pages.set(shell, page);
    shell.onLeave(() => pages.delete(shell));
  }
  return page;
}
export function connectorCredentials(data, missed, shell) {
  const page = pageOf(shell);
  const list = data?.credentials;
  const secret = page.issued?.secret;
  const field = secret ? h('input', { id: 'connector-secret', class: 'field mono', value: secret, readonly: true, autocomplete: 'off' }) : null;
  return h('section', { class: 'group', 'aria-labelledby': 'connector-heading' },
    h('div', { class: 'gh' }, h('h2', { id: 'connector-heading' }, 'Claude 연결')),
    h('p', { class: 'sec' }, `Claude가 프로젝트와 그림을 읽을 수 있어요. 핀은 ${pinStage('domain')} 그림과 ${pinStage('mockup')} 화면 시안에 남길 수 있어요. 그림을 확정하거나 확정을 취소할 수는 없어요.`),
    page.issued ? h('div', { class: 'panel' },
      h('b', {}, '비밀값은 지금만 보여요'),
      secret ? [h('p', {}, 'Claude 연결 창에서 먼저 인증을 로그인 없음으로 고르세요. 다음으로 요청 헤더를 추가해 이름에는 Authorization을, 값에는 Bearer 다음에 한 칸 띄우고 비밀값을 넣으세요. Claude는 이 비밀값으로 연결해요. 이 페이지를 떠나면 비밀값을 다시 볼 수 없어요.'),
        h('label', { for: 'connector-secret' }, '비밀값'), field,
        h('button', { type: 'button', class: 'btn tertiary', on: { click: async () => {
          try { await navigator.clipboard.writeText(secret); page.copied = true; shell.redraw(); } catch { field.focus(); field.select(); }
        } } }, '비밀값 복사'), h('span', { role: 'status' }, page.copied ? '복사했어요' : '')] : h('p', {}, '비밀값을 다시 보여 줄 수 없어요. 자격을 폐기하고 다른 이름으로 새로 발급하세요.')) : null,
    page.error ? h('p', { role: 'alert', class: 'err-text' }, page.error) : null,
    missed ? h('div', { role: 'alert' }, 'Claude 연결을 불러오지 못했어요. ', h('button', { type: 'button', class: 'btn tertiary sm', on: { click: () => shell.reload() } }, '다시 불러오기')) : null,
    list ? (list.length ? h('ul', {}, list.map(item => h('li', {}, item.name, ' · ', item.revoked_at ? '폐기됨' : '연결됨',
      item.revoked_at ? null : page.asking === item.id ? h('span', { 'data-pc-only': true, on: { keydown: e => { if (e.key === 'Escape') { e.preventDefault(); page.asking = null; shell.redraw(); } } } }, ' 폐기할까요? ',
        h('button', { type: 'button', class: 'btn danger sm', disabled: page.pending, on: { click: () => revoke(item) } }, '폐기'),
        h('button', { type: 'button', class: 'btn ghost sm', on: { click: () => { page.asking = null; shell.redraw(); } } }, '취소')) :
        h('button', { type: 'button', class: 'btn danger-ghost sm', 'data-pc-only': true, disabled: page.pending, 'aria-label': `${item.name} 연결 끊기`, on: { click: () => { page.asking = item.id; shell.redraw(); } } }, '연결 끊기')))) : h('p', {}, '아직 Claude 연결이 없어요.')) : null,
    h('div', { 'data-pc-only': true },
      h('label', { for: 'connector-name' }, '새 연결 이름'),
      h('input', { id: 'connector-name', class: 'field', value: page.name, placeholder: '예: 내 Claude', on: { input: e => { if (page.name !== e.target.value) page.key = null; page.name = e.target.value; }, keydown: e => { if (e.key === 'Enter' && !e.isComposing) issue(); } } }),
      h('button', { type: 'button', class: 'btn primary', disabled: page.pending, on: { click: issue } }, '연결 자격 발급')),
    h('p', { 'data-phone-only': true }, '연결 자격을 발급하거나 끊으려면 PC에서 열어 주세요.'));

  async function issue() {
    if (page.pending || shell.isPhone()) return;
    page.pending = true; page.error = null; page.key ??= newRequestKey(); shell.redraw();
    const outcome = await shell.write('POST', path, { name: page.name }, page.key);
    page.pending = false;
    if (outcome.status === 201 || outcome.status === 200) {
      page.issued = outcome.body; page.name = ''; page.key = null; page.copied = false; shell.redraw(); shell.reload();
    } else { if (!isRetryableOutcome(outcome)) page.key = null; page.error = outcome.status === 409 ? '이미 쓴 이름이에요. 폐기한 연결의 이름도 다시 쓸 수 없으니 다른 이름을 넣어 주세요.' : '발급하지 못했어요. 이름을 확인하고 다시 시도해 주세요.'; shell.redraw(); }
  }
  async function revoke(item) {
    if (page.pending || shell.isPhone()) return;
    page.pending = true; page.error = null; shell.redraw();
    const outcome = await shell.write('POST', `${path}/${encodeURIComponent(item.id)}/revoke`, {}, newRequestKey());
    page.pending = false; page.asking = null;
    if (outcome.status === 200) { if (page.issued?.credential.id === item.id) page.issued = null; shell.reload(); }
    else { page.error = '연결을 끊지 못했어요. 다시 시도해 주세요.'; shell.redraw(); }
  }
}
