const {PGlite}=require("@electric-sql/pglite");
const assert=require("node:assert/strict");
const fs=require("node:fs");

async function test(){
  const db=new PGlite();
  const uid="11111111-1111-4111-8111-111111111111", other="22222222-2222-4222-8222-222222222222";
  const email="pilot@bison.howard.edu",tid="02ac0c07-b75f-46bf-9b13-3630ba94bb69";
  const oid="33333333-3333-4333-8333-333333333333";
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table public.profiles(id uuid primary key,name text,roles text[]);
    create table auth.identities(user_id uuid,provider text,provider_id text,identity_data jsonb);
    insert into auth.users values ('${uid}','${email}',now()), ('${other}','two@bison.howard.edu',now());
    insert into public.profiles values ('${uid}','Synthetic','{tutor,student}'), ('${other}','Two','{student}');
  `);
  await db.exec(fs.readFileSync("supabase/pilot_microsoft.sql","utf8"));
  const ready=async id=>(await db.query("select public.microsoft_pilot_ready($1) ok",[id])).rows[0].ok;
  assert.equal(await ready(null),false);
  for(const role of ["authenticated","anon"]){
    await db.exec("set role "+role);
    await assert.rejects(ready(null),/permission denied/);
    await assert.rejects(db.query("select * from tutorlink_pilot.members"),/permission denied/);
    await db.exec("reset role");
  }
  const bind=account=>db.query("insert into tutorlink_pilot.members values ($1,$2,$3)",[account,oid,email]);
  const claims={tid,oid,email,acct:0,xms_edov:true};
  const data={iss:"https://login.microsoftonline.com/"+tid+"/v2.0",sub:"azure-sub",email,email_verified:true,custom_claims:claims};
  const link=(d,owner=uid)=>db.query("insert into auth.identities values ($1,'azure',$2,$3)",[owner,d.sub,JSON.stringify(d)]);
  await assert.rejects(link(data),/unavailable/);
  await bind(uid);
  await assert.rejects(bind(other),/unique/);
  await assert.rejects(link(data,other),/unavailable/);
  for(const delta of [{oid:uid},{tid:uid},{acct:1},{acct:null},{email:"other@bison.howard.edu"},
    {xms_edov:false},{xms_edov:undefined},{xms_edov:"0"},{oid:undefined}]){
    await assert.rejects(link({...data,custom_claims:{...claims,...delta}}),/unavailable/);
  }
  for(const delta of [{email_verified:false},{iss:"common"},{email:"other@bison.howard.edu"},{custom_claims:null}]){
    await assert.rejects(link({...data,...delta}),/unavailable/);
  }
  await db.exec("update auth.users set email_confirmed_at=null");
  await assert.rejects(link(data),/unavailable/);
  await db.exec("update auth.users set email_confirmed_at=now()");
  await db.exec(`insert into auth.identities values ('${uid}','email','password','{}')`);
  await link(data);
  await assert.rejects(link({...data,sub:"different"}),/unique/);
  await assert.rejects(db.query("update auth.identities set provider_id='other' where provider='azure'"),/unavailable/);
  await assert.rejects(db.query("update auth.identities set identity_data='{}' where provider='azure'"),/unavailable/);
  await db.exec("set role service_role");
  assert.equal(await ready(uid),true);
  assert.equal(await ready(other),false);
  await db.exec("reset role; alter table auth.identities disable trigger tutorlink_azure");
  assert.equal(await ready(null),false);
  assert.deepEqual((await db.query("select name, roles from profiles where id=$1",[uid])).rows,[{name:"Synthetic",roles:["tutor","student"]}]);
  await db.close();
  console.log("Isolated identity guard, role restrictions, approved and rejected links passed");
}
test().catch(error=>{console.error(error.message);process.exitCode=1});
