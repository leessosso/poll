import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { get, ref, remove, set, update } from 'firebase/database';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-dcc-poll';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const MID = 'mtg_11111111-2222-4333-8444-555555555555';
const MID2 = 'mtg_99999999-8888-4777-8666-555555555555';
const CODE = '482913';

function codeHash(meetingId, code) {
  return createHash('sha256').update(`${meetingId}:${code}`).digest('hex');
}

function emulatorHost(name, fallback) {
  const raw = process.env[name] ?? fallback;
  const [host, port] = raw.split(':');
  return { host, port: Number(port) };
}

let testEnv;

function voter(uid = 'voter-1') {
  return testEnv.authenticatedContext(uid).firestore();
}

function admin() {
  return testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
}

function shellAdmin() {
  return testEnv.authenticatedContext('shell_m1', { admin: true, mid: 'm1' }).firestore();
}

function unauth() {
  return testEnv.unauthenticatedContext().firestore();
}

function pollData(overrides = {}) {
  const now = Date.now();
  return {
    title: '안건',
    type: 'yesno',
    options: ['찬성', '반대', '기권'],
    status: 'active',
    createdAt: now,
    showResults: false,
    eligibilityMode: 'roster',
    allowAbstain: true,
    eventId: '',
    durationSeconds: 180,
    startedAt: now - 1000,
    endsAt: now + 60_000,
    castCount: 0,
    passRatio: 0.5,
    ...overrides,
  };
}

function counts(overrides = {}) {
  return { counts: { 찬성: 0, 반대: 0, 기권: 0, ...overrides } };
}

function progress(castCount = 0) {
  return { castCount };
}

async function seed(write) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await write(context.firestore());
  });
}

before(async () => {
  const firestore = emulatorHost('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8080');
  const database = emulatorHost('FIREBASE_DATABASE_EMULATOR_HOST', '127.0.0.1:9000');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
      host: firestore.host,
      port: firestore.port,
    },
    database: {
      rules: readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'),
      host: database.host,
      port: database.port,
    },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearDatabase();
});

