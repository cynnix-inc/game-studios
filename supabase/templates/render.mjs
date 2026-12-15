import { readFileSync, writeFileSync } from 'node:fs';

const stage = 'https://stage.sudoku.cynnix.com';
const live = 'https://sudoku.cynnix.com';
const link = '{{ .ConfirmationURL }}';
const ignore = 'If you didn’t request this, you can ignore this email.';
const support = '<a href="mailto:support@cynnixstudios.com" style="color:#12605a;text-decoration:underline">support@cynnixstudios.com</a>';
const security = 'If you didn’t make this change, secure your sign-in account and contact Cynnix Studios right away using the address below.';

// Use fixed hosts. A mail scanner should never consume a game sign-in on GET.
function gameLink(type) {
  const test = (site) => `or (eq .RedirectTo "${site}") (eq .RedirectTo "${site}/")`;
  const confirm = (site) => `${site}/confirm#${type}-{{ .TokenHash }}`;
  return `{{ if ${test(stage)} }}${confirm(stage)}{{ else if ${test(live)} }}${confirm(live)}{{ else }}${link}{{ end }}`;
}

const emails = {
  signup: {
    subject: 'Ultimate Sudoku · Confirm your email', title: 'Confirm your email',
    body: 'Confirm your email to save your games and pick up where you left off on another device.',
    action: 'Confirm my email', href: gameLink('signup'),
  },
  magiclink: {
    subject: 'Your Ultimate Sudoku sign-in link', title: 'Welcome back',
    body: 'Open your one-time link, then choose <strong>Continue to Sudoku</strong>.',
    action: 'Sign in to Ultimate Sudoku', href: gameLink('magiclink'),
  },
  invite: {
    subject: 'You’re invited to Ultimate Sudoku', title: 'Come play Sudoku',
    body: 'You’ve been invited to create an Ultimate Sudoku account. Accept the invitation to get started.',
    action: 'Accept invitation',
  },
  change: {
    subject: 'Confirm your new Ultimate Sudoku email', title: 'Confirm your email change',
    body: 'Confirm the change to <strong>{{ .NewEmail }}</strong> for your Ultimate Sudoku account.',
    action: 'Confirm email change',
  },
  recovery: {
    subject: 'Reset your Ultimate Sudoku password', title: 'Reset your password',
    body: 'Use the button below to choose a new password for your Ultimate Sudoku account.',
    action: 'Reset password', note: 'If you didn’t request a reset, ignore this email. Your password hasn’t changed.',
  },
  reauth: {
    subject: 'Your Ultimate Sudoku verification code', title: 'Verify it’s you',
    body: 'Enter this one-time code in Ultimate Sudoku to confirm your identity.',
    code: '{{ .Token }}', note: 'Never share this code. If you didn’t request it, ignore this email.',
  },
  'password-changed': {
    title: 'Password changed', body: 'The password for your Ultimate Sudoku account has been changed.',
  },
  'email-changed': {
    title: 'Email address changed',
    body: 'Your sign-in email has changed from <strong>{{ .OldEmail }}</strong> to <strong>{{ .Email }}</strong>.',
  },
  'phone-changed': {
    title: 'Phone number changed',
    body: 'Your phone number has changed from <strong>{{ .OldPhone }}</strong> to <strong>{{ .Phone }}</strong>.',
  },
  'identity-linked': {
    title: 'Sign-in method added',
    body: '<strong>{{ .Provider }}</strong> was linked to your account for <strong>{{ .Email }}</strong>.',
  },
  'identity-removed': {
    title: 'Sign-in method removed',
    body: '<strong>{{ .Provider }}</strong> was removed from your account for <strong>{{ .Email }}</strong>.',
  },
  'mfa-added': {
    title: 'Verification method added',
    body: 'A new verification method (<strong>{{ .FactorType }}</strong>) was added to your account.',
  },
  'mfa-removed': {
    title: 'Verification method removed',
    body: 'A verification method (<strong>{{ .FactorType }}</strong>) was removed from your account.',
  },
};

