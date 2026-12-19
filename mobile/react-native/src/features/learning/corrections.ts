// Managers' scoring corrections for assignments and exams: a choice question's correct-answer key moved to another
// existing choice, or a question excluded. Nothing else about an assessment's structure is editable here; authoring
// stays on the web. The server recalculates results privately and keeps announced results official until staff
// announce the corrections. A command names the scoring revision the manager reviewed: when the basis changes
// elsewhere the selection stays but a new correction needs a deliberate review of the latest basis. An unanswered
// command keeps its body and Idempotency-Key so Retry repeats it instead of sending a new one. Leaving it is a
// deliberate choice (`abandon`): the change may have applied, so the basis is reread before any new correction.
import { Model } from '../../core/model.ts'
import { displayScore, formatScore, hundredths } from '../assignments/score.ts'
export { SIGNED_OUT_MESSAGE } from '../assignments/environment.ts'

export type CorrectionChoice = Readonly<{ id: string; letter: string; label: string; correct: boolean }>
export type CorrectionQuestion = Readonly<{
  id: string
  partId: string
  partTitle: string
  /** The original number, kept after exclusions (exam-wide for exams, within the part for assignments). */
  number: number
  maxScore: string
  /** Choice questions may have their key corrected; every question may be excluded. */
  choice: boolean
  excluded: boolean
  choices: readonly CorrectionChoice[]
}>

export type CorrectionBasis = Readonly<{
  revision: number
  /** The current effective maximum (excluded questions already removed), as the server reports it. */
  maxScore: string
  questions: readonly CorrectionQuestion[]
  /** Exams refuse excluding the last scored question. */
  keepOneScored: boolean
  /** Assignments: a fast part total whose maximum changes needs re-marking. */
  fastTotals: boolean
}>

export type CorrectionBody =
  | Readonly<{ kind: 'key'; question_id: string; choice_id: string; expected_scoring_revision: number }>
  | Readonly<{ kind: 'exclusion'; question_id: string; expected_scoring_revision: number }>

/** `stale`: the scoring basis changed since review; `refused`: a definitive refusal (permission, state, rule). */
export type CorrectionAnswer =
  | Readonly<{ ok: true; basis: CorrectionBasis }>
  | Readonly<{ ok: false; kind: 'uncertain' | 'stale' | 'refused'; message: string }>

export interface CorrectionPort {
  /** Sends one correction with its key; null when the answer arrived for a selection that is no longer current. */
  send(body: CorrectionBody, key: string): Promise<CorrectionAnswer | null>
  /**
   * Rereads the latest basis (and the workspace's students) after a conflict or an abandoned command; null when
   * the read failed or is no longer current.
   */
  reload(): Promise<CorrectionBasis | null>
  newKey(): string
  /** A correction landed: the workspace refreshes its students (private recalculation, pending corrections). */
  onCorrected(): void
  /** An unconfirmed command was left deliberately: it may have applied (the basis reread follows). */
  onAbandoned?(): void
}

export type CorrectionStatus =
  | Readonly<{ kind: 'idle' }>
  | Readonly<{ kind: 'sending' }>
  | Readonly<{ kind: 'uncertain'; message: string }>
  | Readonly<{ kind: 'failed'; message: string }>

export const STALE_MESSAGE = 'The answer key or exclusions changed. Review the latest before correcting.'
export const RECHECK_FAILED_MESSAGE = "Couldn't refresh the answer key. The last change may have applied."
const SETTLED = 'Results recalculate privately. Announced results stay official until you announce the corrections.'

/** The effective maximum once `question` stops counting (null when either value is unreadable). */
export function maxWithout(basis: CorrectionBasis, question: CorrectionQuestion): string | null {
  const total = hundredths(basis.maxScore)
  const part = hundredths(question.maxScore)
  return total === null || part === null || question.excluded ? null : formatScore(Math.max(0, total - part))
}

const keyLetter = (q: CorrectionQuestion) => q.choices.find((c) => c.correct)?.letter ?? null