describe('firestore rules', () => {
  test('인증 없는 읽기와 다른 컬렉션 쓰기는 거부한다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll1'), pollData());
      await setDoc(doc(db, 'attendanceRawEvents/event_' + UUID), { secret: true });
    });

    await assertFails(getDoc(doc(unauth(), 'polls/poll1')));
    await assertFails(getDoc(doc(voter(), 'attendanceRawEvents/event_' + UUID)));
    await assertFails(setDoc(doc(voter(), 'meeting/current'), { roomCode: '123456', updatedAt: Date.now() }));
    await assertFails(deleteDoc(doc(voter(), 'voters/v1')));
    await assertFails(setDoc(doc(voter(), 'polls/new'), pollData({ status: 'waiting', castCount: 0 })));
  });

  test('셸 uid와 admin·mid 클레임은 관리자 작업을 하고 익명과 비관리자는 못한다', async () => {
    const now = Date.now();
    const db = shellAdmin();
    await assertSucceeds(setDoc(doc(db, 'polls/poll-shell'), pollData({
      status: 'waiting',
      startedAt: null,
      endsAt: null,
      castCount: 0,
    })));
    await assertSucceeds(setDoc(doc(db, 'polls/poll-shell/tally/current'), counts()));
    await assertSucceeds(setDoc(doc(db, 'voters/shell-voter'), {
      name: '이영희',
      externalQrId: '',
      active: true,
      createdAt: now,
    }));
    await assertSucceeds(setDoc(doc(db, 'meeting/current'), { roomCode: '567890', meetingId: MID, updatedAt: now }));
    await assertSucceeds(deleteDoc(doc(db, 'voters/shell-voter')));

    const anon = testEnv.authenticatedContext('anon-voter').firestore();
    const member = testEnv.authenticatedContext('member-1', { admin: false, mid: 'm9' }).firestore();
    const waiting = pollData({ status: 'waiting', startedAt: null, endsAt: null, castCount: 0 });
    await assertFails(setDoc(doc(anon, 'polls/by-anon'), waiting));
    await assertFails(setDoc(doc(member, 'polls/by-member'), waiting));
    await assertFails(setDoc(doc(member, 'meeting/current'), { roomCode: '000000', meetingId: MID, updatedAt: now }));
    await assertFails(deleteDoc(doc(anon, 'voters/v1')));
    await assertFails(getDoc(doc(unauth(), 'polls/poll-shell')));
  });

  test('관리자는 투표와 명단과 입장 코드를 만들고 투표자는 명단을 지우지 못한다', async () => {
    const now = Date.now();
    const db = admin();
    const batch = writeBatch(db);
    batch.set(doc(db, 'polls/poll-admin'), pollData({ status: 'waiting', startedAt: null, endsAt: null }));
    batch.set(doc(db, 'polls/poll-admin/tally/current'), counts());
    await assertSucceeds(batch.commit());
    await assertSucceeds(setDoc(doc(db, 'voters/v1'), {
      name: '김철수',
      externalQrId: '',
      active: true,
      createdAt: now,
    }));
    await assertSucceeds(setDoc(doc(db, 'meeting/current'), { roomCode: '123456', meetingId: MID, updatedAt: now }));
    // 입장 코드는 6자리만 저장된다.
    await assertFails(setDoc(doc(db, 'meeting/current'), { roomCode: '1234', meetingId: MID, updatedAt: now }));
    await assertFails(setDoc(doc(db, 'meeting/current'), { roomCode: '1234567', meetingId: MID, updatedAt: now }));
    await assertSucceeds(setDoc(doc(db, 'meetingPublic/current'), { meetingId: MID, updatedAt: now }));
    await assertSucceeds(setDoc(doc(db, 'entryCodes/' + codeHash(MID, '123456')), { meetingId: MID, createdAt: now }));
    await assertFails(deleteDoc(doc(voter(), 'voters/v1')));
  });

  test('명단 없이 코드만으로 입장하고 기기당 1번만 허용하며 변조·선택 필드는 거부한다', async () => {
    await seedMeeting();

    // 명단(voters)이 비어 있어도 코드만 맞으면 입장한다.
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417 }));
    // 같은 기기(uid)는 한 모임에서 두 번 입장하지 못한다.
    await assertFails(claim(voter(), 'voter-1', { badge: 418 }));
    // 다른 사람 uid 를 사칭하거나 이름 형식을 바꾸면 거부한다.
    await assertFails(claim(voter('voter-2'), 'voter-2', { voterId: 'voter-1', name: '418번', badge: 418 }));
    await assertFails(claim(voter('voter-2'), 'voter-2', { name: '홍길동', badge: 418 }));
    // 같은 번호는 다른 기기가 잡지 못한다.
    await assertFails(claim(voter('voter-2'), 'voter-2', { badge: 417 }));
    // 선택값 필드는 거부한다.
    await assertFails(claim(voter('voter-2'), 'voter-2', { badge: 418, extra: { choice: '찬성' } }));
    // 현황판 문서 없이 입장 문서만 만들 수 없다.
    await assertFails(setDoc(doc(voter('voter-2'), `checkins/${MID}_voter-2`), checkinBody('voter-2', { badge: 418 })));
    await assertSucceeds(claim(voter('voter-2'), 'voter-2', { badge: 418 }));
  });

  test('입장 코드는 규칙이 확인하고 코드 원문과 입장 문서는 관리자만 읽는다', async () => {
    await seedMeeting();

    // 틀린 코드, 지난 모임 코드, 다른 모임 id 는 거부한다.
    await assertFails(claim(voter(), 'voter-1', { badge: 417, code: '000000' }));
    await seed(async (db) => {
      await setDoc(doc(db, 'entryCodes/' + codeHash(MID2, CODE)), { meetingId: MID2, createdAt: 1 });
    });
    await assertFails(claim(voter(), 'voter-1', { badge: 417, mid: MID2 }));
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417 }));

    // 코드 원문(meeting)과 해시 문서는 투표자가 읽지 못한다. 모임 id 만 공개된다.
    await assertFails(getDoc(doc(voter(), 'meeting/current')));
    await assertSucceeds(getDoc(doc(admin(), 'meeting/current')));
    await assertFails(getDoc(doc(voter(), 'entryCodes/' + codeHash(MID, CODE))));
    await assertFails(getDocs(collection(voter(), 'entryCodes')));
    await assertSucceeds(getDoc(doc(voter('voter-2'), 'meetingPublic/current')));

    // 입장 문서(번호·uid)는 관리자와 본인만 읽는다.
    await assertFails(getDocs(collection(voter('voter-2'), 'checkins')));
    await assertFails(getDoc(doc(voter('voter-2'), `checkins/${MID}_voter-1`)));
    await assertSucceeds(getDoc(doc(voter(), `checkins/${MID}_voter-1`)));
    await assertSucceeds(getDocs(collection(admin(), 'checkins')));

    // 현황판 번호 문서에는 유권자 정보가 없다.
    const lamp = await assertSucceeds(getDoc(doc(voter('voter-2'), `lamps/${MID}_417`)));
    assert.deepEqual(Object.keys(lamp.data()).sort(), ['badge', 'meetingId', 'pollId', 'state']);
  });

  test('새 모임을 열면 지난 모임 입장은 무시되고 같은 기기도 새 코드로 다시 입장한다', async () => {
    await seedMeeting();
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417 }));

    // 관리자가 새 모임을 연다. 예전 문서는 지우지 않는다.
    const now = Date.now();
    const db = admin();
    const batch = writeBatch(db);
    batch.delete(doc(db, 'entryCodes/' + codeHash(MID, CODE)));
    batch.set(doc(db, 'entryCodes/' + codeHash(MID2, '777777')), { meetingId: MID2, createdAt: now });
    batch.set(doc(db, 'meeting/current'), { roomCode: '777777', meetingId: MID2, updatedAt: now });
    batch.set(doc(db, 'meetingPublic/current'), { meetingId: MID2, updatedAt: now });
    await assertSucceeds(batch.commit());

    // 지난 모임 코드로는 더 입장하지 못한다.
    await assertFails(claim(voter('voter-2'), 'voter-2', { badge: 500 }));
    // 같은 기기(voter-1)도 새 모임에서는 새 코드로 다시 입장한다.
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417, mid: MID2, code: '777777' }));
    const old = await assertSucceeds(getDoc(doc(admin(), `checkins/${MID}_voter-1`)));
    assert.equal(old.data().voterId, 'voter-1');

    // 새 모임 투표에는 지난 모임 입장으로 투표하지 못한다.
    await seed(async (sdb) => {
      await setDoc(doc(sdb, 'polls/poll1'), pollData({ meetingId: MID2 }));
      await setDoc(doc(sdb, 'polls/poll1/tally/current'), counts());
      await setDoc(doc(sdb, 'polls/poll1/progress/current'), progress());
      await setDoc(doc(sdb, 'polls/poll1/participation/voter-1'), { voterId: 'voter-1', voterName: '417번', status: 'pending', createdAt: 1 });
      await setDoc(doc(sdb, 'polls/poll1/participation/voter-2'), { voterId: 'voter-2', voterName: '418번', status: 'pending', createdAt: 1 });
    });
    await assertFails(rosterVote(voter('voter-2'), 'voter-2', '찬성'));
    await assertSucceeds(rosterVote(voter(), 'voter-1', '찬성'));
  });

  test('입장 해제 뒤 회수된 기기는 투표하지 못하고 새 코드로 다시 입장할 수 있다', async () => {
    await seedMeeting();
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417 }));
    await seed(async (sdb) => {
      await setDoc(doc(sdb, 'polls/poll1'), pollData({ meetingId: MID }));
      await setDoc(doc(sdb, 'polls/poll1/tally/current'), counts());
      await setDoc(doc(sdb, 'polls/poll1/progress/current'), progress());
      await setDoc(doc(sdb, 'polls/poll1/participation/voter-1'), { voterId: 'voter-1', voterName: '417번', status: 'pending', createdAt: 1 });
      await setDoc(doc(sdb, `lamps/${MID}_417`), { meetingId: MID, badge: 417, state: 'pending', pollId: 'poll1' });
    });

    // 관리자는 입장 문서의 회수 표시만 바꾼다. uid 나 번호는 바꾸지 못한다.
    await assertFails(updateDoc(doc(admin(), `checkins/${MID}_voter-1`), { voterId: 'v2' }));
    await assertFails(updateDoc(doc(voter(), `checkins/${MID}_voter-1`), { revoked: true, badge: 500 }));
    // 앱의 입장 해제와 같은 쓰기
    const db = admin();
    const batch = writeBatch(db);
    batch.update(doc(db, `checkins/${MID}_voter-1`), { revoked: true });
    batch.delete(doc(db, `lamps/${MID}_417`));
    batch.delete(doc(db, 'polls/poll1/participation/voter-1'));
    await assertSucceeds(batch.commit());

    // 회수된 기기는 투표하지 못한다.
    await assertFails(rosterVote(voter(), 'voter-1', '찬성'));
    // 같은 기기가 다시 입장할 수 있다. 다른 기기는 이 입장 문서를 덮어쓰지 못한다.
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 420 }));
    await assertFails(setDoc(doc(voter('voter-2'), `checkins/${MID}_voter-1`), checkinBody('voter-2', { badge: 421 })));
  });

  test('투표자는 본인 입장만 퇴장하고 번호는 비우며 같은 코드로 다시 입장할 수 있다', async () => {
    await seedMeeting();
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417 }));
    await assertSucceeds(claim(voter('voter-2'), 'voter-2', { badge: 418 }));

    // 본인 입장만, 그리고 같은 쓰기에서 본인 번호만 지운다.
    await assertFails(selfExit(voter(), 'voter-1', 417, { alsoRevoke: false }));
    await assertFails(selfExit(voter(), 'voter-1', 417, { alsoDeleteLamp: false }));
    await assertFails(selfExit(voter(), 'voter-1', 418));
    await assertFails(selfExit(voter(), 'voter-2', 418));
    await assertFails(updateDoc(doc(voter(), `checkins/${MID}_voter-1`), { revoked: true, badge: 500 }));
    await assertSucceeds(selfExit(voter(), 'voter-1', 417));

    const mine = await assertSucceeds(getDoc(doc(voter(), `checkins/${MID}_voter-1`)));
    assert.equal(mine.data().revoked, true);
    const lamp = await assertSucceeds(getDoc(doc(voter('voter-2'), `lamps/${MID}_417`)));
    assert.equal(lamp.exists(), false);
    // 다른 기기의 입장은 그대로다.
    const other = await assertSucceeds(getDoc(doc(admin(), `checkins/${MID}_voter-2`)));
    assert.equal(other.data().revoked, false);
    const otherLamp = await assertSucceeds(getDoc(doc(voter(), `lamps/${MID}_418`)));
    assert.equal(otherLamp.exists(), true);

    // 회수만 되돌리거나, 이미 퇴장한 뒤로 다른 번호를 지우지는 못한다.
    await assertFails(updateDoc(doc(voter(), `checkins/${MID}_voter-1`), { revoked: false }));
    await assertFails(deleteDoc(doc(voter(), `lamps/${MID}_418`)));

    // 같은 기기는 입장 코드로 다시 들어온다. 비워 둔 번호를 다시 쓸 수 있다.
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 417 }));
  });

  test('퇴장 뒤 다시 입장해도 이미 투표한 기기는 같은 투표에 다시 투표하지 못한다', async () => {
    await seedMeeting();
    await seedRoster();
    await seed(async (db) => {
      await setDoc(doc(db, `lamps/${MID}_417`), { meetingId: MID, badge: 417, state: 'pending', pollId: 'poll1' });
    });
    await assertSucceeds(rosterVote(voter(), 'voter-1', '찬성', { lamp: `lamps/${MID}_417` }));
    await assertSucceeds(selfExit(voter(), 'voter-1', 417));
    await assertSucceeds(claim(voter(), 'voter-1', { badge: 421 }));
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll1/participation/voter-1'), {
        voterId: 'voter-1',
        voterName: '421번',
        status: 'pending',
        createdAt: 1,
      });
    });
    await assertFails(rosterVote(voter(), 'voter-1', '반대'));
    let tally;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      tally = (await getDoc(doc(ctx.firestore(), 'polls/poll1/tally/current'))).data();
    });
    assert.deepEqual(tally.counts, { 찬성: 1, 반대: 0, 기권: 0 });
  });

  test('현장 입장 투표는 한 칸만 올리고 참여 문서에 선택을 남기지 않는다', async () => {
    await seedRoster();

    await assertFails(rosterVote(voter('voter-2'), 'voter-2', '찬성'));
    await assertSucceeds(rosterVote(voter(), 'voter-1', '찬성'));
    await assertFails(rosterVote(voter(), 'voter-1', '반대'));
    await assertFails(getDocs(collection(voter(), 'polls/poll1/participation')));
    await assertSucceeds(getDoc(doc(voter(), 'polls/poll1/participation/voter-1')));
    // 없는 참여 문서는 '대상 아님'으로 읽힌다.
    const missing = await assertSucceeds(getDoc(doc(voter(), 'polls/poll1/participation/nobody')));
    assert.equal(missing.exists(), false);
  });

  test('집계를 두 칸 올리거나 참여 문서에 선택 필드를 쓰면 거부한다', async () => {
    await seedRoster();
    const db = voter();
    await assertFails(runTransaction(db, async (tx) => {
      tx.update(doc(db, 'polls/poll1/participation/voter-1'), {
        status: 'completed',
        completedAt: Date.now(),
        choice: '찬성',
      });
      tx.update(doc(db, 'polls/poll1/progress/current'), { castCount: increment(1) });
      tx.update(doc(db, 'polls/poll1/tally/current'), { 'counts.찬성': increment(1) });
      tx.set(doc(db, 'polls/poll1/voteGuards/voter-1'), { voterId: 'voter-1' });
    }));

    await assertFails(runTransaction(db, async (tx) => {
      tx.update(doc(db, 'polls/poll1/participation/voter-1'), {
        status: 'completed',
        completedAt: Date.now(),
      });
      tx.update(doc(db, 'polls/poll1/progress/current'), { castCount: increment(1) });
      tx.update(doc(db, 'polls/poll1/tally/current'), {
        'counts.찬성': increment(1),
        'counts.반대': increment(1),
      });
      tx.set(doc(db, 'polls/poll1/voteGuards/voter-1'), { voterId: 'voter-1' });
    }));

    await assertFails(runTransaction(db, async (tx) => {
      tx.update(doc(db, 'polls/poll1/participation/voter-1'), {
        status: 'completed',
        completedAt: Date.now(),
      });
      tx.update(doc(db, 'polls/poll1/progress/current'), { castCount: increment(1) });
      tx.update(doc(db, 'polls/poll1/tally/current'), {
        'counts.찬성': increment(2),
      });
      tx.set(doc(db, 'polls/poll1/voteGuards/voter-1'), { voterId: 'voter-1' });
    }));

    await assertFails(runTransaction(db, async (tx) => {
      tx.update(doc(db, 'polls/poll1/participation/voter-1'), {
        status: 'completed',
        completedAt: Date.now(),
      });
      tx.update(doc(db, 'polls/poll1/progress/current'), { castCount: increment(1) });
      tx.update(doc(db, 'polls/poll1/tally/current'), {
        'counts.찬성': increment(1),
        voterId: 'voter-1',
      });
      tx.set(doc(db, 'polls/poll1/voteGuards/voter-1'), { voterId: 'voter-1', choice: '찬성' });
    }));

    await assertFails(updateDoc(doc(db, 'polls/poll1'), { castCount: increment(1) }));
  });

  test('진행 중 집계는 관리자도 읽지 못하고 마감 뒤 관리자, 공개 뒤 투표자가 읽는다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/open-poll'), pollData({ showResults: true }));
      await setDoc(doc(db, 'polls/open-poll/tally/current'), counts({ 찬성: 3 }));
      await setDoc(doc(db, 'polls/closed-shown'), pollData({ status: 'closed', showResults: true, closedAt: 2 }));
      await setDoc(doc(db, 'polls/closed-shown/tally/current'), counts({ 찬성: 2 }));
      await setDoc(doc(db, 'polls/closed-hidden'), pollData({ status: 'closed', showResults: false, closedAt: 2 }));
      await setDoc(doc(db, 'polls/closed-hidden/tally/current'), counts({ 찬성: 2 }));
    });

    await assertFails(getDoc(doc(voter(), 'polls/open-poll/tally/current')));
    // 비밀투표: 진행 중에는 관리자도 선택지별 집계를 읽지 못한다.
    await assertFails(getDoc(doc(admin(), 'polls/open-poll/tally/current')));
    await assertFails(getDoc(doc(shellAdmin(), 'polls/open-poll/tally/current')));
    await assertSucceeds(getDoc(doc(admin(), 'polls/closed-hidden/tally/current')));
    await assertSucceeds(getDoc(doc(admin(), 'polls/closed-shown/tally/current')));
    await assertSucceeds(getDoc(doc(voter(), 'polls/closed-shown/tally/current')));
    await assertFails(getDoc(doc(voter(), 'polls/closed-hidden/tally/current')));
    await assertSucceeds(getDoc(doc(voter(), 'polls/open-poll')));
  });

  test('레거시 results 가 남은 투표도 목록에서 읽고 그 필드는 고치지 못한다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/legacy'), {
        ...pollData({ status: 'closed', showResults: false, closedAt: 2 }),
        results: { 찬성: 1 },
      });
      await setDoc(doc(db, 'polls/legacy/tally/current'), counts({ 찬성: 1 }));
      await setDoc(doc(db, 'polls/clean'), pollData({ status: 'waiting', startedAt: null, endsAt: null }));
    });

    const listed = await assertSucceeds(getDocs(collection(voter(), 'polls')));
    assert.equal(listed.size, 2);
    await assertSucceeds(getDoc(doc(admin(), 'polls/legacy')));
    await assertFails(getDoc(doc(voter(), 'polls/legacy/tally/current')));
    await assertSucceeds(updateDoc(doc(admin(), 'polls/legacy'), { title: '지난 안건' }));
    await assertFails(updateDoc(doc(admin(), 'polls/legacy'), { results: { 찬성: 9 } }));
    await assertFails(setDoc(doc(admin(), 'polls/new-results'), {
      ...pollData({ status: 'waiting', startedAt: null, endsAt: null, castCount: 0 }),
      results: { 찬성: 0 },
    }));
  });

  test('현황판 번호는 본인 입장으로만 만들고 투표한 뒤에만 켜진다', async () => {
    await seedMeeting();
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll1'), pollData({ meetingId: MID }));
      await setDoc(doc(db, 'polls/poll1/tally/current'), counts());
      await setDoc(doc(db, 'polls/poll1/progress/current'), progress());
      await setDoc(doc(db, 'polls/poll1/participation/voter-1'), { voterId: 'voter-1', voterName: '417번', status: 'pending', createdAt: 1 });
    });

    const owner = voter();
    await assertSucceeds(claim(owner, 'voter-1', { badge: 417 }));
    // 본인 입장 번호가 아닌 칸은 만들지 못한다.
    await assertFails(setDoc(doc(voter('voter-2'), `lamps/${MID}_500`), { meetingId: MID, badge: 500, state: 'seated', pollId: '' }));
    await assertFails(updateDoc(doc(owner, `lamps/${MID}_417`), { state: 'voted' }));
    await assertSucceeds(setDoc(doc(admin(), `lamps/${MID}_417`), { meetingId: MID, badge: 417, state: 'pending', pollId: 'poll1' }));
    // 유권자 id 를 번호 문서에 넣을 수 없다.
    await assertFails(setDoc(doc(admin(), `lamps/${MID}_418`), { meetingId: MID, badge: 418, state: 'pending', pollId: 'poll1', voterId: 'v2' }));
    // 다른 사람은 내 번호를 켜지 못한다.
    await assertFails(updateDoc(doc(voter('voter-2'), `lamps/${MID}_417`), { state: 'voted' }));
    await assertSucceeds(rosterVote(owner, 'voter-1', '찬성', { lamp: `lamps/${MID}_417` }));
    const lamp = await assertSucceeds(getDoc(doc(voter('voter-2'), `lamps/${MID}_417`)));
    assert.equal(lamp.data().state, 'voted');
    assert.equal(lamp.data().voterId, undefined);
    await assertFails(deleteDoc(doc(voter(), `lamps/${MID}_417`)));
  });

  test('누구나 참여 투표는 같은 계정으로 한 번만 집계된다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll-open'), pollData({ eligibilityMode: 'open' }));
      await setDoc(doc(db, 'polls/poll-open/tally/current'), counts());
      await setDoc(doc(db, 'polls/poll-open/progress/current'), progress());
    });
    await assertSucceeds(openVote(voter(), 'voter-1'));
    await assertFails(openVote(voter(), 'voter-1'));
    await assertSucceeds(openVote(voter('voter-2'), 'voter-2'));
  });

  test('출석 투표는 세션의 유권자만 한 칸 올린다', async () => {
    const now = Date.now();
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll-att'), pollData({ eligibilityMode: 'attendance', eventId: 'elder-vote' }));
      await setDoc(doc(db, 'polls/poll-att/tally/current'), counts());
      await setDoc(doc(db, 'polls/poll-att/progress/current'), progress());
      await setDoc(doc(db, 'voters/v1'), { name: '김철수', externalQrId: '', active: true, createdAt: 1 });
      await setDoc(doc(db, 'attendanceSessions/session_' + UUID), {
        eventId: 'elder-vote',
        voterId: 'v1',
        voterName: '김철수',
        checkedInAt: now,
        expiresAt: now + SESSION_TTL_MS,
        status: 'active',
      });
      await setDoc(doc(db, 'polls/poll-att/participation/v1'), {
        voterId: 'v1',
        voterName: '김철수',
        status: 'pending',
        createdAt: 1,
      });
    });

    await assertSucceeds(attendanceVote(voter(), 'voter-1'));
    await assertFails(getDocs(collection(voter(), 'attendanceSessions')));
    await assertSucceeds(getDoc(doc(voter(), 'attendanceSessions/session_' + UUID)));
  });

  test('투표 인원 미만이면 투표되고 채우면 거부되며 인원은 관리자만 바꾼다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll-cap'), pollData({ eligibilityMode: 'open', expectedCount: 1, castCount: 0 }));
      await setDoc(doc(db, 'polls/poll-cap/tally/current'), counts());
      await setDoc(doc(db, 'polls/poll-cap/progress/current'), progress(0));
      // 투표 문서의 castCount 가 커도 progress 가 상한이면 거부한다.
      await setDoc(doc(db, 'polls/poll-full'), pollData({
        eligibilityMode: 'open',
        expectedCount: 1,
        castCount: 0,
      }));
      await setDoc(doc(db, 'polls/poll-full/tally/current'), counts({ 찬성: 1 }));
      await setDoc(doc(db, 'polls/poll-full/progress/current'), progress(1));
      // progress 가 0이면 투표 문서에 옛 총원이 있어도 표를 받는다.
      await setDoc(doc(db, 'polls/poll-legacy-count'), pollData({
        eligibilityMode: 'open',
        expectedCount: 2,
        castCount: 99,
      }));
      await setDoc(doc(db, 'polls/poll-legacy-count/tally/current'), counts());
      await setDoc(doc(db, 'polls/poll-legacy-count/progress/current'), progress(0));
    });

    await assertSucceeds(voteOpen(voter(), 'voter-1', 'poll-cap'));
    await assertFails(voteOpen(voter('voter-2'), 'voter-2', 'poll-cap'));
    await assertFails(voteOpen(voter('voter-3'), 'voter-3', 'poll-full'));
    await assertSucceeds(updateDoc(doc(admin(), 'polls/poll-full'), { expectedCount: 2 }));
    await assertSucceeds(voteOpen(voter('voter-3'), 'voter-3', 'poll-full'));
    await assertFails(updateDoc(doc(voter(), 'polls/poll-cap'), { expectedCount: 9 }));
    await assertSucceeds(voteOpen(voter('voter-4'), 'voter-4', 'poll-legacy-count'));

    let capPoll;
    let capProgress;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      capPoll = (await getDoc(doc(ctx.firestore(), 'polls/poll-cap'))).data();
      capProgress = (await getDoc(doc(ctx.firestore(), 'polls/poll-cap/progress/current'))).data();
    });
    assert.equal(capPoll.castCount, 0);
    assert.equal(capProgress.castCount, 1);
    await assertFails(getDoc(doc(voter(), 'polls/poll-cap/progress/current')));
    await assertSucceeds(getDoc(doc(admin(), 'polls/poll-cap/progress/current')));
    await assertFails(getDocs(collection(voter(), 'polls/poll-cap/progress')));
  });

  test('당선 기준·과반 분모·참석 인원·결선 필드는 관리자만 정해진 값으로 쓴다', async () => {
    const db = admin();
    const waiting = (overrides = {}) =>
      pollData({ status: 'waiting', startedAt: null, endsAt: null, castCount: 0, ...overrides });
    await assertSucceeds(setDoc(doc(db, 'polls/president'), waiting({
      type: 'choice',
      options: ['가', '나', '다'],
      passRatio: null,
      winRule: 'majority',
      majorityBase: 'attendees',
    })));
    await assertSucceeds(setDoc(doc(db, 'polls/runoff'), waiting({
      type: 'choice',
      options: ['가', '나'],
      winRule: 'plurality',
      majorityBase: 'attendees',
      runoffOf: 'president',
    })));
    await assertSucceeds(setDoc(doc(db, 'polls/single'), waiting({ majorityBase: 'excludeAbstain' })));
    await assertFails(setDoc(doc(db, 'polls/bad-rule'), waiting({ winRule: 'unanimous' })));
    await assertFails(setDoc(doc(db, 'polls/bad-base'), waiting({ majorityBase: 'everyone' })));
    await assertFails(setDoc(doc(db, 'polls/bad-count'), waiting({ attendeeCount: -1 })));
    await assertFails(setDoc(doc(db, 'polls/bad-count2'), waiting({ attendeeCount: '120' })));
    await assertFails(setDoc(doc(db, 'polls/bad-runoff'), waiting({ runoffOf: 7 })));
    await assertFails(setDoc(doc(voter(), 'polls/by-voter'), waiting({ winRule: 'majority' })));

    // 수정 화면은 선택 투표가 아니면 winRule 을 null 로 쓴다
    await assertSucceeds(updateDoc(doc(db, 'polls/single'), { winRule: null, majorityBase: 'attendees' }));

    // 마감 때 참석 인원을 굳힌다. 투표자는 고치지 못한다.
    await seed(async (raw) => {
      await setDoc(doc(raw, 'polls/live'), pollData({ majorityBase: 'attendees' }));
    });
    await assertFails(updateDoc(doc(voter(), 'polls/live'), { attendeeCount: 3 }));
    await assertSucceeds(updateDoc(doc(db, 'polls/live'), {
      status: 'closed',
      closedAt: Date.now(),
      castCount: 120,
      attendeeCount: 120,
    }));
    await assertFails(updateDoc(doc(db, 'polls/live'), { attendeeCount: 1.5 }));
  });

  test('마감된 예전 투표의 castCount 는 투표 문서에서 그대로 읽힌다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/old-closed'), pollData({
        status: 'closed',
        showResults: true,
        closedAt: 2,
        castCount: 7,
        expectedCount: 7,
      }));
      await setDoc(doc(db, 'polls/old-closed/tally/current'), counts({ 찬성: 4, 반대: 3 }));
    });

    const poll = await assertSucceeds(getDoc(doc(voter(), 'polls/old-closed')));
    assert.equal(poll.data().castCount, 7);
    const tally = await assertSucceeds(getDoc(doc(voter(), 'polls/old-closed/tally/current')));
    assert.equal(tally.data().counts['찬성'], 4);
    await assertFails(getDoc(doc(voter(), 'polls/old-closed/progress/current')));
  });

  test('투표자는 명단(voters 및 voterDirectory)과 예전 선점 컬렉션을 읽지 못한다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'voters/v1'), {
        name: '김철수',
        externalQrId: 'qr-1',
        memberNo: '12',
        active: true,
        createdAt: 1,
      });
      await setDoc(doc(db, 'voterDirectory/v1'), {
        name: '김철수',
        active: true,
        createdAt: 1,
      });
      await setDoc(doc(db, `claimedNames/${MID}_v1`), {
        meetingId: MID,
        reissue: false,
      });
    });

    await assertFails(getDoc(doc(voter(), 'voters/v1')));
    await assertFails(getDocs(collection(voter(), 'voters')));
    await assertFails(getDoc(doc(voter(), 'voterDirectory/v1')));
    await assertFails(getDocs(collection(voter(), 'voterDirectory')));
    await assertFails(getDoc(doc(voter(), `claimedNames/${MID}_v1`)));
    await assertFails(setDoc(doc(voter(), 'voterDirectory/v2'), {
      name: '이영희',
      active: true,
      createdAt: 1,
    }));

    const hidden = await assertSucceeds(getDoc(doc(admin(), 'voters/v1')));
    assert.equal(hidden.data().externalQrId, 'qr-1');
    assert.equal(hidden.data().memberNo, '12');
    const dir = await assertSucceeds(getDoc(doc(admin(), 'voterDirectory/v1')));
    assert.deepEqual(Object.keys(dir.data()).sort(), ['active', 'createdAt', 'name']);
  });

  test('results 필드가 없는 투표 목록은 인증된 사용자가 읽는다', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/poll1'), pollData({ status: 'waiting' }));
    });
    await assertSucceeds(getDocs(collection(voter(), 'polls')));
    await assertFails(getDocs(collection(unauth(), 'polls')));
  });

  test('투표자 화면의 오늘·진행 중 투표 쿼리는 지난 마감 투표를 빼고 읽힌다', async () => {
    const since = Date.parse('2026-11-28T15:00:00.000Z');
    await seed(async (db) => {
      await setDoc(doc(db, 'polls/old'), pollData({ status: 'closed', createdAt: since - 86400000, startedAt: since - 86000000, closedAt: since - 85000000 }));
      await setDoc(doc(db, 'polls/waitingOld'), pollData({ status: 'waiting', createdAt: since - 86400000 }));
      await setDoc(doc(db, 'polls/today'), pollData({ status: 'closed', createdAt: since + 1000, startedAt: since + 2000, closedAt: since + 3000 }));
      await setDoc(doc(db, 'polls/startedToday'), pollData({ status: 'closed', createdAt: since - 1000, startedAt: since + 5000, closedAt: since + 6000 }));
    });
    const openQuery = (db) => query(collection(db, 'polls'), where('status', 'in', ['waiting', 'active']));
    const closedTodayQuery = (db) => query(collection(db, 'polls'), where('closedAt', '>=', since));
    const open = await assertSucceeds(getDocs(openQuery(voter())));
    const closed = await assertSucceeds(getDocs(closedTodayQuery(voter())));
    assert.deepEqual(open.docs.map((d) => d.id).sort(), ['waitingOld']);
    assert.deepEqual(closed.docs.map((d) => d.id).sort(), ['startedToday', 'today']);
    await assertFails(getDocs(openQuery(unauth())));
    await assertFails(getDocs(closedTodayQuery(unauth())));
  });
});