const table = 'role="presentation" border="0" cellpadding="0" cellspacing="0"';
const font = 'Arial,Helvetica,sans-serif';

// Keep the wordmark, copy, button and verification code usable with images disabled.
function mark() {
  const rows = ['101', '010', '110'].map(row => '<tr>' + [...row].map(cell =>
    `<td width="6" height="6" bgcolor="${cell === '1' ? '#eec27e' : '#6ca4a0'}" style="font-size:1px;line-height:6px;border-radius:1px">&nbsp;</td>`
  ).join('') + '</tr>');
  return `<table role="presentation" aria-hidden="true" border="0" cellpadding="0" cellspacing="2" style="border-collapse:separate">${rows.join('')}</table>`;
}

function action({ action: label, href, code }) {
  if (code) return `<p style="margin:24px 0 0;padding:16px 4px;border-radius:12px;background:#ecf4f0;color:#123f3e;font:700 26px/34px monospace;letter-spacing:3px;text-align:center">${code}</p>`;
  if (!label) return '';
  return `<table ${table} style="margin-top:24px"><tr><td bgcolor="#12605a" align="center" style="border-radius:12px;mso-padding-alt:15px 24px">
      <a href="${href || link}" style="display:inline-block;padding:15px 24px;font:700 16px/22px ${font};color:#ffffff;text-decoration:none;border-radius:12px">${label}</a>
    </td></tr></table>`;
}

function render(email) {
  const { title, body, note } = email;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${email.subject || 'Ultimate Sudoku · ' + title}</title>
  <style>@media only screen and (max-width:480px){.wrap{padding:12px 8px!important}.copy{padding:26px 22px!important}.headline{font-size:27px!important;line-height:33px!important}}</style>
</head>
<body style="margin:0;padding:0;background:#edf2ef">
<table ${table} width="100%" bgcolor="#edf2ef"><tr><td class="wrap" align="center" style="padding:34px 12px">
  <!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
  <table ${table} width="100%" bgcolor="#fffdfa" style="max-width:560px;border-radius:18px;overflow:hidden">
    <tr><td align="center" bgcolor="#103a3f" style="padding:18px 12px;border-radius:18px 18px 0 0">
      <table ${table}><tr><td valign="middle">${mark()}</td>
        <td valign="middle" style="padding-left:10px;color:#fffdfa;font:700 21px/28px ${font};letter-spacing:-0.6px">Ultimate Sudoku</td></tr></table>
    </td></tr>
    <tr><td style="font-size:0;line-height:0"><img src="${live}/first-light-mail.jpg" alt="" width="560" style="display:block;border:0;width:100%;max-width:560px;height:auto"></td></tr>
    <tr><td class="copy" align="left" style="padding:33px 40px 32px;font:16px/25px ${font};color:#385453;word-break:break-word;overflow-wrap:anywhere">
      <h1 class="headline" style="margin:0 0 13px;font:normal 32px/38px Georgia,serif;color:#143b3d">${title}</h1>
      <p style="margin:0">${body}</p>
      ${action(email)}
      <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #dbe4dd;color:#526865;font:14px/21px ${font}">${note || (email.action ? ignore : security)}</p>
      <p style="margin:14px 0 0;color:#526865;font:14px/21px ${font}"><strong>Cynnix Studios</strong><br>${support}</p>
    </td></tr>
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
`;
}

const subjects = {};
function output(file, contents) {
  const target = new URL(file, import.meta.url);
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== contents) throw Error('Regenerate ' + file);
  } else writeFileSync(target, contents);
}

for (const [name, email] of Object.entries(emails)) {
  subjects[name] = email.subject || 'Ultimate Sudoku · ' + email.title;
  output(name + '.html', render(email).replace(/[ \t]+$/gm, ''));
}
output('subjects.json', JSON.stringify(subjects, null, 2) + '\n');
