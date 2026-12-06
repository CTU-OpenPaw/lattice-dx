/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const path=require('node:path');
function load(file,overrides){
  const full=path.resolve(__dirname,'../src/server',file),module={exports:{}};
  const req=createRequire(full);
  vm.runInNewContext('(function(require,module,exports){'+readFileSync(full,'utf8')+'\n})',{URL,URLSearchParams,process,console})(name=>overrides[name]||req(name),module,module.exports);
  return module.exports;
}
Object.assign(process.env,{DX_NATIVE_AUTH_ISSUER:'http://localhost:8081/realms/lattice',DX_NATIVE_AUTH_ORIGIN:'http://localhost:13000',DX_NATIVE_AUTH_CLIENT_ID:'dx-native'});
const verified=Symbol('verified');
function fixture(){
  let enabled=true,role='root',signed=0;
  const mappings=[{userId:12,meta:{issuer:'http://localhost:8081/realms/lattice'}}];
  const repo=name=>({findOne:async()=>name==='authenticators'?(enabled?{name:'native-keycloak'}:null):{id:12,userId:12,organizationId:'org-a'},find:async()=>name==='usersAuthenticators'?mappings:name==='users'?[{id:12}]:[{id:1,organizationId:'org-a'}]});
  const items=new Map(),cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
  const app={db:{getRepository:repo},lockManager:{runExclusive:async(k,fn)=>fn()},authManager:{get:async()=>({signIn:async()=>{signed++;return {token:'host-native-token'};}})}};
  const {createActions}=load('routes.js',{'./oidc':{createOidc:()=>({start:async(state,nonce)=>({url:'http://localhost:8081/auth?state='+state,verifier:'verifier'}),finish:async()=>({sub:'subject',iss:'http://localhost:8081/realms/lattice'})})}});
  const actions=createActions(app,cache,verified),cookies=new Map();
  const ctx=()=>({method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:role},set:()=>{},get:k=>k==='Origin'?'http://localhost:13000':null,is:()=>true,cookies:{get:k=>cookies.get(k),set:(k,v)=>cookies.set(k,v)},redirect(value){this.location=value;},throw(status,message){const e=new Error(message);e.status=status;throw e;}});
  return {ctx,actions,items,cookies,disable:()=>{enabled=false;},nonRoot:()=>{role='ldx_employee';},signed:()=>signed};
}
test('start -> verified callback -> one-time bound finish returns only a native session',async()=>{
  const f=fixture(),start=f.ctx();start.query={authenticator:'native-keycloak',returnTo:'/admin/page'};
  await f.actions.start(start);assert.ok(start.location.startsWith('http://localhost:8081/auth?state='));
  const state=new URL(start.location).searchParams.get('state'),callback=f.ctx();callback.query={state,code:'code'};
  await f.actions.callback(callback);assert.equal(f.signed(),0);assert.ok(!callback.location.includes('host-native-token'));
  const ticket=new URL(callback.location).searchParams.get('ticket'),finish=f.ctx();finish.method='POST';finish.action.params.values={ticket};
  await f.actions.finish(finish);assert.equal(finish.body.token,'host-native-token');assert.equal(finish.body.returnTo,'/admin/page');assert.equal(f.signed(),1);
  await assert.rejects(()=>f.actions.finish(finish));
});
test('wrong browser binding, expired state and callback replay cannot create handoff',async()=>{
  for(const kind of ['binding','expired','replay']){
    const f=fixture(),start=f.ctx();start.query={authenticator:'native-keycloak'};await f.actions.start(start);
    const state=new URL(start.location).searchParams.get('state');
    if(kind==='binding')f.cookies.clear();
    if(kind==='expired')f.items.get('state:'+state).expiresAt=0;
    const cb=f.ctx();cb.query={state,code:'code'};await f.actions.callback(cb);
    if(kind==='replay')await f.actions.callback(cb);
    assert.match(cb.location,/verification_failed/);assert.equal(f.signed(),0);
  }
});
test('disabled provider and unauthorized root mapping/configuration are denied',async()=>{
  const f=fixture();f.disable();const c=f.ctx();c.query={authenticator:'native-keycloak'};await assert.rejects(()=>f.actions.start(c));
  f.nonRoot();const actor=f.ctx();actor.method='POST';await assert.rejects(()=>f.actions.link(actor));await assert.rejects(()=>f.actions.configuration(actor));
});
test('finish requires POST, exact Origin and browser cookie',async()=>{
  const f=fixture();await assert.rejects(()=>f.actions.finish(f.ctx()));
  const c=f.ctx();c.method='POST';c.get=()=> 'https://other.example';await assert.rejects(()=>f.actions.finish(c));
  c.get=()=> 'http://localhost:13000';await assert.rejects(()=>f.actions.finish(c));assert.equal(f.signed(),0);
});
test('authenticator does not accept user-supplied subject or signup through native endpoints',async()=>{
  const {EnterpriseAuth}=load('auth.js',{'@nocobase/auth':{BaseAuth:class{constructor(c){this.ctx=c.ctx;this.authenticator=c.authenticator;}}}});
  const a=new EnterpriseAuth({ctx:{db:{getCollection:()=>({})},state:{subject:'forged'},action:{params:{values:{subject:'forged'}}}},authenticator:{name:'native-keycloak'}});
  await assert.rejects(()=>a.validate());await assert.rejects(()=>a.signUp());
});

