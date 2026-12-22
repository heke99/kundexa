const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
const ID='a0000000-0000-4000-8000-000000000001',TENANT='tenant-a';
const load=(file,modules)=>{const exp={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exp,console:{warn(){},error(){}},URL,require:name=>{
 if(name==='zod'||name==='node:crypto')return require(name);if(name in modules)return modules[name];throw Error(name);}});return exp;};

async function run({role='owner',id=ID,rpcError=null,user={},state={must_change_password:true},limited=false,mailError=null,foreign=false}={}){
 const calls=[],mails=[],audits=[],filters=[],revalidated=[];let location;
 const admin={
  from:table=>{if(table==='audit_logs')return {insert:async row=>{audits.push(row);return {error:null};}};
   assert.equal(table,'tenant_invitations');const q={select:()=>q,eq:(column,value)=>{filters.push([column,value]);return q;},single:async()=>foreign?{data:null,error:{message:'none'}}:{data:{email:'person@example.test',invited_user_id:'person'},error:null}};return q;},
  rpc:(name)=>{if(name==='consume_rate_limit')return Promise.resolve({data:!limited,error:null});assert.equal(name,'get_user_security_state_for_provisioning');return {maybeSingle:async()=>({data:state,error:null})};},
  auth:{admin:{getUserById:async()=>({data:{user:{id:'person',email:'person@example.test',email_confirmed_at:null,user_metadata:{full_name:'Bo Test'},...user}},error:null}),
    inviteUserByEmail:async(email,options)=>{mails.push({kind:'invite',email,options});return {data:{user:{id:'person'}},error:mailError};}},
   resetPasswordForEmail:async email=>{mails.push({kind:'password',email});return {error:mailError};}},
 };
 const adminModule={createAdminClient:()=>admin};
 const invite=load('src/lib/users/supabase-auth-invite.ts',{'@/lib/env':{serverEnv:()=>({NEXT_PUBLIC_APP_URL:'https://fixture.example.test'})},'@/lib/supabase/admin':adminModule});
 const actions=load('src/app/actions/organization.ts',{
  'next/navigation':{redirect:url=>{location=url;throw Error('REDIRECT');}},'next/cache':{revalidatePath:path=>revalidated.push(path)},
  '@/lib/auth':{getAppContext:async()=>({role,tenantId:TENANT,userId:'actor'})},
  '@/lib/supabase/server':{createClient:async()=>({rpc:async(name,args)=>{calls.push({name,args});return {data:'2026-11-24',error:rpcError};}})},
  '@/lib/supabase/admin':adminModule,'@/lib/users/provision-user':{provisionUser:()=>{throw Error('Resending must not provision');}},'@/lib/users/supabase-auth-invite':invite});
 const form=new FormData();form.set('invitation_id',id);
 try{await actions.resendTenantInvitation(form);}catch(e){if(e.message!=='REDIRECT')throw e;}
 return {calls,mails,audits,filters,revalidated,location:decodeURIComponent(location)};
}
(async()=>{
 for(const role of ['sales','team_lead','viewer']){const r=await run({role});assert.equal(r.calls.length,0);assert.equal(r.mails.length,0);assert(r.location.includes('Tenantadmin'));}
 let r=await run({id:'bad-id'});assert.equal(r.calls.length,0);assert(r.location.includes('Ogiltig'));
 // The database decides who may renew what; a refusal sends nothing.
 r=await run({role:'admin',rpcError:{message:'owner_required'}});assert(r.location.startsWith('/app/users?error='));assert.equal(r.mails.length,0);
 // Never opened the link: a new one. The address comes from the own tenant's row.
 r=await run();assert.equal(r.calls[0].name,'renew_tenant_invitation');assert.equal(r.calls[0].args.p_invitation_id,ID);
 assert.deepEqual(r.mails.map(m=>[m.kind,m.email]),[['invite','person@example.test']]);assert.deepEqual(r.filters,[['tenant_id',TENANT],['id',ID]]);
 assert.equal(r.audits[0].action,'tenant.invitation_resent');assert.equal(r.audits[0].tenant_id,TENANT);assert(r.location.includes('ny inbjudan har skickats'));assert(r.revalidated.includes('/app/users'));
 // Opened the link but never chose a password.
 r=await run({user:{email_confirmed_at:'2026-01-01'}});assert.deepEqual(r.mails.map(m=>m.kind),['password']);assert(r.location.includes('kod för att välja lösenord'));
 // An account in use gets no mail, and the administrator is told so.
 r=await run({user:{email_confirmed_at:'2026-01-01'},state:{must_change_password:false}});assert.equal(r.mails.length,0);assert.equal(r.audits.length,0);assert(r.location.includes('inget mejl skickades'));
 for(const failure of [{limited:true},{foreign:true}]){r=await run(failure);assert.equal(r.mails.length,0);assert(r.location.includes('error=Mejlet kunde inte skickas'));}
 r=await run({mailError:{message:'smtp'}});assert.equal(r.audits.length,0);assert(r.location.includes('error=Mejlet kunde inte skickas'));
 console.log('PASS: a lost invitation is sent again within the own tenant only; opened, used, limited and failed cases say what happened.');
})().catch(e=>{console.error(e);process.exitCode=1;});
