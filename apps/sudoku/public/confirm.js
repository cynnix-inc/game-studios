// Email scanners can fetch a link before delivery. Keep the one-time hash out
// of HTTP requests and browser history, and only redeem it on a user action.
(() => {
  const sites = ['https://stage.sudoku.cynnix.com', 'https://sudoku.cynnix.com'];
  const button = document.querySelector('button');
  const message = document.getElementById('message');
  const help = message.textContent;
  let match;

  function readLink() {
    match = /^#(signup|magiclink)-([a-f0-9]{56})$/.exec(location.hash);
    history.replaceState(null, '', location.pathname);
    if (!sites.includes(location.origin)) match = null;
    message.textContent = match
      ? 'Continue only if you requested this sign-in link. Otherwise, close this page.'
      : help;
    document.querySelector('a').hidden = Boolean(match);
    button.hidden = !match;
    button.disabled = !match;
  }

  readLink();
  window.addEventListener('hashchange', readLink);
  button.addEventListener('click', () => {
    if (!match || location.hash) return;
    const verify = new URL('https://qrepdrrqycovpizbjvpj.supabase.co/auth/v1/verify');
    verify.searchParams.set('type', match[1]);
    verify.searchParams.set('token', match[2]);
    verify.searchParams.set('redirect_to', location.origin);
    button.disabled = true;
    match = null;
    location.replace(verify.href);
  });
})();