test('backchannelLogout verifies logout_token, revokes user session timestamp, and revocation guard blocks pre-revocation tokens',async()=>{
  const items=new Map();
  const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
  const mappings=[{id:5,authenticator:'native-keycloak',uuid:'kc-sub-9',userId:42,meta:{issuer:'http://localhost:8081/realms/lattice'},createdAt:'2026-11-22T00:00:00Z'}];
  const app={
    db:{
      getRepository:name=>({
        findOne:async()=>name==='authenticators'?{name:'native-keycloak'}:{id:42,userId:42,organizationId:'org-a'},
        find:async()=>name==='usersAuthenticators'?mappings:[],
        destroy:async()=>1,
      }),
    },
    lockManager:{runExclusive:async(k,fn)=>fn()},
    authManager:{get:async()=>({signIn:async()=>({token:'t'})})},
  };
  let verifiedCalls=0;
  const {createActions}=load('routes.js',{
    './oidc':{
      createOidc:()=>({
        start:async()=>({url:'x',verifier:'v'}),
        finish:async()=>({sub:'kc-sub-9',iss:'http://localhost:8081/realms/lattice'}),
        verifyLogoutToken:async(tok)=>{
          verifiedCalls+=1;
          if(tok==='bad')throw Object.assign(new Error('invalid sig'),{status:400});
          return {sub:'kc-sub-9',sid:'sid-9',iss:'http://localhost:8081/realms/lattice',jti:'jti-9',iat:Math.floor(Date.now()/1000)};
        },
      }),
    },
  });
  const {createRevocationGuard}=require('../src/server/policy');
  const actions=createActions(app,cache,Symbol('v'));

  const badCtx={method:'POST',headers:{},request:{body:{logout_token:'bad'}},action:{params:{values:{}}},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await assert.rejects(()=>actions.backchannelLogout(badCtx),{status:400});

  const okCtx={method:'POST',headers:{},request:{body:{logout_token:'good-jwt'}},action:{params:{values:{}}},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await actions.backchannelLogout(okCtx);
  assert.equal(verifiedCalls,2);
  assert.equal(okCtx.body.revoked,true);
  assert.equal(okCtx.body.affectedUsers,1);
  const revokedAt=items.get('revoked:42');
  assert.ok(typeof revokedAt==='number'&&revokedAt>0);

  const guard=createRevocationGuard(cache);
  const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const staleJwt=`${b64({alg:'HS256'})}.${b64({userId:42,iat:Math.floor((revokedAt-5000)/1000)})}.sig`;
  const freshJwt=`${b64({alg:'HS256'})}.${b64({userId:42,iat:Math.floor((revokedAt+5000)/1000)})}.sig`;

  const staleReq={state:{currentUser:{id:42}},get:k=>k==='Authorization'?'Bearer '+staleJwt:undefined,throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await assert.rejects(()=>guard(staleReq,async()=>{}),{status:401});

  let passed=false;
  const freshReq={state:{currentUser:{id:42}},get:k=>k==='Authorization'?'Bearer '+freshJwt:undefined,throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await guard(freshReq,async()=>{passed=true;});
  assert.equal(passed,true);
});

test('listMappings and unlink enforce root access, return mapped identities, and revoke unlinked sessions',async()=>{
  const items=new Map();
  const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
  const mappings=[
    {id:1,authenticator:'native-keycloak',uuid:'kc-1',userId:12,meta:{issuer:'http://localhost:8081/realms/lattice'},createdAt:'2026-11-22T00:00:00Z'},
  ];
  let role='root';
  const app={
    db:{
      getRepository:name=>{
        if(name==='authenticators')return {find:async()=>[{name:'native-keycloak',title:'SSO'}],findOne:async()=>({name:'native-keycloak',authType:'lattice-keycloak',enabled:true})};
        if(name==='usersAuthenticators')return {
          find:async()=>mappings,
          findOne:async({filter})=>mappings.find(m=>m.authenticator===filter.authenticator&&m.uuid===filter.uuid&&String(m.userId)===String(filter.userId))||null,
          destroy:async({filter})=>{
            const idx=mappings.findIndex(m=>m.authenticator===filter.authenticator&&m.uuid===filter.uuid&&String(m.userId)===String(filter.userId));
            if(idx===-1)return 0;
            mappings.splice(idx,1);
            return 1;
          },
        };
        return {find:async()=>[],findOne:async()=>null};
      },
    },
    lockManager:{runExclusive:async(k,fn)=>fn()},
  };
  const {createActions}=load('routes.js',{'./oidc':{createOidc:()=>({})}});
  const actions=createActions(app,cache,Symbol('v'));

  role='ldx_employee';
  const deniedCtx={method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:2},currentRole:role},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await assert.rejects(()=>actions.listMappings(deniedCtx),{status:403});

  role='root';
  const listCtx={method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:role},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await actions.listMappings(listCtx);
  assert.equal(listCtx.body.items.length,1);
  assert.equal(listCtx.body.items[0].subject,'kc-1');

  const unlinkCtx={method:'POST',query:{},action:{params:{values:{authenticator:'native-keycloak',subject:'kc-1',userId:12}}},state:{currentUser:{id:1},currentRole:role},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await actions.unlink(unlinkCtx);
  assert.equal(unlinkCtx.body.unlinked,true);
  assert.equal(mappings.length,0);
  assert.ok(items.get('revoked:12')>0);

  await assert.rejects(()=>actions.unlink(unlinkCtx),{status:404});
});

test('callback synchronizes safe ldx_* roles from Keycloak groups claim when DX_NATIVE_AUTH_GROUP_ROLE_MAP is configured',async()=>{
  const prevMap=process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP;
  process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP=JSON.stringify({'/lattice-warehouse':'ldx_warehouse','/bad-root':'root'});
  try{
    const createdRoles=[];
    const items=new Map();
    const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
    const mappings=[{userId:12,meta:{issuer:'http://localhost:8081/realms/lattice'}}];
    const app={
      db:{
        getRepository:name=>{
          if(name==='authenticators')return {findOne:async()=>({name:'native-keycloak'})};
          if(name==='usersAuthenticators')return {find:async()=>mappings};
          if(name==='users')return {find:async()=>[{id:12}]};
          if(name==='latticeEmployees')return {find:async()=>[{id:8,userId:12,active:true,organizationId:'org-a'}]};
          if(name==='roles')return {find:async()=>[{name:'ldx_warehouse',allowConfigure:false,snippets:[]}]};
          if(name==='rolesUsers')return {find:async()=>[],create:async({values})=>{createdRoles.push(values);return values;}};
          return {find:async()=>[]};
        },
      },
      lockManager:{runExclusive:async(k,fn)=>fn()},
      authManager:{get:async()=>({signIn:async()=>({token:'t'})})},
    };
    const {createActions}=load('routes.js',{'./oidc':{createOidc:()=>({start:async(s)=>({url:'http://localhost:8081/auth?state='+s,verifier:'v'}),finish:async()=>({sub:'sub-1',iss:'http://localhost:8081/realms/lattice',groups:['/lattice-warehouse','/bad-root']})})}});
    const actions=createActions(app,cache,Symbol('v')),cookies=new Map();
    const ctx=()=>({method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:'root'},set:()=>{},get:()=>null,is:()=>true,cookies:{get:k=>cookies.get(k),set:(k,v)=>cookies.set(k,v)},redirect(v){this.location=v;},throw(s,m){throw Object.assign(Error(m),{status:s});}});
    const s=ctx();s.query={authenticator:'native-keycloak'};await actions.start(s);
    const state=new URL(s.location).searchParams.get('state');
    const cb=ctx();cb.query={state,code:'ok'};await actions.callback(cb);
    assert.match(cb.location,/\/enterprise-login\?ticket=/);
    assert.deepEqual(createdRoles,[{userId:12,roleName:'ldx_warehouse'}]);
  }finally{
    if(prevMap===undefined)delete process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP;
    else process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP=prevMap;
  }
});

test('start -> callback -> finish preserves /p/*, /mobile/*, and /v/mobile/* portal returnTo targets',async()=>{
  for(const target of ['/p/procurement?tab=orders','/mobile/inbox','/v/mobile/inbox']){
    const f=fixture(),start=f.ctx();start.query={authenticator:'native-keycloak',returnTo:target};
    await f.actions.start(start);
    const state=new URL(start.location).searchParams.get('state'),callback=f.ctx();callback.query={state,code:'code'};
    await f.actions.callback(callback);
    const ticket=new URL(callback.location).searchParams.get('ticket'),finish=f.ctx();finish.method='POST';finish.action.params.values={ticket};
    await f.actions.finish(finish);
    assert.equal(finish.body.returnTo,target);
  }
});

test('callback reconciles and removes managed ldx_* roles when Keycloak user has empty groups claim',async()=>{
  const prevMap=process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP;
  process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP=JSON.stringify({'/lattice-warehouse':'ldx_warehouse','/lattice-managers':'ldx_manager'});
  try{
    let roleRows=[
      {userId:12,roleName:'ldx_warehouse'},
      {userId:12,roleName:'ldx_manual_extra'},
      {userId:12,roleName:'root'},
    ];
    const destroyedFilters=[];
    const items=new Map();
    const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
    const mappings=[{userId:12,meta:{issuer:'http://localhost:8081/realms/lattice'}}];
    const app={
      db:{
        getRepository:name=>{
          if(name==='authenticators')return {findOne:async()=>({name:'native-keycloak'})};
          if(name==='usersAuthenticators')return {find:async()=>mappings};
          if(name==='users')return {find:async()=>[{id:12}]};
          if(name==='latticeEmployees')return {find:async()=>[{id:8,userId:12,active:true,organizationId:'org-a'}]};
          if(name==='roles')return {find:async()=>[]};
          if(name==='rolesUsers')return {
            find:async()=>roleRows,
            create:async({values})=>{roleRows.push(values);return values;},
            destroy:async({filter})=>{
              destroyedFilters.push(filter);
              const names=Array.isArray(filter.roleName?.$in)?filter.roleName.$in:[];
              roleRows=roleRows.filter(r=>!(r.userId===filter.userId&&names.includes(r.roleName)));
              return names.length;
            },
          };
          return {find:async()=>[]};
        },
      },
      lockManager:{runExclusive:async(k,fn)=>fn()},
      authManager:{get:async()=>({signIn:async()=>({token:'t'})})},
    };
    const {createActions}=load('routes.js',{'./oidc':{createOidc:()=>({start:async(s)=>({url:'http://localhost:8081/auth?state='+s,verifier:'v'}),finish:async()=>({sub:'sub-1',iss:'http://localhost:8081/realms/lattice',groups:[]})})}});
    const actions=createActions(app,cache,Symbol('v')),cookies=new Map();
    const ctx=()=>({method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:'root'},set:()=>{},get:()=>null,is:()=>true,cookies:{get:k=>cookies.get(k),set:(k,v)=>cookies.set(k,v)},redirect(v){this.location=v;},throw(s,m){throw Object.assign(Error(m),{status:s});}});
    const s=ctx();s.query={authenticator:'native-keycloak'};await actions.start(s);
    const state=new URL(s.location).searchParams.get('state');
    const cb=ctx();cb.query={state,code:'ok'};await actions.callback(cb);
    assert.match(cb.location,/\/enterprise-login\?ticket=/);
    assert.deepEqual(destroyedFilters,[{userId:12,roleName:{$in:['ldx_warehouse']}}]);
    assert.deepEqual(roleRows.map(r=>r.roleName),['ldx_manual_extra','root']);
  }finally{
    if(prevMap===undefined)delete process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP;
    else process.env.DX_NATIVE_AUTH_GROUP_ROLE_MAP=prevMap;
  }
});

test('configuration returns HTTP 200 configured:false warning on invalid/mismatched env, and link returns 400 instead of 500',async()=>{
  const prevInternal=process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER;
  process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER='http://keycloak:8080/other-realm';
  try{
    const f=fixture();
    const cfgCtx=f.ctx();
    await f.actions.configuration(cfgCtx);
    assert.equal(cfgCtx.body.configured,false);
    assert.equal(cfgCtx.body.issuer,'http://localhost:8081/realms/lattice');
    assert.equal(cfgCtx.body.clientId,'dx-native');
    assert.equal(cfgCtx.body.callback,'http://localhost:13000/api/enterpriseAuth:callback');
    assert.match(cfgCtx.body.warning,/Internal transport|keycloak/i);

    const linkCtx=f.ctx();
    linkCtx.method='POST';
    linkCtx.action.params.values={authenticator:'native-keycloak',subject:'kc-sub-99',userId:'12'};
    await assert.rejects(()=>f.actions.link(linkCtx),{status:400});
  }finally{
    if(prevInternal===undefined)delete process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER;
    else process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER=prevInternal;
  }
});

test('listLinkTargets enforces root and returns authenticators + users with employee/org info, and listMappings enriches rows',async()=>{
  const items=new Map();
  const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
  const mappings=[
    {id:1,authenticator:'native-keycloak',uuid:'kc-1',userId:12,meta:{issuer:'http://localhost:8081/realms/lattice'},createdAt:'2026-11-22T00:00:00Z'},
  ];
  let role='root';
  const app={
    db:{
      getRepository:name=>{
        if(name==='authenticators')return {find:async()=>[{name:'native-keycloak',title:'Keycloak SSO',enabled:true,authType:'lattice-keycloak'}]};
        if(name==='usersAuthenticators')return {find:async()=>mappings};
        if(name==='users')return {find:async()=>[{id:12,username:'driver.a',nickname:'Nguyễn Văn A',email:'driver.a@lattice.local'}]};
        if(name==='latticeEmployees')return {find:async()=>[{id:8,userId:12,code:'EMP-012',name:'Nguyễn Văn A',organizationId:'org-coldchain',active:true}]};
        return {find:async()=>[]};
      },
    },
    lockManager:{runExclusive:async(k,fn)=>fn()},
  };
  const {createActions}=load('routes.js',{'./oidc':{createOidc:()=>({})}});
  const actions=createActions(app,cache,Symbol('v'));

  role='ldx_employee';
  const deniedCtx={method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:2},currentRole:role},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await assert.rejects(()=>actions.listLinkTargets(deniedCtx),{status:403});

  role='root';
  const targetsCtx={method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:role},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await actions.listLinkTargets(targetsCtx);
  assert.equal(targetsCtx.body.authenticators.length,1);
  assert.equal(targetsCtx.body.authenticators[0].name,'native-keycloak');
  assert.equal(targetsCtx.body.users.length,1);
  assert.equal(targetsCtx.body.users[0].employeeCode,'EMP-012');
  assert.equal(targetsCtx.body.users[0].organizationId,'org-coldchain');

  const listCtx={method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:role},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};
  await actions.listMappings(listCtx);
  assert.equal(listCtx.body.items[0].username,'driver.a');
  assert.equal(listCtx.body.items[0].email,'driver.a@lattice.local');
  assert.equal(listCtx.body.items[0].employeeName,'Nguyễn Văn A');
  assert.equal(listCtx.body.items[0].organizationId,'org-coldchain');
});

