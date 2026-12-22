import type { GarageReadiness } from '@repo/core/api/readiness';
import { GARAGE_NUDGE_ORDER, garageTodo, type GarageTodo } from '@repo/core/garage-readiness';

/**
 * Home's one to-do banner (Partner 1.0.1, the owner's second ask), as pure rules so each
 * is a test. It asks for the single most important item not done (core's garageTodo, the
 * weekly push's order), and never stacks: while the agreement banner shows, that is the
 * to-do and this one waits. The location notice already asks for the map pin, so the pin
 * is never asked for twice. ✕ hides that one item for 7 days on this phone, per garage, so
 * the next missing item can still show the moment the first is hidden or done.
 */
export const TODO_HIDE_MS = 7 * 24 * 60 * 60 * 1000;

/** The phone's key for one item hidden at one garage (expo-secure-store: letters, digits, . - _). */
export function todoHiddenKey(vendorId: string, key: string): string {
  return `detlio.todoHidden.${vendorId.replace(/[^A-Za-z0-9._-]/g, '')}.${key}`;
}

/** The items hidden now: ✕ tapped less than 7 days ago. A time ahead of the clock (it was changed) hides nothing. */
export function hiddenTodos(read: (key: string) => string | null, vendorId: string, now: number): Set<string> {
  const hidden = new Set<string>();
  for (const key of GARAGE_NUDGE_ORDER) {
    const at = Number(read(todoHiddenKey(vendorId, key)));
    if (Number.isFinite(at) && at > 0 && at <= now && now - at < TODO_HIDE_MS) hidden.add(key);
  }
  return hidden;
}

export interface HomeTodoState {
  readiness: Pick<GarageReadiness, 'items'> | undefined;
  hidden: ReadonlySet<string>;
  /** The agreement banner is on Home: it is the one to-do. */
  agreementShowing: boolean;
  /** "Set your garage location" is on Home: it already asks for the pin. */
  locationNotice: boolean;
}

/** The banner's item, or null for none. */
export function homeTodo({ readiness, hidden, agreementShowing, locationNotice }: HomeTodoState): GarageTodo | null {
  if (!readiness || agreementShowing) return null;
  const skip = new Set(hidden);
  if (locationNotice) skip.add('pin');
  return garageTodo(readiness, skip);
}
