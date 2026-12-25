import test from 'node:test';
import assert from 'node:assert/strict';
import { productionDeploymentErrors } from './validate-deploy-env.mjs';
const good = { VERCEL_ENV:'production', STORE_STAFF_PASSCODE:'dummy-test-passcode', AUTH_SESSION_SECRET:'A'.repeat(64), GOOGLE_APPS_SCRIPT_URL:'https://script.google.com/macros/s/test-only/exec', GOOGLE_APPS_SCRIPT_SECRET:'isolated-test-key' };
test('production without required config cannot build', () => {
  assert.equal(productionDeploymentErrors({VERCEL_ENV:'production'}).length,4);
});
test('production with auth and existing server backend passes', () => {
  assert.deepEqual(productionDeploymentErrors(good),[]);
});
test('local and isolated preview without live keys can build', () => {
  assert.deepEqual(productionDeploymentErrors({}),[]);
  assert.deepEqual(productionDeploymentErrors({VERCEL_ENV:'preview'}),[]);
});
test('target environment production validates even with unknown base env', () => {
  assert.equal(productionDeploymentErrors({VERCEL_TARGET_ENV:'production'}).length,4);
});
test('short/equal secrets and insecure/non exec URL are rejected', () => {
  const errors=productionDeploymentErrors({...good,AUTH_SESSION_SECRET:'dummy-test-passcode', GOOGLE_APPS_SCRIPT_URL:'http://example.com'});
  assert.equal(errors.length,3);
  assert(!errors.join(' ').includes('dummy-test-passcode'));
});
test('mobile cannot release without shared master; paired flags pass preflight', () => {
  assert.equal(productionDeploymentErrors({...good,NEXT_PUBLIC_DIGICHOICE_POS_MOBILE:'1'}).length,1);
  assert.deepEqual(productionDeploymentErrors({...good,NEXT_PUBLIC_DIGICHOICE_POS_MOBILE:'1',DIGICHOICE_SHARED_MASTER:'1'}),[]);
});
