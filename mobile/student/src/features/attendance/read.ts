import type { ConnectedAcademy } from "../../api/academies.ts";
import type { AttendanceFailure, AttendancePeriod, AttendanceResult, AttendanceStatus, ClassTarget } from "../../api/attendance.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";

const hasAttendance = (academy: ConnectedAcademy) => academy.participationType === "in_person" && academy.access !== "no_current_year";

export function attendanceAcademies(academies: readonly ConnectedAcademy[]) {
  return academies.filter(hasAttendance);
}

export function classAcademy(academies: readonly ConnectedAcademy[], target: ClassTarget | null) {
  return academies.find((academy) => academy.id === target?.academyId && hasAttendance(academy));
}

export function historyReadKey(academies: readonly ConnectedAcademy[], academyId: string | null, period: AttendancePeriod, status: AttendanceStatus | null) {
  const membership = attendanceAcademies(academies).map(({ id, access }) => `${id}:${access}`).sort();
  return JSON.stringify([membership, academyId, period, status]);
}

export function classReadKey(target: ClassTarget, academy: ConnectedAcademy) {
  return JSON.stringify([academy.id, academy.access, target.sessionId, target.scheduleId, target.startsAt]);
}

export type AttendanceLoad<T> = (signal: AbortSignal) => Promise<AttendanceResult<T>>;
type ReadState<T> = Readonly<{ data: T | null; error: AttendanceFailure | null; retrying: boolean }>;
const INITIAL = { data: null, error: null, retrying: false };
const rechecksAcademies = (error: AttendanceFailure | null) => error === "forbidden" || error === "not_found";
const denied = (error: AttendanceFailure | null) => rechecksAcademies(error) || error === "unauthenticated";

/** Owns one query for one account. A query change creates a new read and disposes its pending work. */
export class AttendanceRead<T> extends Model {
  private readonly request = new LatestRequest();
  private readonly scope: AccountScope;
  private readonly load: AttendanceLoad<T>;
  private state: ReadState<T> = INITIAL;

  constructor(scope: AccountScope, load: AttendanceLoad<T>) {
    super();
    this.scope = scope;
    this.load = load;
  }

  snapshot = (): ReadState<T> => this.scope.isActive ? this.state : INITIAL;

  async refresh(reloadAcademies: () => void, retry = false): Promise<void> {
    // A successful academy recheck can itself request a refresh. Wait for a new query or an explicit retry.
    if (!this.scope.isActive || this.state.retrying || (!retry && denied(this.state.error))) return;
    const ticket = this.request.begin();
    const previous = this.state;
    this.state = { ...previous, retrying: retry };
    this.changed();
    let result: AttendanceResult<T>;
    try {
      result = await this.load(ticket.signal);
    } catch {
      result = { ok: false, error: "unavailable" };
    }
    if (!ticket.isCurrent() || !this.scope.isActive) return;

    if (result.ok) {
      this.state = { data: result.value, error: null, retrying: false };
    } else if (result.error === "cancelled") {
      this.state = { ...previous, retrying: false };
    } else {
      this.state = { data: denied(result.error) ? null : previous.data, error: result.error, retrying: false };
    }
    this.changed();
    if (!result.ok && rechecksAcademies(result.error)) reloadAcademies();
  }

  pause(): void {
    this.request.cancel();
    if (this.state.retrying) {
      this.state = { ...this.state, retrying: false };
      this.changed();
    }
  }

  clear(): void {
    this.request.cancel();
    this.state = INITIAL;
    this.changed();
  }
}