describe('realtime database rules', () => {
  const sessionId = `session_${UUID}`;
  const clientId = `client_${UUID}`;

  test('인증 없는 읽기 쓰기와 다른 경로는 거부한다', async () => {
    const db = testEnv.unauthenticatedContext().database();
    await assertFails(get(ref(db, 'presence')));
    await assertFails(set(ref(db, 'presence/' + sessionId), presenceBody('nobody')));
    await assertFails(set(ref(db, 'stolen'), { any: true }));
  });

  test('본인 presence 와 오늘 방문 기록만 정해진 필드로 쓴다', async () => {
    const db = testEnv.authenticatedContext('voter-1').database();
    const presenceRef = ref(db, `presence/${sessionId}`);
    await assertSucceeds(set(presenceRef, presenceBody('voter-1')));
    await assertSucceeds(update(presenceRef, { lastSeenAt: Date.now() }));
    await assertFails(update(presenceRef, { choice: '찬성' }));
    const other = testEnv.authenticatedContext('voter-2').database();
    await assertFails(remove(ref(other, `presence/${sessionId}`)));
    await assertSucceeds(remove(presenceRef));

    const visitorRef = ref(db, `visitors/2026-11-02/${clientId}`);
    await assertSucceeds(set(visitorRef, {
      authUid: 'voter-1',
      firstSeenAt: 1,
      lastSeenAt: 1,
      visitCount: 1,
    }));
    await assertSucceeds(update(visitorRef, { lastSeenAt: 2, visitCount: 2 }));
    await assertFails(set(ref(db, `visitors/2026-11-02/${clientId}`), {
      authUid: 'voter-1',
      firstSeenAt: 1,
      lastSeenAt: 2,
      visitCount: 2,
      choice: '찬성',
    }));
    await assertSucceeds(get(ref(db, 'visitors/2026-11-02')));
  });

  test('authUid 없는 presence 와 visitors 는 읽기와 새 쓰기를 막지 않는다', async () => {
    const legacySession = 'session_bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    const legacyClient = 'client_bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.database();
      await set(ref(adminDb, `presence/${legacySession}`), {
        clientId: legacyClient,
        connectedAt: 1,
        lastSeenAt: 1,
      });
      await set(ref(adminDb, `visitors/2026-11-02/${legacyClient}`), {
        firstSeenAt: 1,
        lastSeenAt: 1,
        visitCount: 2,
      });
    });

    const db = testEnv.authenticatedContext('voter-1').database();
    const other = testEnv.authenticatedContext('voter-2').database();
    const presence = await assertSucceeds(get(ref(db, 'presence')));
    assert.equal(presence.child(legacySession).child('lastSeenAt').val(), 1);
    assert.equal(presence.child(legacySession).child('authUid').val(), null);
    await assertSucceeds(set(ref(db, `presence/session_${UUID}`), presenceBody('voter-1')));
    await assertFails(remove(ref(other, `presence/${legacySession}`)));
    const still = await assertSucceeds(get(ref(db, `presence/${legacySession}`)));
    assert.equal(still.child('authUid').val(), null);
    await assertSucceeds(set(ref(db, `presence/${legacySession}`), {
      clientId: legacyClient,
      authUid: 'voter-1',
      connectedAt: 1,
      lastSeenAt: 2,
    }));
    await assertFails(remove(ref(other, `presence/${legacySession}`)));
    await assertSucceeds(set(ref(db, `visitors/2026-11-02/${legacyClient}`), {
      authUid: 'voter-1',
      firstSeenAt: 1,
      lastSeenAt: 3,
      visitCount: 3,
    }));
    const visitor = await assertSucceeds(get(ref(db, `visitors/2026-11-02/${legacyClient}`)));
    assert.equal(visitor.child('visitCount').val(), 3);
    assert.equal(visitor.child('authUid').val(), 'voter-1');
  });
});

