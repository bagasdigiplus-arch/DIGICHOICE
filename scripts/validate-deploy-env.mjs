export function deploymentContext(env) {
  const explicit = env.DIGICHOICE_DEPLOYMENT_CONTEXT || env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT;
  const signals = [env.VERCEL_ENV,env.VERCEL_TARGET_ENV,
      env.CONTEXT === 'production' ? 'production' : ['deploy-preview','branch-deploy'].includes(env.CONTEXT) ? 'preview' : ''].filter(v=>v==='production'||v==='preview');
  if (new Set(signals).size>1) throw new Error('Hosting deployment signals conflict.');
  const provider=signals[0];
  if (explicit && provider && explicit !== provider) throw new Error('Deployment context conflicts with hosting provider.');
  return explicit || provider || 'local';
}

export function productionDeploymentErrors(env) {
  const context = deploymentContext(env);
  const production = context === 'production';
  const qa = env.DIGICHOICE_PREVIEW_ISOLATED === '1' || env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED === '1';
  const errors = [];
  if (production && qa) errors.push('Isolated QA configuration must never be used in Production.');
  if (!production && !qa) return [];
  if (qa && (context !== 'preview' || env.DIGICHOICE_PREVIEW_ISOLATED !== '1' ||
      env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED !== '1' || !env.NEXT_PUBLIC_SPREADSHEET_ID?.trim() ||
      env.NEXT_PUBLIC_SPREADSHEET_ID === '1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4')) {
    errors.push('Isolated QA requires a separate non-production spreadsheet and both preview flags.');
  }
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
  if (production && (!env.NEXT_PUBLIC_SPREADSHEET_ID?.trim() || env.NEXT_PUBLIC_SPREADSHEET_ID === '1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4')) errors.push('Production requires a separate catalog workbook; the original mixed workbook cannot be public.');
  if (production && env.DIGICHOICE_SHARED_MASTER !== '1') errors.push('Production requires durable shared master.');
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
