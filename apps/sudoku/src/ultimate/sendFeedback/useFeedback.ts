import { create } from 'zustand';

import { activeAccountId, onAccountChanged } from '../../services/accountScope';
import { getStoredAccessSession } from '../../services/auth';
import { feedbackCall, FeedbackError, troubleOf, type Trouble } from './api';
import { keyInHash, siteOf, type Line, type ListedItem } from './model';
import { composePicture, takePicture, type Picture } from './picture';

/**
 * Who has Send feedback here: whoever this device was given a private link for, or else whoever is
 * signed in, when the owner added their email. Without access no screen shows a trace of it. For a
 * guest the server is never asked.
 */
type Who = { key: string; account?: undefined } | { account: string; key?: undefined };
export type Access = Who & { name: string; owner: boolean };

export type FeedbackPage =
  | { name: 'welcome' | 'send' | 'sent' | 'list' | 'people' }
  | { name: 'item'; id: number };

export type Draft = {
  /** Made here, so sending again after a bad connection doesn't make a second one. */
  ref: string;
  place: string;
  words: string;
  lines: readonly Line[];
  picture: Picture | 'taking' | { failed: string };
};

type FeedbackState = {
  access: Access | null;
  /** Answers not read yet, and the newest of those. */
  unread: number;
  newest: number | null;
  /** How many items wait for a word from this player. */
  waiting: number;
  /** The list as it was last read, so it's there at once on the way back from an item. */
  items: readonly ListedItem[] | null;
  /** What is open, the page on screen last. Empty when it's closed. */
  trail: readonly FeedbackPage[];
  draft: Draft | null;
  sending: boolean;
  /** A private link that was just opened. */
  link: { key: string; state: 'checking' | 'noAccess' | 'offline' } | null;
};

const STORED = 'us3.feedback.v1';

function readAccess(): Access | null {
  if (typeof window === 'undefined') return null;
  try {
    const { key, account, name, owner } = (JSON.parse(window.localStorage.getItem(STORED) ?? 'null') ?? {}) as Record<string, unknown>;
    const who = typeof key === 'string' ? { key } : typeof account === 'string' ? { account } : null;
    return who && typeof name === 'string' ? { ...who, name, owner: owner === true } : null;
  } catch {
    return null;
  }
}

function writeAccess(access: Access | null): void {
  try {
    if (access) window.localStorage.setItem(STORED, JSON.stringify(access));
    else window.localStorage.removeItem(STORED);
  } catch {
    // Storage is blocked or full: it works until the game is closed.
  }
}

const CLOSED = { trail: [], draft: null, sending: false, link: null } as const;
const NOTHING_KNOWN = { unread: 0, newest: null, waiting: 0, items: null } as const;

/** What came with an account waits until it's clear who is signed in (followAccount). */
const atStart = (): Access | null => {
  const saved = readAccess();
  return saved?.key === undefined ? null : saved;
};

export const useFeedback = create<FeedbackState>(() => ({ access: atStart(), ...NOTHING_KNOWN, ...CLOSED }));
const { getState: get, setState: set } = useFeedback;

async function call<T>(who: Who, name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
  if (who.key !== undefined) return feedbackCall<T>(name, { ...args, p_key: who.key }, timeoutMs);
  const session = await getStoredAccessSession();
  // It can't be read right now, or it's somebody else's already.
  if (!session || session.userId !== who.account) throw new FeedbackError('failed');
  return feedbackCall<T>(name, { ...args, p_key: null }, timeoutMs, session.token);
}

type Hello = { name: string; owner: boolean; first: boolean; unread: number; newest: number | null; waiting: number };

function give(who: Who, { name, owner, unread, newest, waiting }: Hello): void {
  const access = { ...who, name, owner };
  writeAccess(access);
  set({ access, items: null, unread, newest, waiting });
}

function forget(): void {
  writeAccess(null);
  set({ access: null, ...NOTHING_KNOWN });
}

// ---- The private link ----

/** The link this device was given: checks it, and remembers it when it's good. */
export async function acceptLink(key: string): Promise<void> {
  const { trail } = get();
  set({
    link: { key, state: 'checking' },
    trail: trail.some((page) => page.name === 'welcome') ? trail : [...trail, { name: 'welcome' }],
  });
  try {
    give({ key }, await call<Hello>({ key }, 'hello'));
    set({ link: null });
  } catch (error) {
    set({ link: { key, state: troubleOf(error) === 'noAccess' ? 'noAccess' : 'offline' } });
  }
}

// ---- The account ----

const ASK_AGAIN_MS = 5 * 60_000;
let asked = { account: '', at: 0 };

