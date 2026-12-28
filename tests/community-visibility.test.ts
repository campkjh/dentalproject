import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { withAuthorNames } from '../src/lib/author-names';
import { loadCommunityPosts } from '../src/lib/community-posts';

const ME = '00000000-0000-4000-8000-000000000001';
const row = (id: string, patch: object = {}) => ({
  id, board_type: 'question', title: id, content: '', author_id: 'other', is_anonymous: false, is_secret: false,
  comments: [{ count: 1 }], author: { name: '홍길동', is_doctor: true, profile_image: '/me.png' }, ...patch,
});
function fakeDb(answers: Record<string, unknown>) {
  const urls: URL[] = [];
  const client = createClient('https://db.example.test', 'key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input)); urls.push(url);
      return Response.json(answers[url.pathname.split('/').pop()!] ?? []);
    } },
  });
  return { client, urls };
}

test('고객과 비로그인은 질문 게시판의 공개 글과 자기 비밀글만 조회한다', async () => {
  const guest = fakeDb({});
  await loadCommunityPosts(guest.client, { id: null, doctor: false }, { board: 'free', limit: 10 });
  assert.deepEqual(guest.urls[0].searchParams.getAll('board_type'), ['eq.question', 'eq.free']); // 둘 다 만족하는 글은 없다
  assert.equal(guest.urls[0].searchParams.get('or'), '(is_secret.eq.false)');
  assert.equal(guest.urls[0].searchParams.get('comments.or'), '(is_secret.eq.false)');

  const member = fakeDb({});
  await loadCommunityPosts(member.client, { id: ME, doctor: false }, { limit: 10 });
  assert.equal(member.urls[0].searchParams.get('or'), `(is_secret.eq.false,author_id.eq.${ME})`);

  const doctor = fakeDb({});
  await loadCommunityPosts(doctor.client, { id: ME, doctor: true }, { board: 'free', limit: 10 });
  assert.deepEqual(doctor.urls[0].searchParams.getAll('board_type'), ['eq.free']);
  assert.equal(doctor.urls[0].searchParams.get('or'), null);
});

test('익명 글의 작성자는 본인에게만 내려간다', async () => {
  const { client } = fakeDb({ posts: [row('남의 익명', { is_anonymous: true, anonymous_id: '1234' }), row('내 익명', { is_anonymous: true, author_id: ME }), row('실명')], comments: [] });
  const [others, mine, named] = await loadCommunityPosts(client, { id: ME, doctor: true }, { limit: 10 });
  assert.deepEqual([others.authorId, others.authorName, others.authorProfileImage, others.authorTitle], ['', '익명', undefined, undefined]);
  assert.ok(!JSON.stringify(others).includes('other') && !JSON.stringify(others).includes('홍길동'));
  assert.equal(mine.authorId, ME);
  assert.equal(named.authorId, 'other');
});

test('내 글에 달린 비밀 댓글은 댓글 수에 들어간다', async () => {
  const { client, urls } = fakeDb({ posts: [row('내 글', { author_id: ME }), row('남의 글')], comments: [{ post_id: '내 글' }, { post_id: '내 글' }] });
  const posts = await loadCommunityPosts(client, { id: ME, doctor: false }, { limit: 10 });
  assert.deepEqual(posts.map((post) => post.commentCount), [3, 1]);
  assert.equal(urls[1].searchParams.get('post_id'), 'in.(내 글)');
});

test('후기 작성자 이름을 따로 읽어 붙이고, 못 찾으면 비워 둔다', async () => {
  const { client, urls } = fakeDb({ profiles: [{ id: 'a', name: '김하나' }] });
  const rows = await withAuthorNames(client, [{ author_id: 'a' }, { author_id: 'a' }, { author_id: 'b' }]);
  assert.deepEqual(rows.map((item) => item.author.name), ['김하나', '김하나', undefined]);
  assert.equal(urls[0].searchParams.get('select'), 'id,name');
  assert.deepEqual(await withAuthorNames(client, []), []);
  assert.equal(urls.length, 1);
});
