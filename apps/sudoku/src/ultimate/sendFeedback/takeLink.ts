/**
 * Runs in the page's head (app/+html.tsx), before the router reads the address. Takes the key of a
 * private link out of it, so it isn't in what the player copies or shares from there. The game can
 * already be open when the link is tapped: then the router must not hear of it, or it would leave the
 * puzzle for Home. useFeedback.ts picks the key up.
 */
export const TAKE_LINK_SCRIPT = `(function () {
  function take(event) {
    if (location.hash.indexOf('#feedback=') !== 0) return;
    window.__feedbackLink = location.hash;
    history.replaceState(history.state, '', location.pathname + location.search);
    if (!event) return;
    event.stopImmediatePropagation();
    window.dispatchEvent(new Event('feedbacklink'));
  }
  take();
  window.addEventListener('popstate', take, true);
  window.addEventListener('hashchange', take, true);
})();`;