test('server plugin getPublicOptions reflects DX_NATIVE_AUTH_AUTO_REDIRECT and allows public enterpriseAuth:logout ACL',async()=>{
  const prevAuto=process.env.DX_NATIVE_AUTH_AUTO_REDIRECT;
  try{
    const registered={};
    const aclCalls=[];
    const PluginMod=load('index.js',{
      '@nocobase/server':{Plugin:class{}},
      './auth':{EnterpriseAuth:class{},verifiedIdentity:Symbol('v')},
      './routes':{createActions:()=>({start(){},callback(){},finish(){},logout(){},backchannelLogout(){}}),TYPE:'lattice-keycloak'},
      './policy':{resolveCacheOptions:()=>({store:'memory'}),createRevocationGuard:()=>async(_c,next)=>next()},
    });
    const plugin=new PluginMod();
    plugin.app={
      cacheManager:{createCache:async()=>({})},
      authManager:{registerTypes:(type,cfg)=>{registered[type]=cfg;}},
      resourceManager:{define:()=>{}},
      use:()=>{},
      acl:{allow:(res,actions,role)=>{aclCalls.push({res,actions,role});}},
    };
    await plugin.load();
    const cfg=registered['lattice-keycloak'];
    assert.ok(cfg&&typeof cfg.getPublicOptions==='function');

    delete process.env.DX_NATIVE_AUTH_AUTO_REDIRECT;
    assert.deepEqual({...cfg.getPublicOptions()},{autoRedirect:false});

    process.env.DX_NATIVE_AUTH_AUTO_REDIRECT='false';
    assert.deepEqual({...cfg.getPublicOptions()},{autoRedirect:false});

    process.env.DX_NATIVE_AUTH_AUTO_REDIRECT='true';
    assert.deepEqual({...cfg.getPublicOptions()},{autoRedirect:true});

    const publicAcl=aclCalls.find(c=>c.res==='enterpriseAuth'&&c.role==='public');
    assert.ok(publicAcl&&publicAcl.actions.includes('logout'),'enterpriseAuth:logout must be allowed on public ACL');
  }finally{
    if(prevAuto===undefined)delete process.env.DX_NATIVE_AUTH_AUTO_REDIRECT;
    else process.env.DX_NATIVE_AUTH_AUTO_REDIRECT=prevAuto;
  }
});

