import test from 'node:test';
import assert from 'node:assert/strict';
import { productionDeploymentErrors } from './validate-deploy-env.mjs';
const good = { VERCEL_ENV:'production', NEXT_PUBLIC_SPREADSHEET_ID:'separate-test-catalog', DIGICHOICE_SHARED_MASTER:'1', STORE_STAFF_PASSCODE:'dummy-test-passcode', AUTH_SESSION_SECRET:'A'.repeat(64), GOOGLE_APPS_SCRIPT_URL:'https://script.google.com/macros/s/test-only/exec', GOOGLE_APPS_SCRIPT_SECRET:'isolated-test-key' };
test('production without required config cannot build', () => {
  assert.equal(productionDeploymentErrors({VERCEL_ENV:'production'}).length,6);
});
test('production with auth and existing server backend passes', () => {
  assert.deepEqual(productionDeploymentErrors(good),[]);
});
test('local and isolated preview without live keys can build', () => {
  assert.deepEqual(productionDeploymentErrors({}),[]);
  assert.deepEqual(productionDeploymentErrors({VERCEL_ENV:'preview'}),[]);
});
test('target environment production validates even with unknown base env', () => {
  assert.equal(productionDeploymentErrors({VERCEL_TARGET_ENV:'production'}).length,6);
});
test('short/equal secrets and insecure/non exec URL are rejected', () => {
  const errors=productionDeploymentErrors({...good,AUTH_SESSION_SECRET:'dummy-test-passcode', GOOGLE_APPS_SCRIPT_URL:'http://example.com'});
  assert.equal(errors.length,3);
  assert(!errors.join(' ').includes('dummy-test-passcode'));
});
test('mobile cannot release without shared master; paired flags pass preflight', () => {
  assert.equal(productionDeploymentErrors({...good,DIGICHOICE_SHARED_MASTER:'0',NEXT_PUBLIC_DIGICHOICE_POS_MOBILE:'1'}).length,2);
  assert.deepEqual(productionDeploymentErrors({...good,NEXT_PUBLIC_DIGICHOICE_POS_MOBILE:'1',DIGICHOICE_SHARED_MASTER:'1'}),[]);
});

test('QA flags are rejected in production and require a distinct explicit sheet', () => {
  const qa = {...good,VERCEL_ENV:'preview',DIGICHOICE_PREVIEW_ISOLATED:'1',NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED:'1',NEXT_PUBLIC_SPREADSHEET_ID:'simulated-only'};
  assert.deepEqual(productionDeploymentErrors(qa),[]);
  assert(productionDeploymentErrors({...qa,VERCEL_ENV:'production'}).length>0);
  assert(productionDeploymentErrors({...qa,NEXT_PUBLIC_SPREADSHEET_ID:'1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4'}).length>0);
});

test('Netlify production uses the same safeguards, previews remain isolated',()=>{
 const netlify={...good,VERCEL_ENV:undefined,CONTEXT:'production'};assert.deepEqual(productionDeploymentErrors(netlify),[]);
 assert(productionDeploymentErrors({...netlify,NEXT_PUBLIC_SPREADSHEET_ID:'1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4'}).length>0);
 assert.deepEqual(productionDeploymentErrors({CONTEXT:'deploy-preview'}),[]);
 assert.throws(()=>productionDeploymentErrors({CONTEXT:'deploy-preview',DIGICHOICE_DEPLOYMENT_CONTEXT:'production'}));
});