function presenceBody(uid) {
  return {
    clientId: `client_${UUID}`,
    authUid: uid,
    connectedAt: 10,
    lastSeenAt: 10,
  };
}

async function seedMeeting(mid = MID, code = CODE) {
  await seed(async (db) => {
    await setDoc(doc(db, 'meeting/current'), { roomCode: code, meetingId: mid, updatedAt: 1 });
    await setDoc(doc(db, 'meetingPublic/current'), { meetingId: mid, updatedAt: 1 });
    await setDoc(doc(db, 'entryCodes/' + codeHash(mid, code)), { meetingId: mid, createdAt: 1 });
  });
}

function checkinBody(uid, { voterId = uid, badge, name = `${badge}번`, code = CODE, mid = MID, extra = {} }) {
  return {
    meetingId: mid,
    voterId,
    voterName: name,
    claimedAt: Date.now(),
    claimToken: UUID,
    authUid: uid,
    badge,
    codeHash: codeHash(mid, code),
    revoked: false,
    ...extra,
  };
}

/** 앱의 exitOwnCheckin 과 같은 쓰기. */
function selfExit(db, uid, badge, { alsoRevoke = true, alsoDeleteLamp = true, mid = MID } = {}) {
  return runTransaction(db, async (tx) => {
    if (alsoRevoke) tx.update(doc(db, `checkins/${mid}_${uid}`), { revoked: true });
    if (alsoDeleteLamp) tx.delete(doc(db, `lamps/${mid}_${badge}`));
  });
}

