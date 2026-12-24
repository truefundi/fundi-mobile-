import { isTerminated, type Job } from '@/constants/jobs';
import { localeTag, tr } from '@/i18n';

export type JobTone = 'action' | 'progress' | 'waiting' | 'done' | 'stopped';

/**
 * Where a job stands, in the words shown on job lists. Derived from the same
 * backend fields as the chat tracker, so a card and its chat always agree.
 */
export type JobSummary = {
  /** Short status, e.g. "Agree on a price". */
  label: string;
  /** One line explaining it, e.g. "Chat with Alex to agree the price." */
  hint: string;
  tone: JobTone;
  /** The viewer owes the next step. */
  yourTurn: boolean;
  /** Steps done on the four-step tracker (0–4): found, agreed, started, ended. */
  stepsDone: number;
  /** Still going (as opposed to completed or cancelled). */
  ongoing: boolean;
};

// Work has started once the technician is working, on hold or finished.
const WORK_STARTED = new Set(['IN_PROGRESS', 'ON_HOLD', 'COMPLETED']);

/** "until 19:42" for the confirmation window, or nothing. */
function until(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : tr().job.summary.completesAt(date.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit' }));
}

function money(amount?: number) {
  return amount ? `RWF ${amount.toLocaleString()}` : null;
}

function closedSummary(job: Job, viewer: 'client' | 'technician'): JobSummary | null {
  const t = tr().job.summary;
  if (job.status === 'COMPLETED') {
    const price = money(job.agreedPrice);
    return {
      label: t.completed,
      hint: price ? t.finishedPrice(price) : t.finished,
      tone: 'done',
      yourTurn: false,
      stepsDone: 4,
      ongoing: false,
    };
  }
  if (isTerminated(job.status)) {
    return {
      label: job.status === 'DECLINED' ? t.declined : t.cancelled,
      hint:
        job.cancellationReason?.trim() ||
        (viewer === 'client' ? t.canBookAgain : t.calledOff),
      tone: 'stopped',
      yourTurn: false,
      stepsDone: 0,
      ongoing: false,
    };
  }
  return null;
}

/** The client's view of one of their requests. */
export function summarizeClientJob(job: Job): JobSummary {
  const closed = closedSummary(job, 'client');
  if (closed) return closed;

  const t = tr().job.summary;
  const tech = job.technician?.name || undefined;
  const paid = job.bookingFee?.status === 'PAID';
  const assigned = job.status === 'ACTIVE' || job.status === 'IN_PROGRESS';

  if (!paid && !assigned && job.paymentReported) {
    return {
      label: t.confirmingPayment,
      hint: t.confirmingPaymentHint,
      tone: 'waiting',
      yourTurn: false,
      stepsDone: 0,
      ongoing: true,
    };
  }
  if (!paid && !assigned) {
    return {
      label: t.finishBooking,
      hint: job.technician ? t.payToSend(job.technician.name) : t.chooseToSend,
      tone: 'action',
      yourTurn: true,
      stepsDone: 0,
      ongoing: true,
    };
  }
  if (!assigned) {
    const routed = job.routedTechnician;
    if (routed?.pending) {
      return {
        label: t.requestSent,
        hint: t.waitingToAccept(routed.name),
        tone: 'waiting',
        yourTurn: false,
        stepsDone: 0,
        ongoing: true,
      };
    }
    return {
      label: t.notAcceptedYet,
      hint: t.sendToAnother,
      tone: 'action',
      yourTurn: true,
      stepsDone: 0,
      ongoing: true,
    };
  }

  const agreed = Boolean(job.agreedPrice) || job.cooperationStatus === 'CONFIRMED';
  if (!agreed) {
    return {
      label: t.agreeOnPrice,
      hint: t.chatToAgree(tech),
      tone: 'progress',
      yourTurn: false,
      stepsDone: 1,
      ongoing: true,
    };
  }
  if (job.workStatus === 'HEADING_TO_LOCATION' || job.workStatus === 'ARRIVED') {
    const arrived = job.workStatus === 'ARRIVED';
    return {
      label: arrived ? t.technicianArrived : t.onTheWay,
      hint: arrived ? t.isWithYou(tech) : t.isOnTheWay(tech),
      tone: 'progress',
      yourTurn: false,
      stepsDone: 2,
      ongoing: true,
    };
  }
  if (!WORK_STARTED.has(job.workStatus ?? '')) {
    return {
      label: t.confirmed,
      hint: t.waitingToSetOff(money(job.agreedPrice) ?? t.priceAgreed, tech),
      tone: 'waiting',
      yourTurn: false,
      stepsDone: 2,
      ongoing: true,
    };
  }
  if (job.workStatus === 'COMPLETED') {
    return {
      label: t.confirmItIsDone,
      hint: `${t.markedFinished(tech)}${until(job.completionConfirmationDueAt)}`,
      tone: 'action',
      yourTurn: true,
      stepsDone: 3,
      ongoing: true,
    };
  }
  if (job.workStatus === 'ON_HOLD') {
    return {
      label: t.onHold,
      hint: job.workStatusReason?.trim() || t.pausedWork(tech),
      tone: 'waiting',
      yourTurn: false,
      stepsDone: 3,
      ongoing: true,
    };
  }
  return {
    label: t.inProgress,
    hint: t.workingOnIt(tech),
    tone: 'progress',
    yourTurn: false,
    stepsDone: 3,
    ongoing: true,
  };
}

/** The technician's view of a job they were sent or are working on. */
export function summarizeTechnicianJob(job: Job, isRequest: boolean): JobSummary {
  const t = tr().job.summary;
  if (isRequest) {
    return {
      label: t.newRequest,
      hint: t.acceptToAgree,
      tone: 'action',
      yourTurn: true,
      stepsDone: 0,
      ongoing: true,
    };
  }
  const closed = closedSummary(job, 'technician');
  if (closed) return closed;

  const client = job.clientName || undefined;
  const agreed = Boolean(job.agreedPrice) || job.cooperationStatus === 'CONFIRMED';
  if (!agreed) {
    return {
      label: t.agreeOnPrice,
      hint: t.proposeTo(client),
      tone: 'progress',
      yourTurn: false,
      stepsDone: 1,
      ongoing: true,
    };
  }
  if (job.workStatus === 'HEADING_TO_LOCATION') {
    return {
      label: t.onYourWay,
      hint: t.tapArrived,
      tone: 'progress',
      yourTurn: true,
      stepsDone: 2,
      ongoing: true,
    };
  }
  if (job.workStatus === 'ARRIVED') {
    return {
      label: t.startTheWork,
      hint: t.arrivedStartInChat,
      tone: 'action',
      yourTurn: true,
      stepsDone: 2,
      ongoing: true,
    };
  }
  if (!WORK_STARTED.has(job.workStatus ?? '')) {
    return {
      label: t.setOff,
      hint: t.tellWhenOnWay(money(job.agreedPrice) ?? t.priceAgreed, client),
      tone: 'action',
      yourTurn: true,
      stepsDone: 2,
      ongoing: true,
    };
  }
  if (job.workStatus === 'COMPLETED') {
    return {
      label: t.waitingForClient,
      hint: `${t.needsToConfirm(client)}${until(job.completionConfirmationDueAt)}`,
      tone: 'waiting',
      yourTurn: false,
      stepsDone: 3,
      ongoing: true,
    };
  }
  if (job.workStatus === 'ON_HOLD') {
    return {
      label: t.onHold,
      hint: job.workStatusReason?.trim() ? t.holdResume(job.workStatusReason.trim()) : t.resumeInChat,
      tone: 'waiting',
      yourTurn: true,
      stepsDone: 3,
      ongoing: true,
    };
  }
  return {
    label: t.inProgress,
    hint: t.markFinishedInChat,
    tone: 'progress',
    yourTurn: true,
    stepsDone: 3,
    ongoing: true,
  };
}

/**
 * Where a job stands, as a value to compare: it differs after every status
 * update, including ones that keep the same place on the tracker (on the way,
 * then arrived), and does not depend on the language.
 */
export function jobStep(job: Job): string {
  return [
    job.status,
    job.workStatus,
    job.cooperationStatus,
    job.agreedPrice,
    job.bookingFee?.status,
    job.paymentReported ? 'reported' : '',
    job.routedTechnician?.id,
    job.routedTechnician?.pending ? 'asked' : '',
  ]
    .map((part) => part ?? '')
    .join('|');
}

/** When a job last moved: finished, changed status, or was made. */
export const lastActive = (job: Job) => job.completedAt ?? job.statusSince ?? job.createdAt;

/** Sort helper: the job that moved most recently first. */
export const newestJobFirst = (a: Job, b: Job) =>
  new Date(lastActive(b)).getTime() - new Date(lastActive(a)).getTime();
