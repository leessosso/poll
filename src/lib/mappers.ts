import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import type { Poll } from '../types';

export function mapPoll(doc: QueryDocumentSnapshot<DocumentData>): Poll {
  const data = doc.data();
  const type = data.type ?? 'yesno';
  const allowAbstain = data.allowAbstain ?? false;
  const options =
    data.options ??
    (type === 'yesno' ? (allowAbstain ? ['찬성', '반대', '기권'] : ['찬성', '반대']) : []);

  return {
    id: doc.id,
    title: data.title ?? '',
    type,
    options,
    status: data.status ?? 'waiting',
    createdAt: data.createdAt ?? 0,
    // 레거시 results 필드는 투표 문서에 남아 있어도 화면에 올리지 않는다.
    results: {},
    // 진행 중 총원은 progress 문서에 있다. 여기 값은 마감 후 또는 예전 투표의 총원이다.
    castCount: typeof data.castCount === 'number' ? data.castCount : 0,
    expectedCount: typeof data.expectedCount === 'number' ? data.expectedCount : undefined,
    showResults: data.showResults ?? false,
    eligibilityMode: data.eligibilityMode ?? 'open',
    allowAbstain,
    eventId: data.eventId,
    meetingId: typeof data.meetingId === 'string' ? data.meetingId : undefined,
    durationSeconds: data.durationSeconds,
    startedAt: data.startedAt,
    endsAt: data.endsAt,
    closedAt: data.closedAt,
    quorumTarget: typeof data.quorumTarget === 'number' ? data.quorumTarget : undefined,
    passRatio: typeof data.passRatio === 'number' ? data.passRatio : undefined,
    winRule: data.winRule === 'plurality' || data.winRule === 'majority' ? data.winRule : undefined,
    majorityBase:
      data.majorityBase === 'attendees' || data.majorityBase === 'excludeAbstain' ? data.majorityBase : undefined,
    attendeeCount: typeof data.attendeeCount === 'number' ? data.attendeeCount : undefined,
    runoffOf: typeof data.runoffOf === 'string' ? data.runoffOf : undefined,
  };
}