/** 앱의 claimRosterSeat 와 같은 쓰기 (코드 전용). */
function claim(db, uid, opts) {
  const mid = opts.mid ?? MID;
  return runTransaction(db, async (tx) => {
    tx.set(doc(db, `checkins/${mid}_${uid}`), checkinBody(uid, opts));
    tx.set(doc(db, `lamps/${mid}_${opts.badge}`), { meetingId: mid, badge: opts.badge, state: 'seated', pollId: '' });
  });
}

async function seedRoster() {
  await seed(async (db) => {
    await setDoc(doc(db, 'polls/poll1'), pollData({ meetingId: MID }));
    await setDoc(doc(db, 'polls/poll1/tally/current'), counts());
    await setDoc(doc(db, 'polls/poll1/progress/current'), progress());
    await setDoc(doc(db, `checkins/${MID}_voter-1`), checkinBody('voter-1', { badge: 417 }));
    await setDoc(doc(db, 'polls/poll1/participation/voter-1'), {
      voterId: 'voter-1',
      voterName: '417번',
      status: 'pending',
      createdAt: 1,
    });
  });
}

function rosterVote(db, uid, choice, { lamp } = {}) {
  return runTransaction(db, async (tx) => {
    tx.update(doc(db, `polls/poll1/participation/${uid}`), {
      status: 'completed',
      completedAt: Date.now(),
    });
    tx.update(doc(db, 'polls/poll1/progress/current'), { castCount: increment(1) });
    tx.update(doc(db, 'polls/poll1/tally/current'), { [`counts.${choice}`]: increment(1) });
    tx.set(doc(db, `polls/poll1/voteGuards/${uid}`), { voterId: uid });
    if (lamp) tx.update(doc(db, lamp), { state: 'voted' });
  });
}

