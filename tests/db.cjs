const { PGlite } = require('@electric-sql/pglite')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = path => fs.readFileSync(path, 'utf8')
const owner = '00000000-0000-4000-8000-000000000001'
const student = '00000000-0000-4000-8000-000000000002'
const pending = '00000000-0000-4000-8000-000000000003'
const external = '00000000-0000-4000-8000-000000000004'

async function test() {
  const db = new PGlite()
  const rows = async sql => (await db.query(sql)).rows
  const deny = sql => assert.rejects(db.exec(sql), /permission denied|row-level security/)
  const snapshot = () => rows(`select (select jsonb_agg(p order by id) from profiles p) profiles,
    (select jsonb_agg(to_jsonb(t)-'transcript_review_version'-'course_codes' order by id) from tutor_profiles t) tutors,
    (select jsonb_agg(to_jsonb(h)-'course_code'-'booking' order by id) from help_requests h) requests,
    (select jsonb_agg(o order by name) from storage.objects o) files`)
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create function auth.role() returns text language sql as $$select current_user::text$$;
    grant usage on schema auth,storage to authenticated;
    create table storage.objects(bucket_id text,name text);
    create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated;
    create policy "Users can view own transcripts" on storage.objects for select to authenticated
      using(bucket_id='transcripts' and (storage.foldername(name))[1]=auth.uid()::text);
    create policy "Tutors can upload own transcripts" on storage.objects for insert to authenticated with check(true);
    create policy "Users can update own transcripts" on storage.objects for update to authenticated using(true);
    ${read('supabase-schema.sql')}
    grant all on all tables in schema public to authenticated,anon,service_role;
    insert into auth.users values ('${owner}','test@BISON.HOWARD.EDU',now()),
      ('${student}','two@bison.howard.edu',now()),('${pending}','new@bison.howard.edu',null),
      ('${external}','old@example.org',now());
    insert into profiles(id,name,role) values ('${owner}','One','tutor'),('${student}','Two','student'),
      ('${pending}','Pending','tutor'),('${external}','Legacy','tutor');
    insert into tutor_profiles(id,subjects,transcript_verification_status,transcript_verification_data,
        transcript_file_url,transcript_verified_at,scheduling_link)
      values ('${owner}','{Test}','verified','{"fixture":true}','${owner}/test.pdf',now(),'https://example.invalid');
    insert into tutor_profiles(id) values ('${pending}'),('${external}'),('${student}');
    insert into storage.objects values ('transcripts','${owner}/test.pdf'),('transcripts','${external}/other.pdf');
    insert into help_requests(student_id,tutor_id,subject,status)
      select '${student}','${owner}','Test',unnest(array['pending','accepted','declined','closed']);
    set test.uid='${owner}';
    set role authenticated;
    select id,bio,subjects,availability,scheduling_link from tutor_profiles;
    reset role;
  `)
  const before = await snapshot()
  const migrations = fs.readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort()
  for (const name of migrations) {
    await db.exec(read('supabase/migrations/'+name))
    assert.deepEqual(await snapshot(), before, 'existing records changed during '+name)
  }

  await db.exec('set role anon')
  await deny('select * from course_reviews')
  await deny('select * from course_tutors')
  for (const table of ['profiles','tutor_profiles','help_requests','tutor_catalog']) {
    await deny('select * from '+table)
    if (table !== 'tutor_catalog') await deny('truncate '+table)
  }
  await db.exec('set role authenticated')
  assert.deepEqual(await rows("select id from tutor_profiles"),[{id:owner}])
  assert.deepEqual(await rows("select name from storage.objects"),[{name:owner+'/test.pdf'}])
  for (const sql of [
    "select * from tutor_profiles", "select * from tutor_catalog", "select * from help_requests",
    "update tutor_profiles set transcript_review_version=1",
    "update tutor_profiles set transcript_verification_status='verified'",
    "select transcript_file_url from tutor_profiles","select transcript_verification_data from tutor_profiles",
    "update help_requests set status='accepted'","insert into help_requests default values",
    "insert into storage.objects values ('transcripts','test.pdf')",
  ]) await deny(sql)
  const save = `insert into tutor_profiles(id,bio,subjects,availability,scheduling_link)
    values ('${owner}','bio','{Test}','{}',null) on conflict(id)
    do update set id=excluded.id,bio=excluded.bio,subjects=excluded.subjects`
  await deny(save)
  await db.exec(`set request.headers='{"x-client-info":"tutorlink-web/2"}'; ${save};`)
  assert.deepEqual(await rows('select bio from tutor_profiles'),[{bio:'bio'}])
  for (const uid of [pending, external]) {
    await db.exec("set test.uid='"+uid+"'")
    for(const table of ['profiles','tutor_profiles','storage.objects'])
      assert.deepEqual(await rows('select 1 from '+table),[])
  }
  await db.exec(`set test.uid='${owner}'; set role service_role`)
  assert.deepEqual(await rows("select id,is_verified from tutor_catalog"),[{id:owner,is_verified:false}])
  await db.exec(`update tutor_profiles set transcript_review_version=1 where id='${owner}'`)
  assert.deepEqual(await rows("select is_verified from tutor_catalog"),[{is_verified:true}])
  await db.exec("set role authenticated; update tutor_profiles set subjects='{Other}'; reset role")
  assert.deepEqual(await rows("select is_verified from tutor_catalog"),[{is_verified:false}])
  assert.deepEqual(await rows("select transcript_verification_data from tutor_profiles where id='"+owner+"'"),
                   [{transcript_verification_data:{fixture:true}}])
  await assert.rejects(db.exec("insert into auth.users values (gen_random_uuid(),'a@example.org',null)"),/Campus email/)
  await db.exec("insert into auth.users values (gen_random_uuid(),'a@bison.howard.edu',null)")
  assert.deepEqual((await snapshot())[0].requests,before[0].requests)
  await db.exec("set role authenticated")
  await deny("select * from course_reviews")
  await deny("select * from course_tutors")
  await deny("insert into course_reviews default values")
  await deny("update course_reviews set status='verified'")
  await db.exec("update tutor_profiles set course_codes='{MATH 156,MATH 157}'")
  await db.exec("set role service_role")
  const badges = () => rows("select verified_codes from course_tutors")
  assert.deepEqual(await badges(),[{verified_codes:[]}])
  await db.exec(`insert into course_reviews values
    ('${owner}','MATH 156','verified',now()), ('${owner}','MATH 157','pending',null),
    ('${owner}','CHEM 003','verified',now())`)
  // Legacy badges cannot grant new evidence.
  assert.deepEqual(await badges(),[{verified_codes:[]}])
  const decision = async args => (await rows(`select evidence_action('${owner}',${args}) result`))[0].result
  const reserve = await decision("'reserve'")
  assert.equal(reserve.revision,0)
  assert.equal(await decision("'apply',0,'wrong','{MATH 156}'"),"invalid")
  const checked = await decision(`'apply',0,'${reserve.binding}','{MATH 156,CHEM 003}'`)
  assert.deepEqual(checked.eligible,['CHEM 003','MATH 156'])
  assert.deepEqual(await badges(),[{verified_codes:[]}])
  assert.equal(await decision("'publish',1,null,'{MATH 157}'"),"invalid")
  assert.equal(await decision("'publish',1,null,'{CHEM 003}'"),"invalid")
  assert.equal((await decision("'publish',1,null,'{MATH 156}'")).revision,2)
  assert.equal(await decision("'publish',1,null,'{}'"),"stale")
  assert.deepEqual(await badges(),[{verified_codes:['MATH 156']}])
  await db.exec(`reset role; update profiles set name='Else' where id='${owner}'; set role service_role`)
  assert.deepEqual(await badges(),[{verified_codes:[]}])
  assert.deepEqual((await decision("'read'")).eligible,[])
  await db.exec(`reset role; update profiles set name='${reserve.name}' where id='${owner}'; set role service_role`)
  assert.deepEqual(await badges(),[{verified_codes:[]}])
  assert.equal(await decision(`'apply',2,'${reserve.binding}','{}','{MATH 156}'`),"stale")
  assert.deepEqual((await decision("'read'")).eligible,[])
  assert.equal(await decision("'publish',4,null,'{MATH 156}'"),"invalid")
  const rechecked=await decision("'reserve'")
  await decision(`'apply',4,'${rechecked.binding}','{MATH 156,CHEM 003}'`)
  assert.deepEqual((await decision(`'apply',5,'${rechecked.binding}','{}','{MATH 156}'`)).eligible,['CHEM 003'])
  assert.deepEqual(await badges(),[{verified_codes:[]}])
  for (let i=0;i<8;i++) await decision("'reserve'")
  assert.equal(await decision("'reserve'"),"limit")
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role)
    await deny('select * from course_evidence')
    await deny('insert into course_evidence default values')
    await deny(`select evidence_action('${owner}','read')`)
  }
  console.log("Course evidence isolation, identity, revocation, stale decisions and publication passed")
  await db.exec('reset role')
  await db.exec(read('supabase/migrations/20261227200000_profile_photos.sql'))
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role)
    for(const table of ['profile_photos','directory_photos','request_photos'])
      await deny('select * from '+table)
    await deny('delete from profile_photos')
    await deny('insert into profile_photos default values')
  }
  await db.exec(`set role service_role;
    insert into profile_photos(owner_id,audience,jpeg) values
      ('${owner}','tutor','demo'), ('${owner}','student','self'), ('${student}','student','priv'),
      ('${pending}','tutor','nope')`)
  assert.deepEqual(await rows('select jpeg from directory_photos'),[{jpeg:'demo'}])
  assert.deepEqual(await rows("select jpeg from request_photos where tutor_id='"+owner+"'"),[{jpeg:'priv'},{jpeg:'priv'}])
  assert.deepEqual(await rows("select jpeg from request_photos where tutor_id='"+external+"'"),[])
  const shared = read('supabase/migrations/20261228060000_shared_profile_photo.sql')
  await db.exec('reset role')
  await db.exec(shared)
  await db.exec(shared)
  const apply = async (who,version,source,studentShare,tutorShare,photo='NULL') =>
    (await rows(`select set_profile_photo('${who}','${version}','${source}',${photo},${studentShare},${tutorShare}) ok`))[0].ok
  const state = async who => (await rows("select * from owner_photo_state where owner_id='"+who+"'"))[0]
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role)
    await deny('select * from private_profile_photos')
    await deny('select * from owner_photo_state')
    await deny(`select set_profile_photo('${owner}','empty','remove',null,false,false)`)
  }
  await db.exec("set role service_role")
  const prior=await state(owner)
  assert.equal(prior.student,'self')
  assert.equal(prior.tutor,'demo')
  assert.ok(await apply(owner,prior.revision,'student',true,false))
  assert.deepEqual(await rows("select jpeg from directory_photos"),[])
  assert.equal(await apply(owner,prior.revision,'student',true,true),false)
  const change = async (who,source,s,t,pic) => apply(who,(await state(who))?.revision||'empty',source,s,t,pic)
  await change(owner,'student',true,true)
  assert.deepEqual(await rows("select jpeg from directory_photos"),[{jpeg:'self'}])
  await change(owner,'tutor',false,true)
  assert.equal((await state(owner)).student,null)
  await change(student,'student',false,false)
  assert.equal((await state(student)).private,'priv')
  assert.deepEqual(await rows("select * from request_photos"),[])
  await change(student,'private',true,false)
  assert.equal((await rows("select * from request_photos")).length,2)
  await change(owner,'upload',false,false,"'test'")
  await assert.rejects(change(owner,'upload',true,true,"'bad'"),/constraint/)
  assert.equal((await state(owner)).private,'test')
  await change(owner,'remove',false,false)
  assert.equal(await state(owner),undefined)
  assert.equal((await state(student)).student,'priv')
  console.log('Legacy photos, atomic reuse, stale consent, rollback and revocation passed')
  const visibility = read('supabase/migrations/20261229100000_role_photo_visibility.sql')
  await db.exec(`insert into profile_photos(owner_id,audience,jpeg) values
    ('${owner}','tutor','demo'), ('${owner}','student','self')`)
  const existing = await rows("select * from profile_photos order by owner_id,audience")
  await db.exec("reset role")
  await db.exec(visibility)
  await db.exec(visibility)
  assert.deepEqual(await rows("select * from profile_photos order by owner_id,audience"),existing)
  for(const role of ['anon','authenticated']){
    await db.exec("set role "+role)
    await deny('select * from request_tutor_photos')
    await deny('select * from role_photo_state')
    await deny(`select save_role_photo('${owner}','empty','tutor','public','saved',null)`)
  }
  await db.exec('set role service_role')
  await deny(`select set_profile_photo('${owner}','empty','remove',null,false,false)`)
  const roleState=async()=> (await rows(`select * from role_photo_state where owner_id='${owner}'`))[0]
  const write=async(role,mode,source='saved',image='NULL',revision=null)=>
    (await rows(`select save_role_photo('${owner}','${revision??(await roleState()).revision}','${role}','${mode}','${source}',${image}) ok`))[0].ok
  const visible=()=>rows(`select jpeg from request_tutor_photos where student_id='${student}'`)
  assert.equal((await roleState()).tutor_mode,'public')
  const old=(await roleState()).revision
  assert(await write('tutor','requests'))
  assert.equal(await write('tutor','public','saved','NULL',old),false)
  assert.deepEqual(await rows('select * from directory_photos'),[])
  assert.deepEqual(await visible(),[{jpeg:'demo'},{jpeg:'demo'}])
  assert.deepEqual(await rows(`select jpeg from request_tutor_photos where student_id='${external}'`),[])
  assert.equal((await roleState()).student,'self')
  await write('student','private')
  assert.equal((await roleState()).student_shared,false)
  assert.equal((await roleState()).student,'self')
  assert.equal((await roleState()).tutor_mode,'requests')
  await write('student','requests','upload',"'test'")
  assert.deepEqual(await visible(),[{jpeg:'test'},{jpeg:'test'}])
  assert.equal((await roleState()).student,'test')
  await write('tutor','private')
  assert.deepEqual(await visible(),[])
  assert.equal((await roleState()).student_shared,true)
  await write('tutor','public')
  assert.deepEqual(await rows("select jpeg from directory_photos"),[{jpeg:'test'}])
  await write('student','private','upload',"'copy'")
  assert.deepEqual(await rows("select jpeg from directory_photos"),[{jpeg:'copy'}])
  await write('tutor','requests')
  await db.exec(`insert into help_requests(student_id,tutor_id,subject,status,booking)
    select '${student}','${owner}','old',unnest(array['accepted','pending']),
      '{"start":"2001-01-01T00:00Z","minutes":30}'`)
  assert.equal((await visible()).length,2)
  await write('student','private','remove')
  assert.equal(await roleState(),undefined)
  console.log("Role photos, legacy preservation, audience isolation, expiry, revocation and stale consent passed")
  await db.exec("delete from profile_photos")
  assert.deepEqual(await rows("select * from request_photos"),[])
  assert.deepEqual(await rows("select * from directory_photos"),[])
  await db.exec("set role authenticated")
  await deny('select * from busy_periods')
  await deny('select * from tutor_hours')
  await deny("select session_action(null,'cancel','{}')")
  await db.exec("reset role; set role service_role")
  for(const role of ["anon","authenticated","service_role"]){
    await db.exec("reset role; set role "+role)
    await deny("select * from request_notifications")
    await deny("insert into request_notifications default values")
    if(role!=="service_role")await deny("select notification_inbox('"+owner+"','list','{}')")
  }
  const alerts=async(who,action="list",ids=[])=>(await rows(
    "select notification_inbox('"+who+"','"+action+"','{"+ids.join(",")+"}') as payload"))[0].payload
  const kinds=async(who,id)=>(await alerts(who)).filter(x=>x.request_id===id).map(x=>x.kind)
  const day = "(now() at time zone 'America/New_York')::date+2"
  const hours = {week:Array(7).fill([[600,720],[780,900]]),dates:{}}
  const saveHours = async (version, schedule) => (await rows(`select save_hours('${owner}',${version},'${JSON.stringify(schedule)}') ok`))[0].ok
  assert.equal(await saveHours(0,hours),true)
  assert.equal(await saveHours(0,hours),false)
  const slots = async () => (await rows(`select find_times(array['${owner}'::uuid],${day},1,60) times`))[0].times[owner] || []
  const times = await slots()
  assert.equal(times.length,6)
  const act = async (actor, op, payload) => (await rows(`select session_action('${actor}','${op}','${JSON.stringify(payload)}') r`))[0].r
  const request = {tutor_id:owner,subject:"Math",description:"",start:times[0],minutes:60}
  assert.equal(await act(owner,"request",request),"forbidden")
  const a = await act(student,"request",request)
  const b = await act(external,"request",{...request,start:times[1]})
  assert.equal((await slots()).length,6)
  const key = {id:a.id,revision:1}
  assert.equal(await act(student,"accept",key),"forbidden")
  assert.equal(await act(external,"cancel",key),"forbidden")
  await assert.rejects(db.exec(`update help_requests set status='accepted' where id='${a.id}'`),/Reload/)
  assert.equal((await act(owner,"accept",key)).status,"accepted")
  assert.equal(await act(owner,"accept",key),"stale")
  assert.equal(await act(owner,"accept",{id:b.id,revision:1}),"unavailable")
  assert.equal((await slots()).length,4)
  await db.exec(`select save_hours('${external}',0,'${JSON.stringify(hours)}')`)
  assert.equal(await act(student,"request",{...request,tutor_id:external,start:times[1]}),"conflict")
  assert.equal(await act(owner,"request",{...request,tutor_id:external,start:times[1]}),"conflict")
  assert.equal(await act(student,"request",{...request,start:"2000-10-10T10:00:00Z"}),"unavailable")
  assert.equal(await act(student,"request",{...request,start:new Date(Date.parse(times[2])+60000).toISOString()}),"unavailable")
  const proposed = await act(owner,"propose",{...key,revision:2,start:times[4],minutes:30})
  assert.equal(proposed.booking.start,times[0])
  assert.equal(await act(owner,"approve",{...key,revision:3}),"forbidden")
  assert.equal((await act(student,"approve",{...key,revision:3})).booking.start,times[4])
  assert.deepEqual(await kinds(owner,a.id),["approved","requested"])
  assert.deepEqual(await kinds(student,a.id),["proposed","confirmed"])
  const reminders=async id=>rows("select kind,session_at,visible_at,expires_at from request_notifications where expires_at is not null and request_id='"+id+"'")
  await db.exec("reset role")
  const planned=await reminders(a.id)
  assert.equal(planned.length,4)
  for(const r of planned){
    assert.equal(+r.session_at,Date.parse(times[4]))
    assert.equal(r.session_at-r.visible_at,3600000*(r.kind==="hour"?1:24))
    assert.equal(r.session_at-r.expires_at,r.kind==="hour"?0:3600000)
  }
  // Freeze the exact function clock without exposing a clock parameter on the RPC.
  const fn=(await rows("select pg_get_functiondef('notification_inbox(uuid,text,uuid[])'::regprocedure) f"))[0].f
  for(const [hours,kind] of [[25,null],[24,"day"],[1,"hour"],[0,null],[-1,null]]){
    await db.exec(fn.replace("statement_timestamp()", "'"+times[4]+"'::timestamptz - ("+hours+")*interval '1 hour'"))
    for(const who of [student,owner]){
      const due=(await kinds(who,a.id)).filter(k=>["day","hour"].includes(k))
      assert.deepEqual(due,kind?[kind]:[])
    }
  }
  await db.exec(fn+"; set role service_role")
  const date = (await rows(`select (${day})::text d`))[0].d
  assert(await saveHours(1,{...hours,dates:{[date]:[]}}))
  assert.deepEqual(await slots(),[])
  assert.equal((await rows("select * from busy_periods")).length,2)
  assert.equal(await act(owner,"accept",{id:b.id,revision:1}),"unavailable")
  assert.equal((await act(student,"cancel",{...key,revision:4})).status,"closed")
  assert.deepEqual(await rows("select * from busy_periods"),[])
  console.log("Booking grants, competing requests, approval, rescheduling, exceptions and cancellation passed")
  const days=await rows(`select ((${day})+i)::text d from generate_series(0,39) i`)
  const on=i=>days[i].d
  const windowed={...hours,starts_on:on(1),ends_on:on(35),breaks:[[on(3),on(33)]],
    dates:{[on(0)]:[[420,480]],[on(1)]:[[540,600]],[on(4)]:[[420,480]],[on(36)]:[[420,480]]}}
  // Confirm one session and leave another pending before narrowing the schedule.
  assert(await saveHours(2,hours))
  await db.exec("reset role")
  assert.deepEqual(await reminders(a.id),[])
  assert.deepEqual(await kinds(owner,a.id),["cancelled","approved","requested"])
  await db.exec("update profiles set roles='{student,tutor}' where id in ('"+student+"','"+owner+"'); set role service_role")
  const test=await act(student,"request",request)
  const slot={id:test.id,start:times[4],minutes:30}
  await act(student,"propose",{...slot,revision:1})
  await act(owner,"reject",{...slot,revision:2})
  await act(owner,"propose",{...slot,revision:3})
  await act(owner,"withdraw",{...slot,revision:4})
  await act(owner,"decline",{...slot,revision:5})
  assert.deepEqual(await kinds(student,test.id),["declined","withdrawn","proposed","rejected"])
  assert.deepEqual(await kinds(owner,test.id),["proposed","requested"])
  const legacy=async()=> (await rows("insert into help_requests(student_id,tutor_id,subject,status) values ('"+owner+"','"+student+"','private text','pending') returning id"))[0].id
  const legacyId=await legacy()
  await db.exec("update help_requests set status='accepted' where id='"+legacyId+"'; update help_requests set status='closed' where id='"+legacyId+"'")
  assert.deepEqual(await kinds(student,legacyId),["closed","requested"])
  assert.deepEqual(await kinds(owner,legacyId),["accepted"])
  const snapshotIds=(await alerts(student)).map(x=>x.id)
  const target=snapshotIds[0]
  assert.deepEqual(await alerts(owner,"read",[target]),{missing:true})
  await alerts(owner,"dismiss",[target])
  assert.equal((await alerts(student))[0].read_at,null)
  await alerts(student,"read",[target])
  const saved=await alerts(student)
  assert(saved[0].read_at && saved.some(x=>x.role==="student") && saved.some(x=>x.role==="tutor"))
  assert(!JSON.stringify(saved).includes("private text"))
  await db.exec("reset role; update profiles set roles='{student}' where id='"+student+"'; set role service_role")
  assert(!(await alerts(student)).some(x=>x.role==="tutor"))
  assert.deepEqual(await alerts(student,"read",[target]),{missing:true})
  await db.exec("reset role; update profiles set roles='{student,tutor}' where id='"+student+"'; set role service_role")
  const concurrent=await legacy()
  await alerts(student,"dismiss",snapshotIds)
  await alerts(student,"dismiss",snapshotIds)
  assert.deepEqual((await alerts(student)).map(x=>x.request_id),[concurrent])
  assert.equal((await rows("select status from help_requests where id='"+legacyId+"'"))[0].status,"closed")
  console.log("Alert recipients, legacy transitions, role isolation, deduplication, reminder windows and snapshot clear passed")
  const booked=await act(student,"request",request)
  assert.equal((await act(owner,"accept",{id:booked.id,revision:1})).status,"accepted")
  const proposalResult=await act(student,"propose",{id:booked.id,revision:2,start:times[4],minutes:30})
  assert.equal(proposalResult.booking.proposal.by,"student")
  assert(await saveHours(3,windowed))
  const counts=async()=>rows(`select (slot at time zone 'America/New_York')::date::text d, count(*)::int n
    from open_periods('${owner}',${day},40,60) group by 1 order by 1`)
  assert.deepEqual(await counts(),[{d:on(1),n:1},{d:on(2),n:6},{d:on(34),n:6},{d:on(35),n:6}])
  assert.equal(await act(owner,"approve",{id:booked.id,revision:3}),"unavailable")
  assert.equal(await act(owner,"accept",{id:b.id,revision:1}),"unavailable")
  assert.equal((await rows("select * from busy_periods")).length,4)
  assert.equal(await act(student,"request",{...request,start:times[4]}),"unavailable")
  assert.equal((await act(owner,"cancel",{id:booked.id,revision:3})).status,"closed")
  assert(await saveHours(4,hours))
  assert.deepEqual((await counts()).map(x=>x.d),[on(1),on(2),on(34),on(35)])
  assert(await saveHours(5,{...windowed,ends_on:null,breaks:[]}))
  assert.equal((await counts()).length,39)
  assert(await saveHours(6,{...windowed,starts_on:on(1),ends_on:on(1)}))
  assert.deepEqual(await counts(),[{d:on(1),n:1}])
  console.log("Inclusive windows, custom exceptions, month break, stale writers and confirmed holds passed")
  // Freeze just the clock used to bound the test calendar on both US transition days.
  const source=read('supabase/migrations/20261229043224_availability_windows.sql')
  const periods=source.slice(source.indexOf('create or replace function public.open_periods'),source.indexOf('revoke all on function'))
  for(const [when,missing] of [['2027-03-14','02'],['2027-11-07','01']]){
    await db.exec("reset role")
    const clock="timestamptz '"+when+" 00:00:00+00'"
    await db.exec(periods.replaceAll("clock_timestamp()",clock).replaceAll("now()",clock))
    const shifted={week:Array(7).fill([[0,240],[540,630]]),dates:{}}
    await db.exec(`update tutor_hours set hours='${JSON.stringify(shifted)}' where tutor='${owner}'`)
    const dates=await rows(`select to_char(slot at time zone 'America/New_York','HH24:MI') local_time,
      to_char(slot at time zone 'UTC','HH24:MI') utc_time from open_periods('${owner}','${when}',1,30)`)
    assert(!dates.some(d=>d.local_time.startsWith(missing)))
    assert.equal(dates.find(d=>d.local_time==='09:00').utc_time,missing==='02'?'13:00':'14:00')
    assert.equal(new Set(dates.map(d=>d.local_time)).size,dates.length)
  }
  console.log("Eastern spring and fall transitions passed")
  await db.exec("reset role")
  for (const role of ["anon","authenticated","service_role"]){
    await db.exec("reset role;set role "+role)
    await deny("select * from session_outcomes")
    await deny("insert into session_outcomes default values")
    if(role!=="service_role"){
      await deny("select outcome_state('"+student+"','{}')")
      await deny("select outcome_action('"+owner+"','"+a.id+"','report',1,1)")
      await deny("select tutor_ratings('{}')")
    }
  }
  const value=async expr=>(await rows("select "+expr+" as result"))[0].result
  const make=async(course="MATH 156",hours=-3,status="accepted",peer=owner)=>value("gen_random_uuid()").then(async id=>{
      await db.exec(`insert into help_requests(id,student_id,tutor_id,subject,course_code,status,booking)
        values ('${id}','${student}','${peer}','Session',${course?"'"+course+"'":"null"},'${status}',
          jsonb_build_object('start',now()+interval '${hours} hours','minutes',60,'revision',2))`)
      return id
    })
  const report=(actor,id,op="report",choice=1,round=1)=>value(`outcome_action('${actor}','${id}','${op}',${round},${choice})`)
  const outcomeState=async(actor,id)=>(await value(`outcome_state('${actor}','{${id}}')`))[id]
  const stats=async()=>(await value(`tutor_ratings('{${owner}}')`))[owner]
  const one=await make()
  assert.equal((await outcomeState(student,one)).status,"awaiting")
  assert.equal(await outcomeState(external,one),undefined)
  assert.equal(await report(external,one),"forbidden")
  assert.equal(await report(student,await make("MATH 156",-2,"accepted",student)),"forbidden")
  for(const id of [await make("MATH 156",1),await make("MATH 156",-0.5),await make("MATH 156",-3,"pending"),booked.id,legacyId])
    assert.equal(await report(student,id),"ineligible")
  assert.deepEqual(await kinds(student,one),["attendance"])
  assert.equal(await report(student,one,"follow_up"),"invalid")
  assert.equal("follow_up" in (await outcomeState(owner,one)),false)
  assert.equal((await report(student,one)).status,"awaiting")
  assert.equal(await report(student,one,"report",0),"stale")
  assert.equal((await outcomeState(owner,one)).answer,null)
  assert.deepEqual(await kinds(student,one),[])
  assert.equal(await report(student,one,"rate",5),"ineligible")
  assert.equal((await report(owner,one,"report",0)).status,"disputed")
  for(const actor of [owner,student]){
    assert.equal((await outcomeState(actor,one)).answer,null)
    assert.deepEqual(await kinds(actor,one),["reconfirm"])
  }
  assert.equal(await report(owner,one),"stale")
  assert.equal(await report(student,one,"rate",4,2),"ineligible")
  const waiting=await report(owner,one,"report",0,2)
  assert.equal(waiting.status,"disputed")
  assert.equal(waiting.answer,false)
  assert.equal((await outcomeState(student,one)).answer,null)
  assert.deepEqual(await kinds(owner,one),[])
  assert.deepEqual(await kinds(student,one),["reconfirm"])
  assert.equal(await report(owner,one,"report",1,2),"stale")
  assert.equal((await report(student,one,"report",1,2)).status,"unresolved")
  for(const actor of [student,owner]){
    const closed=await outcomeState(actor,one)
    assert.equal(closed.status,"unresolved")
    assert.equal(closed.round,2)
    assert.equal(closed.answer,actor===student)
    assert.equal(closed.can_rate,false)
    assert.deepEqual(await kinds(actor,one),[])
    for(const attempt of [1,2,3]){
      assert.equal(await report(actor,one,"report",1,attempt),"unresolved")
      assert.equal(await report(actor,one,"rate",4,attempt),"unresolved")
    }
    assert.deepEqual(await outcomeState(actor,one),closed)
  }
  assert.equal(await report(external,one),"forbidden")
  assert.equal(await outcomeState(external,one),undefined)
  assert.equal(await stats(),undefined)
  const resolved=await make()
  await report(owner,resolved)
  await report(student,resolved,"report",0)
  await report(student,resolved,"report",1,2)
  assert.equal((await report(owner,resolved,"report",1,2)).status,"completed")
  assert.deepEqual(await kinds(student,resolved),["review"])
  assert.equal(await report(owner,resolved,"rate",3,2),"forbidden")
  for(const score of [0,6,-1])assert.equal(await report(student,resolved,"rate",score,2),"invalid")
  assert.equal((await report(student,resolved,"rate",5,2)).stars,5)
  assert.equal(await report(student,resolved,"rate",1,2),"ineligible")
  assert.equal((await outcomeState(owner,resolved)).stars,null)
  assert.deepEqual(await kinds(student,resolved),[])
  assert.equal((await outcomeState(student,resolved)).stars,5)
  const resolvedMiss=await make()
  await report(student,resolvedMiss)
  await report(owner,resolvedMiss,"report",0)
  await report(owner,resolvedMiss,"report",0,2)
  assert.equal((await report(student,resolvedMiss,"report",0,2)).status,"missed")
  assert.equal(await report(student,resolvedMiss,"rate",5,2),"ineligible")
  const missed=await make()
  await report(owner,missed,"report",0)
  assert.equal((await report(student,missed,"report",0)).status,"missed")
  assert.equal(await report(student,missed,"rate",2),"ineligible")
  for(const [code,stars] of [["MATH 156",4],["CHEM 141",1],["CHEM 141",null],["MATH 157",null]]){
    const id=await make(code)
    await report(owner,id)
    assert.equal((await report(student,id)).can_rate,true)
    if(stars)await report(student,id,"rate",stars)
  }
  const summary=await stats()
  assert.deepEqual(summary.overall,{average:3.33,count:3,completed:5})
  assert.deepEqual(summary["MATH 156"],{average:4.5,count:2,completed:2})
  assert.deepEqual(summary["MATH 157"],{average:null,count:0,completed:1})
  assert.deepEqual(summary["CHEM 141"],{average:1,count:1,completed:2})
  const earlier=await make(null)
  await report(student,earlier)
  assert.equal((await report(owner,earlier)).status,"completed")
  assert.equal(await report(student,earlier,"rate",5),"ineligible")
  console.log("Attendance eligibility, private answers, conflict rounds, reminders, review integrity and weighted ratings passed")
  await db.close()
  console.log('Passed migration preservation, owner edits, stale client, storage, catalog, grant and domain checks')
}
test().catch(e=>{console.error(e.message,e.stack?.split('\n').filter(s=>s.includes('tests/db')));process.exitCode=1})
