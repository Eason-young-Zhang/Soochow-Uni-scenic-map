const test = require('node:test');
const assert = require('node:assert/strict');
const {validateSecurityConfig} = require('../src/security');
test('startup fails closed; bypass only explicit local development/test',()=>{
  const base={nodeEnv:'production',host:'0.0.0.0',adminAuthBypass:false,adminUsername:'',adminPassword:''};
  assert.throws(()=>validateSecurityConfig(base),/required/);
  assert.throws(()=>validateSecurityConfig({...base,adminUsername:'admin'}),/required/);
  assert.throws(()=>validateSecurityConfig({...base,adminAuthBypass:true}),/requires/);
  assert.throws(()=>validateSecurityConfig({...base,nodeEnv:'development',adminAuthBypass:true}),/requires/);
  assert.doesNotThrow(()=>validateSecurityConfig({...base,nodeEnv:'test',host:'127.0.0.1',adminAuthBypass:true}));
  assert.doesNotThrow(()=>validateSecurityConfig({...base,adminUsername:'admin',adminPassword:'test-password',allowedOrigin:'https://map.example'}));
});

test('proxy trust rejects universal and malformed entries',()=>{
  const base={nodeEnv:'test',host:'127.0.0.1',adminAuthBypass:true};
  for(const proxy of ['*','true','0.0.0.0/0','::/0','127.0.0.1/33','127.0.0.1/1/2'])assert.throws(()=>validateSecurityConfig({...base,trustedProxies:[proxy]}),/TRUSTED_PROXIES/);
  assert.doesNotThrow(()=>validateSecurityConfig({...base,trustedProxies:['127.0.0.1','::1','10.0.0.0/24']}));
});
