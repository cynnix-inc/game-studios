/**
 * Copying the share block to the clipboard, web only.
 *
 * `navigator.clipboard` is unavailable on plain http origins and in older browsers, and it rejects
 * outright when the page is not focused. The fallback is the old hidden-textarea trick, which still
 * works everywhere it matters. Neither path exists off the web, so the caller must guard on
 * `Platform.OS === 'web'` and show the text for manual selection instead.
 *
 * The decision logic is kept dependency-injected so it can be tested without a DOM.
 */

export type ClipboardEnv = {
  /** Async clipboard API, when the browser exposes one. */
  writeText?: (text: string) => Promise<void>;
  /** Synchronous fallback; returns false when the copy did not happen. */
  legacyCopy?: (text: string) => boolean;
};

/** True when the copy landed. Never throws: a failed copy is a UI state, not an error. */
export async function copyTextToClipboard(text: string, env: ClipboardEnv): Promise<boolean> {
  if (text.length === 0) return false;

  if (env.writeText) {
    try {
      await env.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path below.
    }
  }

  if (env.legacyCopy) {
    try {
      return env.legacyCopy(text);
    } catch {
      return false;
    }
  }

  return false;
}

/** The browser's clipboard capabilities, or an empty env when there is no DOM. */
export function browserClipboardEnv(): ClipboardEnv {
  const env: ClipboardEnv = {};

  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    env.writeText = (text: string) => nav.clipboard.writeText(text);
  }

  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    env.legacyCopy = (text: string) => {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      try {
        area.select();
        return document.execCommand('copy');
      } finally {
        document.body.removeChild(area);
      }
    };
  }

  return env;
}