function voteOpen(db, uid, pollId) {
  return runTransaction(db, async (tx) => {
    tx.update(doc(db, `polls/${pollId}/progress/current`), { castCount: increment(1) });
    tx.update(doc(db, `polls/${pollId}/tally/current`), { 'counts.찬성': increment(1) });
    tx.set(doc(db, `polls/${pollId}/voteGuards/${uid}`), { createdAt: Date.now() });
  });
}

function openVote(db, uid) {
  return runTransaction(db, async (tx) => {
    tx.update(doc(db, 'polls/poll-open/progress/current'), { castCount: increment(1) });
    tx.update(doc(db, 'polls/poll-open/tally/current'), { 'counts.찬성': increment(1) });
    tx.set(doc(db, `polls/poll-open/voteGuards/${uid}`), { createdAt: Date.now() });
  });
}

function attendanceVote(db, uid) {
  return runTransaction(db, async (tx) => {
    tx.update(doc(db, 'polls/poll-att/participation/v1'), {
      status: 'completed',
      completedAt: Date.now(),
    });
    tx.update(doc(db, 'polls/poll-att/progress/current'), { castCount: increment(1) });
    tx.update(doc(db, 'polls/poll-att/tally/current'), { 'counts.찬성': increment(1) });
    tx.set(doc(db, `polls/poll-att/voteGuards/${uid}`), {
      voterId: 'v1',
      sessionId: 'session_' + UUID,
    });
  });
}


