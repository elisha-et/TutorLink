const {PGlite}=require('@electric-sql/pglite')
const assert=require('node:assert/strict')
const read=path=>require('node:fs').readFileSync(path,'utf8')
async function test(){
 const db=new PGlite()
 const owner='00000000-0000-4000-8000-000000000001'
 const other='00000000-0000-4000-8000-000000000002'
 await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create schema storage; create table storage.objects(id int);
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
 create function auth.role() returns text language sql as $$select current_user::text$$;
 grant usage on schema auth to authenticated;
 ${read('supabase-schema.sql')}
 grant all on all tables in schema public to authenticated,anon;
 ${read('supabase/migrations/202609130001_phase0.sql')}
 insert into auth.users values ('${owner}','test@bison.howard.edu',now()),('${other}','two@bison.howard.edu',now());
 insert into profiles(id,name,role) values ('${owner}','One','tutor'),('${other}','Two','tutor');
 insert into tutor_profiles(id,transcript_verification_status) values ('${owner}','verified'),('${other}',null);
 set role authenticated;
 insert into tutor_profiles(id,bio,subjects,availability,scheduling_link)
 values ('${owner}','bio','{Test}','{}',null) on conflict(id) do update set id=excluded.id,bio=excluded.bio,subjects=excluded.subjects;
 `)
 assert.deepEqual((await db.query('select bio from tutor_profiles')).rows,[{bio:'bio'}])
 for(const sql of ['select transcript_file_url from tutor_profiles','select transcript_verification_data from tutor_profiles',
 "update tutor_profiles set transcript_verification_status='verified'","update help_requests set status='accepted'",'insert into help_requests default values']){
   await assert.rejects(db.exec(sql),/permission denied/)
 }
 await db.exec('reset role')
 await assert.rejects(db.exec("insert into auth.users(email) values ('a@example.org')"),/Campus email/)
 assert.equal((await db.query("select id from tutor_profiles where transcript_verification_status='verified'")).rows.length,0)
 await db.close()
 console.log('Synthetic database checks passed')
}
test().catch(e=>{console.error(e.message);process.exitCode=1})
