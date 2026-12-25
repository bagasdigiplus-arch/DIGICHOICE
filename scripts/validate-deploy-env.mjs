export function productionDeploymentErrors(env) {
  if (env.VERCEL_ENV !== 'production' && env.VERCEL_TARGET_ENV !== 'production') return [];
  const errors = [];
  const passcode = env.STORE_STAFF_PASSCODE?.trim();
  const session = env.AUTH_SESSION_SECRET?.trim();
  if (!passcode) errors.push('STORE_STAFF_PASSCODE is missing.');
  if (!session || session.length < 32) errors.push('AUTH_SESSION_SECRET must have at least 32 characters.');
  if (session && passcode && session === passcode) errors.push('AUTH_SESSION_SECRET must differ from the staff passcode.');
  if (!env.GOOGLE_APPS_SCRIPT_SECRET?.trim()) errors.push('GOOGLE_APPS_SCRIPT_SECRET is missing.');
  try {
    const url = new URL(env.GOOGLE_APPS_SCRIPT_URL?.trim() || '');
    if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' || !url.pathname.endsWith('/exec')) {
      errors.push('GOOGLE_APPS_SCRIPT_URL must be an HTTPS Apps Script web app deployment URL ending in /exec.');
    }
  } catch {
    errors.push('GOOGLE_APPS_SCRIPT_URL is missing or invalid.');
  }
  if (env.NEXT_PUBLIC_DIGICHOICE_POS_MOBILE === '1' && env.DIGICHOICE_SHARED_MASTER !== '1') {
    errors.push('Mobile POS requires DIGICHOICE_SHARED_MASTER=1.');
  }
  return errors;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const problems = productionDeploymentErrors(process.env);
  if (problems.length) {
    console.error('DIGICHOICE production deployment blocked:');
    for (const problem of problems) console.error(' - ' + problem);
    console.error('Configure Production environment variables and validate on an isolated preview. Secret values are never logged.');
    process.exitCode = 1;
  }
}
