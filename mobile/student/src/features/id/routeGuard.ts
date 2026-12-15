import type { AccountScope } from "../../core/scope.ts";

/**
 * Whether the ID route must close: no service, no account when it opened, or the account it opened for is
 * no longer the signed-in one (sign-out, rejected session, account switch).
 */
export function shouldCloseId(owner: AccountScope | null, current: AccountScope | null, hasService: boolean): boolean {
  return !hasService || !owner || !owner.isActive || current !== owner;
}