/** Did the owner add whoever is signed in? */
async function askForAccount(): Promise<void> {
  const account = activeAccountId();
  if (!account || get().access || (asked.account === account && Date.now() - asked.at < ASK_AGAIN_MS)) return;
  asked = { account, at: Date.now() };
  try {
    const said = await call<Hello>({ account }, 'hello');
    if (get().access || activeAccountId() !== account) return;
    give({ account }, said);
    if (said.first && !get().trail.length) set({ trail: [{ name: 'welcome' }] });
  } catch (error) {
    // Not on the list is an answer. Anything else: it asks again the next time they come back.
    if (troubleOf(error) !== 'noAccess') asked = { account: '', at: 0 };
  }
}

/** Somebody signed in or out. What came with an account goes with it. A private link stays. */
function followAccount(): void {
  const { access } = get();
  if (access?.key !== undefined) return;
  const account = activeAccountId();
  const saved = readAccess();
  if (account && saved?.account === account) return set({ access: saved });
  if (saved?.account !== undefined) writeAccess(null);
  if (access) set({ access: null, ...NOTHING_KNOWN, ...CLOSED });
  void askForAccount();
}

let started = false;
/**
 * Takes the private link this page was opened with (takeLink.ts), and any that's opened while it's up.
 * For a player who is signed in, it asks when the game opens and when they come back to it.
 */
export function startFeedback(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  const page = window as Window & { __feedbackLink?: string };
  const take = () => {
    const key = keyInHash(page.__feedbackLink ?? '');
    delete page.__feedbackLink;
    if (key) void acceptLink(key);
  };
  take();
  window.addEventListener('feedbacklink', take);
  onAccountChanged(followAccount);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void askForAccount(); });
}

/** Anything asked with the access this device has. Once that is refused, the device forgets it. */
export async function askFeedback<T>(name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
  const { access } = get();
  if (!access) throw new FeedbackError('noAccess');
  try {
    return await call<T>(access, name, args, timeoutMs);
  } catch (error) {
    const now = get().access;
    if (troubleOf(error) === 'noAccess' && now?.key === access.key && now?.account === access.account) forget();
    throw error;
  }
}

/** Is there an answer to read? Says nothing when it can't be asked. */
export async function checkAnswers(): Promise<void> {
  if (!get().access) return;
  try {
    const { unread, newest, waiting } = await askFeedback<Hello>('hello');
    set({ unread, newest, waiting });
  } catch {
    // Offline, or it was taken away (askFeedback has dealt with that).
  }
}

// ---- Opening, moving around and closing ----

export function openFeedback(place: string): void {
  const { access, trail } = get();
  if (!access || trail.length) return;
  const ref = crypto.randomUUID();
  set({ trail: [{ name: 'send' }], draft: { ref, place, words: '', lines: [], picture: 'taking' } });
  void checkAnswers();
  const keep = (picture: Draft['picture']) => {
    const { draft } = get();
    if (draft?.ref === ref) set({ draft: { ...draft, picture } });
  };
  // The send screen shows first. Then the picture is taken of what is behind it.
  requestAnimationFrame(() => setTimeout(() => {
    takePicture().then(keep, (error: unknown) => keep({ failed: String(error instanceof Error ? error.message : error).slice(0, 80) }));
  }, 30));
}

export const editDraft = (change: Partial<Pick<Draft, 'words' | 'lines'>>): void => {
  const { draft } = get();
  if (draft) set({ draft: { ...draft, ...change } });
};

/** Whether closing now would lose something. */
export const hasDraft = (): boolean => {
  const { draft } = get();
  return Boolean(draft && (draft.words.trim() || draft.lines.length));
};

export const goTo = (page: FeedbackPage): void => set({ trail: [...get().trail, page] });
export const closeFeedback = (): void => set(CLOSED);
export const goBack = (): void => {
  const trail = get().trail.slice(0, -1);
  if (trail.length) set({ trail });
  else closeFeedback();
};

/** Null once it's sent. Otherwise what went wrong, with everything still there to try again. */
export async function sendDraft(details: object): Promise<Trouble | null> {
  const { draft, sending } = get();
  if (!draft || sending) return null;
  set({ sending: true });
  try {
    const taken = typeof draft.picture === 'object' && 'canvas' in draft.picture ? draft.picture : null;
    await askFeedback('send', {
      p_ref: draft.ref,
      p_site: siteOf(window.location.origin),
      p_place: draft.place,
      p_words: draft.words,
      p_details: { ...details, picture: taken ? 'taken' : typeof draft.picture === 'object' ? draft.picture : 'not ready' },
      p_picture: taken ? composePicture(taken, draft.lines) : null,
    }, 60_000);
  } catch (error) {
    set({ sending: false });
    return troubleOf(error);
  }
  set({ draft: null, sending: false, trail: [{ name: 'sent' }] });
  return null;
}