export class CorrectionModel extends Model {
  basis: CorrectionBasis
  /** The revision the manager reviewed; commands send it. */
  reviewed: number
  selected: string | null = null
  /** The new key chosen for the selected question, until sent. */
  choice: string | null = null
  status: CorrectionStatus = { kind: 'idle' }
  /** The last landed correction, for a short confirmation. */
  notice: string | null = null
  /**
   * After an abandoned command the basis may be out of date: `loading` while it is reread, `failed` until a reread
   * lands. New corrections wait for it.
   */
  recheck: 'loading' | 'failed' | null = null
  private pending: Readonly<{ body: CorrectionBody; key: string }> | null = null
  /** Bumped when a command is abandoned, so an answer for it can never commit. */
  private epoch = 0
  private readonly port: CorrectionPort

  constructor(basis: CorrectionBasis, port: CorrectionPort) {
    super()
    this.basis = basis
    this.reviewed = basis.revision
    this.port = port
  }

  get question(): CorrectionQuestion | null { return this.basis.questions.find((q) => q.id === this.selected) ?? null }
  get busy() { return this.status.kind === 'sending' }
  get uncertain() { return this.status.kind === 'uncertain' }
  /** The latest basis differs from the reviewed one: a new correction needs `review()` first. */
  get stale() { return this.basis.revision !== this.reviewed }
  /** Closing would leave an unconfirmed command behind (Retry is still owed). */
  get locked() { return this.busy || this.uncertain }
  /** The basis must be reread (after an abandoned command) before a new correction. */
  get unsettled() { return this.recheck !== null }

  /** The latest server basis (after any read). Selections stay; a changed revision needs review before sending. */
  update(basis: CorrectionBasis) {
    this.basis = basis
    // Any committed server read settles an owed recheck (reads started before the abandonment never commit).
    this.recheck = null
    if (!this.pending && !this.selected && !this.choice) this.reviewed = basis.revision
    const question = this.question
    if (this.choice && (!question || question.excluded || question.choices.find((c) => c.id === this.choice)?.correct)) this.choice = null
    this.changed()
  }

  /** Deliberate review of the latest basis. */
  review() {
    if (this.pending || this.unsettled) return
    this.reviewed = this.basis.revision
    if (this.status.kind === 'failed') this.status = { kind: 'idle' }
    this.changed()
  }

  select(questionId: string | null) {
    if (this.locked) return
    this.selected = questionId
    this.choice = null
    if (this.status.kind === 'failed') this.status = { kind: 'idle' }
    if (questionId === null && !this.pending) this.reviewed = this.basis.revision
    this.notice = null
    this.changed()
  }

  choose(choiceId: string) {
    const q = this.question
    if (this.locked || !q || !q.choice || q.excluded || !q.choices.some((c) => c.id === choiceId)) return
    this.choice = q.choices.find((c) => c.id === choiceId)?.correct ? null : choiceId
    if (this.status.kind === 'failed') this.status = { kind: 'idle' }
    this.changed()
  }

  /** Why the selected question can't be excluded, or null. */
  excludeBlocker(q: CorrectionQuestion | null = this.question): string | null {
    if (!q) return null
    if (q.excluded) return 'Already excluded'
    if (this.basis.keepOneScored && !this.basis.questions.some((x) => x.id !== q.id && !x.excluded)) return 'At least one question must keep counting.'
    return null
  }

  /** The confirmation text: what changes and what happens to results. */
  impact(kind: 'key' | 'exclusion'): string {
    const q = this.question
    if (!q) return ''
    if (kind === 'key') {
      const to = q.choices.find((c) => c.id === this.choice)?.letter ?? '?'
      return `The correct answer changes from ${keyLetter(q) ?? 'none'} to ${to}. Stored answers are rescored. ${SETTLED}`
    }
    const after = maxWithout(this.basis, q)
    const max = after === null ? '' : ` The maximum changes from ${displayScore(this.basis.maxScore)} to ${after}.`
    const remark = this.basis.fastTotals ? ` Fast-marked totals in ${q.partTitle || 'this part'} need re-marking before their revised results can be announced.` : ''
    return `It stops counting; its number, answers and marks stay.${max}${remark} ${SETTLED} This can't be undone.`
  }