test('enterpriseAuth:finish caches idToken and sets HttpOnly ldx_enterprise_logout cookie without leaking secrets in JSON body',async()=>{
  const items=new Map();
  const cache={get:async k=>items.get(k),set:async(k,v,ttl)=>items.set(k,{v,ttl}),del:async k=>items.delete(k)};
  const cookieSets=[];
  const cookies=new Map();
  const app={
    db:{getRepository:name=>({findOne:async()=>name==='authenticators'?{name:'native-keycloak'}:{id:12,userId:12,organizationId:'org-a'},find:async()=>name==='usersAuthenticators'?[{userId:12,meta:{issuer:'http://localhost:8081/realms/lattice'}}]:name==='users'?[{id:12}]:[{id:1,organizationId:'org-a'}]})},
    lockManager:{runExclusive:async(k,fn)=>fn()},
    authManager:{get:async()=>({signIn:async()=>({token:'host-native-token'})})},
  };
  const {createActions}=load('routes.js',{
    './oidc':{
      createOidc:()=>({
        start:async(s)=>({url:'http://localhost:8081/auth?state='+s,verifier:'v'}),
        finish:async()=>({claims:{sub:'subject',iss:'http://localhost:8081/realms/lattice'},idToken:'raw-oidc-id-token-jwt'}),
      }),
    },
  });
  const actions=createActions(app,{
    get:async k=>items.get(k)?.v,
    set:async(k,v,ttl)=>items.set(k,{v,ttl}),
    del:async k=>items.delete(k),
  },Symbol('v'));
  const makeCtx=()=>({
    method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:'root'},
    set:()=>{},get:k=>k==='Origin'?'http://localhost:13000':null,is:()=>true,
    cookies:{get:k=>cookies.get(k),set:(k,v,opts)=>{cookies.set(k,v);cookieSets.push({name:k,value:v,opts});}},
    redirect(v){this.location=v;},
    throw(s,m){throw Object.assign(new Error(m),{status:s});},
  });

  const s=makeCtx();s.query={authenticator:'native-keycloak',returnTo:'/admin/page'};
  await actions.start(s);
  const state=new URL(s.location).searchParams.get('state');

  const cb=makeCtx();cb.query={state,code:'code'};
  await actions.callback(cb);
  assert.ok(!cb.location.includes('raw-oidc-id-token-jwt'),'callback redirect must never expose idToken');
  const ticket=new URL(cb.location).searchParams.get('ticket');

  const fin=makeCtx();fin.method='POST';fin.action.params.values={ticket};
  await actions.finish(fin);

  assert.deepEqual({...fin.body},{token:'host-native-token',authenticator:'native-keycloak',returnTo:'/admin/page'});
  assert.equal('idToken' in fin.body,false);
  assert.equal('logoutKey' in fin.body,false);
  assert.ok(!JSON.stringify(fin.body).includes('raw-oidc-id-token-jwt'));

  const logoutCookie=cookieSets.find(c=>c.name==='ldx_enterprise_logout'&&c.value);
  assert.ok(logoutCookie,'finish must set ldx_enterprise_logout cookie');
  assert.equal(logoutCookie.opts.httpOnly,true);
  assert.equal(logoutCookie.opts.sameSite,'lax');
  assert.equal(logoutCookie.opts.path,'/api');
  assert.equal(logoutCookie.opts.maxAge,86400000);

  const cachedEntry=items.get('id_token:'+logoutCookie.value);
  assert.ok(cachedEntry,'idToken must be cached under id_token:<logoutKey>');
  assert.equal(cachedEntry.v.idToken,'raw-oidc-id-token-jwt');
  assert.equal(cachedEntry.v.authenticator,'native-keycloak');
});

