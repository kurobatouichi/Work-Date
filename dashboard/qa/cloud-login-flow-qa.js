const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const nodes = new Map();
function node(id) {
  if (!nodes.has(id)) nodes.set(id, {value:'', textContent:'', disabled:false, handlers:{},
    addEventListener(type, handler) { (this.handlers[type] ||= []).push(handler); }});
  return nodes.get(id);
}
let failure, release, calls = 0, bootCalls = 0;
const context = vm.createContext({cloudAuthBound:false, $:node,
  cloudLogin:async(email, password)=>{
    calls++;
    assert.equal(email, 'fixture@example.invalid');
    assert.equal(password, 'fixture-password');
    await new Promise(resolve=>{release=resolve;});
    if (failure) throw new Error(failure);
  }, boot:async()=>{bootCalls++;}, window:{}, localStorage:{}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../../market-cloud/cloud-parts/bindauth.part'),'utf8'), context);
vm.runInContext('cloudBindAuth();cloudBindAuth();', context);
node('cloud-email').value=' fixture@example.invalid ';
node('cloud-password').value='fixture-password';

(async()=>{
  assert.equal(node('cloud-login-form').handlers.submit.length,1,'认证事件只绑定一次');
  const submit=node('cloud-login-form').handlers.submit[0];
  for (const [message, expected] of [
    ['Failed to fetch', /无法连接云端服务/],
    ['Invalid login credentials', /邮箱或密码不正确/],
    ['Email not confirmed', /邮箱尚未验证/],
    ['Too many requests', /过于频繁/],
    ['Supabase 配置缺失，请检查 config.js', /尚未配置/],
    ['模拟服务异常。', /模拟服务异常。如持续出现/]
  ]) {
    failure=message;
    const pending=submit({preventDefault(){}});
    assert.equal(node('cloud-login-btn').disabled,true,'请求未结束时避免重复点击');
    assert.equal(node('cloud-auth-error').textContent,'正在登录…');
    release();await pending;
    assert.match(node('cloud-auth-error').textContent,expected);
    if (message==='Failed to fetch') assert.doesNotMatch(node('cloud-auth-error').textContent,/邮箱|密码/);
    assert.equal(node('cloud-login-btn').disabled,false,'失败后可重试');
    assert.equal(node('cloud-password').value,'fixture-password','失败保留已填写内容');
    assert.equal(bootCalls,0,'认证失败不载入看板');
  }
  failure=null;
  const pending=submit({preventDefault(){}});release();await pending;
  assert.equal(bootCalls,1,'成功后载入看板');
  assert.equal(calls,7,'重复绑定不重复提交');
  assert.equal(node('cloud-login-btn').disabled,false);
  console.log('PASS: login failure distinctions, pending state, retry, preserved fields and successful boot');
})().catch(error=>{console.error(error);process.exitCode=1;});
