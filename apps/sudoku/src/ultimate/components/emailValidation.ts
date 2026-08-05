// Deliberately minimal pre-send check for the magic-link email field.
// Supabase is the real validator (it has to deliver mail to the address);
// this only keeps the "Send sign-in link" button disabled for obviously-not-an-email input.
export function isValidSignInEmail(raw: string): boolean {
  const email = raw.trim();
  const at = email.indexOf('@');
  return at > 0 && at < email.length - 1;
}