test('enterpriseAuth:start and enterpriseAuth:logout handle real oidc discovery, internal->public rewrite, post-discovery Keycloak outage, and missing end_session_endpoint',async()=>{
  const prevFetch=globalThis.fetch;
  const prevInternal=process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER;
  const prevIssuer=process.env.DX_NATIVE_AUTH_ISSUER;
  const prevOrigin=process.env.DX_NATIVE_AUTH_ORIGIN;
  const prevClientId=process.env.DX_NATIVE_AUTH_CLIENT_ID;

  process.env.DX_NATIVE_AUTH_ISSUER='http://localhost:8081/realms/lattice';
  process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER='http://keycloak:8080/realms/lattice';
  process.env.DX_NATIVE_AUTH_ORIGIN='http://localhost:13000';
  process.env.DX_NATIVE_AUTH_CLIENT_ID='dx-native';

  const realOidc=require('../src/server/oidc');

  let idpMode='up';
  let includeEndSession=true;
  const fetchedUrls=[];
  globalThis.fetch=async(input)=>{
    const url=String(input);
    fetchedUrls.push(url);
    if(idpMode==='down')throw new TypeError('connect ECONNREFUSED 127.0.0.1:8080');
    if(idpMode==='503')return new Response('Service Unavailable',{status:503});
    if(url.includes('/.well-known/openid-configuration')){
      const doc={
        issuer:'http://localhost:8081/realms/lattice',
        authorization_endpoint:'http://localhost:8081/realms/lattice/protocol/openid-connect/auth',
        token_endpoint:'http://localhost:8081/realms/lattice/protocol/openid-connect/token',
        jwks_uri:'http://localhost:8081/realms/lattice/protocol/openid-connect/certs',
        response_types_supported:['code'],
        subject_types_supported:['public'],
        id_token_signing_alg_values_supported:['RS256'],
      };
      if(includeEndSession){
        doc.end_session_endpoint='http://keycloak:8080/realms/lattice/protocol/openid-connect/logout';
      }
      return new Response(JSON.stringify(doc),{status:200,headers:{'content-type':'application/json'}});
    }
    if(url.includes('/protocol/openid-connect/certs')){
      return new Response(JSON.stringify({keys:[]}),{status:200,headers:{'content-type':'application/json'}});
    }
    return new Response('Not Found',{status:404});
  };

  try{
    const items=new Map();
    const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
    const app={
      db:{getRepository:()=>({findOne:async()=>({name:'native-keycloak',authType:'lattice-keycloak',enabled:true})})},
      lockManager:{runExclusive:async(k,fn)=>fn()},
    };

    const makeCtx=(cookies=new Map(),cookieSets=[])=>({
      method:'GET',query:{},action:{params:{values:{}}},state:{},
      set:()=>{},get:()=>null,is:()=>true,
      cookies:{get:k=>cookies.get(k),set:(k,v,opts)=>{cookies.set(k,v);cookieSets.push({name:k,value:v,opts});}},
      redirect(v){this.location=v;},
      throw(s,m){throw Object.assign(new Error(m),{status:s});},
    });

    // 1. Initial discovery failure in start -> redirects to idp_unavailable without 500 or caching state
    {
      idpMode='down';
      const {createActions}=load('routes.js',{'./oidc':realOidc});
      const actions=createActions(app,cache,Symbol('v'));
      const cookies=new Map();
      const s=makeCtx(cookies);s.query={authenticator:'native-keycloak'};
      await actions.start(s);
      assert.equal(s.location,'http://localhost:13000/signin?local=1&enterpriseError=idp_unavailable');
      assert.equal(items.size,0);
      assert.equal(cookies.size,0);
    }

    // 2. Successful start caches discovery, then post-discovery outage triggers idp_unavailable fallback, then recovery works
    {
      idpMode='up';
      fetchedUrls.length=0;
      const {createActions}=load('routes.js',{'./oidc':realOidc});
      const actions=createActions(app,cache,Symbol('v'));

      const s1=makeCtx();s1.query={authenticator:'native-keycloak'};
      await actions.start(s1);
      assert.ok(s1.location.startsWith('http://localhost:8081/realms/lattice/protocol/openid-connect/auth?'));
      assert.ok(fetchedUrls.some(u=>u.startsWith('http://keycloak:8080/')),'backend transport should use internal keycloak:8080');
      const countAfterFirst=items.size;
      assert.equal(countAfterFirst,1);

      // Simulate Keycloak stopping after discovery was cached
      idpMode='down';
      const cookies2=new Map();
      const s2=makeCtx(cookies2);s2.query={authenticator:'native-keycloak'};
      await actions.start(s2);
      assert.equal(s2.location,'http://localhost:13000/signin?local=1&enterpriseError=idp_unavailable');
      assert.equal(items.size,countAfterFirst,'failed start must not write state cache');
      assert.equal(cookies2.size,0);

      // Recover Keycloak -> start succeeds again
      idpMode='up';
      const s3=makeCtx();s3.query={authenticator:'native-keycloak'};
      await actions.start(s3);
      assert.ok(s3.location.startsWith('http://localhost:8081/realms/lattice/protocol/openid-connect/auth?'));
    }

    // 3. enterpriseAuth:logout requires GET (405 on POST), consumes id_token cache, clears cookie, and rewrites internal->public end_session_endpoint
    {
      idpMode='up';
      includeEndSession=true;
      const {createActions}=load('routes.js',{'./oidc':realOidc});
      const actions=createActions(app,cache,Symbol('v'));

      const postCtx=makeCtx();postCtx.method='POST';
      await assert.rejects(()=>actions.logout(postCtx),{status:405});

      items.set('id_token:lk-1',{idToken:'id-tok-123',authenticator:'native-keycloak'});
      const cookies=new Map([['ldx_enterprise_logout','lk-1']]);
      const cookieSets=[];
      const lCtx=makeCtx(cookies,cookieSets);
      await actions.logout(lCtx);

      assert.equal(items.has('id_token:lk-1'),false,'logout must delete cached id_token entry');
      const cleared=cookieSets.find(c=>c.name==='ldx_enterprise_logout');
      assert.ok(cleared);
      assert.equal(cleared.opts.maxAge,0);
      assert.equal(cleared.opts.httpOnly,true);
      assert.equal(cleared.opts.path,'/api');

      const outUrl=new URL(lCtx.location);
      assert.equal(outUrl.origin,'http://localhost:8081','logout must rewrite internal keycloak:8080 origin to public issuer');
      assert.equal(outUrl.pathname,'/realms/lattice/protocol/openid-connect/logout');
      assert.equal(outUrl.searchParams.get('id_token_hint'),'id-tok-123');
      assert.equal(outUrl.searchParams.get('post_logout_redirect_uri'),'http://localhost:13000/signin');

      // Post-discovery outage on logout -> clears cookie & falls back to /signin?local=1
      idpMode='503';
      items.set('id_token:lk-2',{idToken:'id-tok-456',authenticator:'native-keycloak'});
      const cookiesDown=new Map([['ldx_enterprise_logout','lk-2']]);
      const cookieSetsDown=[];
      const downCtx=makeCtx(cookiesDown,cookieSetsDown);
      await actions.logout(downCtx);
      assert.equal(items.has('id_token:lk-2'),false);
      assert.equal(cookieSetsDown.find(c=>c.name==='ldx_enterprise_logout')?.opts?.maxAge,0);
      assert.equal(downCtx.location,'http://localhost:13000/signin?local=1');
    }

    // 4. Missing end_session_endpoint falls back cleanly to /signin?local=1
    {
      idpMode='up';
      includeEndSession=false;
      const {createActions}=load('routes.js',{'./oidc':realOidc});
      const actions=createActions(app,cache,Symbol('v'));
      const cookies=new Map([['ldx_enterprise_logout','lk-3']]);
      const cookieSets=[];
      const ctxNoEndSession=makeCtx(cookies,cookieSets);
      await actions.logout(ctxNoEndSession);
      assert.equal(cookieSets.find(c=>c.name==='ldx_enterprise_logout')?.opts?.maxAge,0);
      assert.equal(ctxNoEndSession.location,'http://localhost:13000/signin?local=1');
    }

    // 5. Invalid deployment config during logout still clears cookie safely and falls back to /signin?local=1
    {
      process.env.DX_NATIVE_AUTH_ISSUER='http://example.com/bad';
      const {createActions}=load('routes.js',{'./oidc':realOidc});
      const actions=createActions(app,cache,Symbol('v'));
      const cookies=new Map([['ldx_enterprise_logout','lk-4']]);
      const cookieSets=[];
      const badCfgCtx=makeCtx(cookies,cookieSets);
      await actions.logout(badCfgCtx);
      assert.equal(cookieSets.find(c=>c.name==='ldx_enterprise_logout')?.opts?.maxAge,0);
      assert.equal(badCfgCtx.location,'/signin?local=1');
    }
  }finally{
    globalThis.fetch=prevFetch;
    if(prevInternal===undefined)delete process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER;else process.env.DX_NATIVE_AUTH_INTERNAL_ISSUER=prevInternal;
    if(prevIssuer===undefined)delete process.env.DX_NATIVE_AUTH_ISSUER;else process.env.DX_NATIVE_AUTH_ISSUER=prevIssuer;
    if(prevOrigin===undefined)delete process.env.DX_NATIVE_AUTH_ORIGIN;else process.env.DX_NATIVE_AUTH_ORIGIN=prevOrigin;
    if(prevClientId===undefined)delete process.env.DX_NATIVE_AUTH_CLIENT_ID;else process.env.DX_NATIVE_AUTH_CLIENT_ID=prevClientId;
  }
});

