// Password accounts never prove that they own a mailbox, and a terminal token
// can sit in a file on another machine. Only a browser session from Google
// sign-in, which verifies the address, can match the server-only admin list.
export function isAdmin(user, list = process.env.OPENVR_ADMIN_EMAILS) {
  if (!user || user.terminal || user.scope !== 'full' || user.provider !== 'google') return false
  const email = user.email
  // Case folding can turn some other letters into ASCII ones, so refuse them.
  if (typeof email !== 'string' || !/^[\x21-\x7e]+@[\x21-\x7e]+$/.test(email)) return false
  return (list || '').toLowerCase().split(/[\s,]+/).includes(email.toLowerCase())
}