  /** Moves the selected question's key to the chosen choice. */
  correctKey(): Promise<boolean> {
    const q = this.question
    if (!q || !this.choice || this.pending || this.stale || this.unsettled) return Promise.resolve(false)
    return this.run({ kind: 'key', question_id: q.id, choice_id: this.choice, expected_scoring_revision: this.reviewed })
  }

  /** Excludes the selected question. */
  exclude(): Promise<boolean> {
    const q = this.question
    if (!q || this.pending || this.stale || this.unsettled || this.excludeBlocker(q)) return Promise.resolve(false)
    return this.run({ kind: 'exclusion', question_id: q.id, expected_scoring_revision: this.reviewed })
  }

  /** Repeats the unconfirmed command with its body and key. */
  retry(): Promise<boolean> {
    return this.pending && !this.busy ? this.run(this.pending.body) : Promise.resolve(false)
  }

  /**
   * The manager leaves an unconfirmed command without confirming it. Only while uncertain (never while sending):
   * the command and selection are dropped, any answer for it is ignored, and the basis is reread since the server
   * may have applied it. True when the command was left (the sheet may close at once, even offline).
   */
  abandon(): boolean {
    if (!this.uncertain || this.busy) return false
    this.epoch++
    this.pending = null
    this.status = { kind: 'idle' }
    this.selected = null
    this.choice = null
    this.notice = null
    this.changed()
    this.port.onAbandoned?.()
    void this.refresh()
    return true
  }

  /** Rereads the basis after an abandoned command; Retry after a failed reread. */
  async refresh(): Promise<void> {
    if (this.recheck === 'loading' || this.locked) return
    this.recheck = 'loading'
    this.changed()
    const latest = await this.port.reload()
    // Another committed read (or a new command) settled it meanwhile.
    if (this.recheck !== 'loading') return
    if (latest) return this.update(latest)
    this.recheck = 'failed'
    this.changed()
  }

  private async run(body: CorrectionBody): Promise<boolean> {
    if (this.busy) return false
    const pending = this.pending ?? { body, key: this.port.newKey() }
    const epoch = this.epoch
    this.pending = pending
    this.status = { kind: 'sending' }
    this.notice = null
    this.changed()
    const answer = await this.port.send(pending.body, pending.key)
    // Abandoned meanwhile: the reread owns the basis now.
    if (epoch !== this.epoch || this.pending !== pending) return false
    if (!answer) {
      // Another selection now: nothing commits, and Retry stays owed if this model is shown again.
      this.status = { kind: 'uncertain', message: "Couldn't confirm the change. Retry sends the same request." }
      this.changed()
      return false
    }
    if (answer.ok) {
      const q = this.basis.questions.find((x) => x.id === pending.body.question_id)
      this.pending = null
      this.status = { kind: 'idle' }
      this.basis = answer.basis
      this.reviewed = answer.basis.revision
      this.selected = null
      this.choice = null
      this.notice = pending.body.kind === 'key' ? `Answer key corrected for question ${q?.number ?? ''}.` : `Question ${q?.number ?? ''} excluded.`
      this.changed()
      this.port.onCorrected()
      return true
    }
    if (answer.kind === 'uncertain') {
      this.status = { kind: 'uncertain', message: answer.message }
      this.changed()
      return false
    }
    this.pending = null
    if (answer.kind === 'stale') {
      // Keep the selection; show the latest basis and require a deliberate review before a new correction.
      this.status = { kind: 'failed', message: STALE_MESSAGE }
      this.changed()
      const latest = await this.port.reload()
      if (latest) this.update(latest)
      return false
    }
    this.status = { kind: 'failed', message: answer.message }
    this.changed()
    return false
  }
}