describe('boardState rules', () => {
  test('로그인한 사용자는 현황판 모드를 읽고 관리자만 바꾸며 문서는 지우지 못한다', async () => {
    const now = Date.now();
    await seed(async (db) => {
      await setDoc(doc(db, 'boardState/current'), { mode: 'results', updatedAt: now });
    });

    await assertFails(getDoc(doc(unauth(), 'boardState/current')));
    await assertSucceeds(getDoc(doc(voter(), 'boardState/current')));
    await assertSucceeds(getDoc(doc(admin(), 'boardState/current')));

    await assertFails(setDoc(doc(voter(), 'boardState/current'), { mode: 'standby', updatedAt: now + 1 }));
    await assertSucceeds(setDoc(doc(admin(), 'boardState/current'), { mode: 'standby', updatedAt: now + 1 }));
    await assertSucceeds(setDoc(doc(admin(), 'boardState/current'), { mode: 'results', updatedAt: now + 2 }));
    await assertFails(setDoc(doc(admin(), 'boardState/current'), { mode: 'hidden', updatedAt: now + 3 }));
    await assertFails(setDoc(doc(admin(), 'boardState/current'), { mode: 'standby', updatedAt: now + 3, extra: true }));
    await assertFails(setDoc(doc(admin(), 'boardState/other'), { mode: 'standby', updatedAt: now + 3 }));
    await assertFails(deleteDoc(doc(admin(), 'boardState/current')));
    await assertFails(deleteDoc(doc(voter(), 'boardState/current')));
  });
});