test('listMappings queries usersAuthenticators with sort:[-createdAt] and falls back to authenticator:subject id when rows lack id',async()=>{
  const items=new Map();
  const cache={get:async k=>items.get(k),set:async(k,v)=>items.set(k,v),del:async k=>items.delete(k)};
  const queries=[];
  const modelRow={
    get:(k)=>({authenticator:'native-keycloak',uuid:'kc-sub-model',userId:15,meta:{issuer:'http://localhost:8081/realms/lattice'},createdAt:'2026-12-06T03:05:00Z'})[k],
  };
  const plainRow={
    authenticator:'native-keycloak',
    uuid:'kc-sub-noid',
    userId:12,
    meta:{issuer:'http://localhost:8081/realms/lattice'},
    createdAt:'2026-12-06T03:00:00Z',
  };
  const app={
    db:{
      getRepository:name=>{
        if(name==='authenticators')return {find:async()=>[{name:'native-keycloak',title:'Keycloak SSO',enabled:true,authType:'lattice-keycloak'}]};
        if(name==='usersAuthenticators')return {
          find:async(q)=>{
            queries.push(q);
            return [modelRow,plainRow];
          },
        };
        if(name==='users')return {find:async()=>[{id:12,username:'driver.a',email:'driver.a@lattice.local'},{id:15,username:'director.a',email:'director.a@lattice.local'}]};
        if(name==='latticeEmployees')return {find:async()=>[{id:8,userId:12,name:'Driver A',organizationId:'org-a',active:true}]};
        return {find:async()=>[]};
      },
    },
    lockManager:{runExclusive:async(k,fn)=>fn()},
  };
  const {createActions}=load('routes.js',{'./oidc':{createOidc:()=>({})}});
  const actions=createActions(app,cache,Symbol('v'));
  const ctx={method:'GET',query:{},action:{params:{values:{}}},state:{currentUser:{id:1},currentRole:'root'},set:()=>{},throw(s,m){throw Object.assign(Error(m),{status:s});}};

  await actions.listMappings(ctx);

  assert.equal(queries.length,1);
  assert.deepEqual([...queries[0].sort],['-createdAt']);
  assert.equal(queries[0].sort.includes('-id'),false);
  assert.equal(ctx.body.items.length,2);
  assert.equal(ctx.body.items[0].id,'native-keycloak:kc-sub-model');
  assert.equal(ctx.body.items[0].subject,'kc-sub-model');
  assert.equal(ctx.body.items[1].id,'native-keycloak:kc-sub-noid');
  assert.equal(ctx.body.items[1].subject,'kc-sub-noid');
  assert.equal(ctx.body.items[1].employeeName,'Driver A');
});
