import { create } from 'zustand';

import { feedbackCall, FeedbackError, troubleOf, type Trouble } from './api';
import { keyInHash, siteOf, type Line, type ListedItem } from './model';
import { composePicture, takePicture, type Picture } from './picture';

/**
 * Who has Send feedback on this device, and what of it is open. Without a private link there is no
 * access, nothing is asked of the server, and no screen shows a trace of it.
 */
export type Access = { key: string; name: string; owner: boolean };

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
    const saved = JSON.parse(window.localStorage.getItem(STORED) ?? 'null') as Partial<Access> | null;
    return saved && typeof saved.key === 'string' && typeof saved.name === 'string'
      ? { key: saved.key, name: saved.name, owner: saved.owner === true }
      : null;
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

export const useFeedback = create<FeedbackState>(() => ({ access: readAccess(), ...NOTHING_KNOWN, ...CLOSED }));
const { getState: get, setState: set } = useFeedback;

// ---- The private link ----

type Hello = { name: string; owner: boolean; unread: number; newest: number | null; waiting: number };

async function hello(key: string): Promise<void> {
  const { name, owner, ...news } = await feedbackCall<Hello>('hello', { p_key: key });
  const access = { key, name, owner };
  writeAccess(access);
  set({ access, items: null, unread: news.unread, newest: news.newest, waiting: news.waiting });
}

/** The link this device was given: checks it, and remembers it when it's good. */
export async function acceptLink(key: string): Promise<void> {
  const { trail } = get();
  set({
    link: { key, state: 'checking' },
    trail: trail.some((page) => page.name === 'welcome') ? trail : [...trail, { name: 'welcome' }],
  });
  try {
    await hello(key);
    set({ link: null });
  } catch (error) {
    set({ link: { key, state: troubleOf(error) === 'noAccess' ? 'noAccess' : 'offline' } });
  }
}

let started = false;
/** Takes the private link this page was opened with (takeLink.ts), and any that's opened while it's up. */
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
}

/** Anything asked with this device's key. Once the key is refused, this device forgets it. */
export async function askFeedback<T>(name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
  const { access } = get();
  if (!access) throw new FeedbackError('noAccess');
  try {
    return await feedbackCall<T>(name, { ...args, p_key: access.key }, timeoutMs);
  } catch (error) {
    if (troubleOf(error) === 'noAccess' && get().access?.key === access.key) {
      writeAccess(null);
      set({ access: null, ...NOTHING_KNOWN });
    }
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
    // Offline, or the link was taken away (askFeedback has dealt with that).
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
