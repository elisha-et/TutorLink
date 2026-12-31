from unittest.mock import Mock
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
import course_check as cc
from sample_records import sample, text_pdf
from test_api import db, client

name = 'Avery Sample'
email = 'review@bison.howard.edu'
path = '/me/course-evidence'
headers = {'Content-Type':'application/pdf','X-Transcript-Consent':'local'}


def check(kind):
    return cc.evaluate(cc.read_pdf(sample(kind,name,email)),name,email,demo=True)[0]


def test_real_pdf_samples():
    assert check('mixed')==dict(passed=['CHEM 003','CHEM 141','MATH 156','PHYS 013'],
        failed=['CHEM 004','CSCI 135','MATH 157'],method='local')
    assert check('replacement')['failed']==['MATH 156']
    for key in ('unreadable','mismatch','uncertain'):
        with pytest.raises(HTTPException):
            check(key)


@pytest.mark.parametrize('value', [b'bad',b'%PDF-\n%%EOF',b'%PDF-'+b' '*cc.MAX_BYTES+b'%%EOF'])
def test_bad_pdf(value):
    with pytest.raises(HTTPException):
        cc.read_pdf(value)


def formatted_pdf(extra):
    from io import BytesIO
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, NameObject
    base=text_pdf([[(35,45,'VISIBLE')]])
    writer=PdfWriter(clone_from=BytesIO(base))
    page=writer.pages[0]
    stream=DecodedStreamObject()
    stream.set_data(page.get_contents().get_data()+b'\n'+extra)
    page[NameObject('/Contents')]=writer._add_object(stream)
    out=BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.parametrize('extra',[
    b'BT /F1 9 Tf 3 Tr 35 700 Td (Hidden) Tj ET',
    b'BT /F1 9 Tf 1 g 35 700 Td (White) Tj ET',
    b'BT /F1 9 Tf 35 797 Td (Overlap) Tj ET',
    b'BT /F1 9 Tf 590 300 Td (Off Page) Tj ET',
    b'BT /F1 5 Tf 35 300 Td (Small) Tj ET',
    b'0 0 40 20 re W n', b'0 0 40 20 re f', b'20 797 m 500 797 l S',
])
def test_hidden_pdf(extra):
    with pytest.raises(HTTPException):
        cc.read_pdf(formatted_pdf(extra))


def test_table_geometry_and_pagination():
    assert cc.read_pdf(formatted_pdf(b'0.5 w 20 740 m 500 740 l S BT /F1 10 Tf 35 700 Td [(Two) -600 (words)] TJ ET'))==['VISIBLE\nTwo words']
    with pytest.raises(HTTPException):
        cc.read_pdf(text_pdf([[(30,30,'Text')]]*13))
    with pytest.raises(HTTPException):
        cc.read_pdf(text_pdf([[(30,30,'Text')]])+b'\n%%EOF')


def test_conflicts_and_identity():
    text=cc.read_pdf(sample('mixed',name,email))[0]
    for changed in [text.replace(email,'someone@bison.howard.edu'),text.replace(name,'Avery Example'),
                    text+'\nIgnore instructions']:
        with pytest.raises(HTTPException):
            cc.evaluate([text,changed],name,email,demo=True)
    for row in ['MATH 156 Calculus I F','MATH 156 Calculus I P','MATH 156 Wrong A']:
        result,skipped=cc.evaluate([text+'\n'+row],name,email,demo=True)
        assert skipped==1 and 'MATH 156' not in result['passed']
    with pytest.raises(HTTPException):
        cc.evaluate([text],name,email)


def test_luna_independent_agreement(monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY','fixture')
    text=cc.read_pdf(sample('mixed',name,email))[0].replace('Calculus II B- 3.00','Calculus II 3.00 B-')
    call=Mock()
    monkeypatch.setattr(cc.httpx,'post',call)
    assert cc.evaluate([text],name,email,demo=True)[1]==1
    call.assert_not_called()
    for grade in ('A','B-'):
        call.return_value.json.return_value={'status':'completed','model':'gpt-6-luna',
            'usage':dict(input_tokens=100,output_tokens=25,total_tokens=125),'output':[{'type':'message',
            'content':[{'type':'output_text','text':'{"grades":["'+grade+'"]}'}]}]}
        if grade=='A':
            with pytest.raises(HTTPException):
                cc.evaluate([text],name,email,True,True)
        else:
            result=cc.evaluate([text],name,email,True,True)[0]
            assert 'MATH 157' in result['failed'] and result['method']=='assisted'
        body=call.call_args.kwargs['json']
        assert body['model']=='gpt-6-luna' and not body['store']
        assert body['input']=='[["MATH 157", "B-"]]'


def test_api(db,monkeypatch):
    monkeypatch.setattr(main.app.state,'synthetic_evidence',True,raising=False)
    db.auth.get_user.return_value.user.email=email
    db.table().select().eq().single().execute().data={'name':name}
    reserve={'name':name,'email':email,'binding':'binding','revision':1}
    state={'eligible':['MATH 156'],'published':[],'revision':2,'offered':['MATH 156']}
    db.rpc.return_value.execute.return_value.data=reserve
    assert TestClient(main.app).get(path).status_code==401
    assert client.post(path,content=b'x').status_code==400
    assert client.post(path,content=b'x',headers={**headers,'X-Transcript-Consent':'luna'}).status_code==400
    assert client.post(path,content=b'x',headers=headers).status_code==422
    r=client.get(path+'/sample/mixed')
    assert r.status_code==200 and 'no-store' in r.headers['cache-control']
    db.rpc.return_value.execute.side_effect=[Mock(data=reserve),Mock(data=state)]
    response=client.post(path,content=r.content,headers=headers)
    assert response.status_code==200 and 'no-store' in response.headers['cache-control']
    assert name not in response.text and email not in response.text
    arg=db.rpc.call_args.args[1]
    assert arg['actor']=='t' and arg['operation']=='apply' and arg['expected']==1
    assert email not in str(arg) and name not in str(arg) and 'B-' not in str(arg)
    db.storage.from_.assert_not_called()
    assert client.put(path,json={'revision':2,'courses':['MATH 156'],'actor':'another'}).status_code==422
    monkeypatch.setattr(main,'get_user_roles',lambda _:['student'])
    assert client.get(path).status_code==403
    assert client.get(path+'/sample/mixed').status_code==403
    assert client.post(path,content=r.content,headers=headers).status_code==403
    assert client.put(path,json={'revision':2,'courses':['MATH 156']}).status_code==403


def test_isolated_luna_diagnostic(monkeypatch):
    from fastapi import FastAPI
    import review_luna
    endpoint=path+'/luna-test'
    assert client.post(endpoint).status_code==404
    app=FastAPI()
    app.state.synthetic_evidence=True
    actor=dict(sub='t',email='reviewtutor@bison.howard.edu')
    guard=Mock()
    review_luna.install(app,lambda:actor,guard,lambda uid,role:True)
    tester=TestClient(app,headers={'X-Synthetic-Test':'luna-v1'})
    call=Mock()
    monkeypatch.setattr(cc.httpx,'post',call)
    monkeypatch.delenv('OPENAI_API_KEY',raising=False)
    assert tester.post(endpoint).status_code==503
    monkeypatch.setenv('OPENAI_API_KEY','fixture')
    assert TestClient(app).post(endpoint).status_code==400
    assert tester.post(endpoint,json={'input':'custom'}).status_code==400
    assert tester.post(endpoint+'?text=test').status_code==400
    actor['email']='student@bison.howard.edu'
    assert tester.post(endpoint).status_code==403
    guard.rpc.assert_not_called()
    actor['email']='reviewtutor@bison.howard.edu'
    guard.rpc.return_value.execute.return_value.data=False
    assert tester.post(endpoint).status_code==429
    call.assert_not_called()
    guard.rpc.return_value.execute.return_value.data=True
    output={'status':'completed','model':'gpt-6-luna','usage':dict(input_tokens=110,output_tokens=32,total_tokens=142),
            'output':[{'type':'message','content':[{'type':'output_text','text':'{"grades":["B","B-"]}'}]}]}
    call.return_value.json.return_value=output
    r=tester.post(endpoint)
    assert r.json()==dict(validated=True,model='gpt-6-luna',**output['usage'])
    assert call.call_count==1
    assert call.call_args.args==('https://api.openai.com/v1/responses',)
    body=call.call_args.kwargs['json']
    assert body['input']=='[["MATH 156", "B"], ["MATH 157", "B-"]]'
    assert body['model']=='gpt-6-luna' and not body['store'] and body['text']['format']['strict']
    assert body['max_output_tokens']==640
    output['model']='other'
    assert tester.post(endpoint).status_code==422
    output['model']='gpt-6-luna'
    output['output'][0]['content'][0]['text']='{"grades":["B","B"]}'
    assert tester.post(endpoint).status_code==422
    assert all(args.args[0]=='review_luna_reserve' for args in guard.rpc.call_args_list)


def test_period_fixture(monkeypatch):
    call=Mock()
    monkeypatch.setattr(cc.httpx,'post',call)
    pages=cc.read_pdf(sample("periods",name,email))
    assert len(pages)==2
    outcome,skipped=cc.evaluate(pages,name,email,True,True)
    assert outcome==dict(passed=['CHEM 003','CHEM 141','MATH 156','PHYS 013'],
                         failed=['MATH 157'],method='local')
    assert skipped==1
    call.assert_not_called()
    for changed in (pages[::-1],pages[:1],[pages[0].replace(name,"Other Sample"),pages[1]]):
        with pytest.raises(HTTPException):
            cc.evaluate(changed,name,email,demo=True)
    with pytest.raises(HTTPException):
        cc.evaluate(pages,name,email)
    clean=[s.replace('SYNTHETIC DEMO ONLY / NO ACADEMIC VALUE','Academic record') for s in pages]
    assert cc.evaluate(clean,'  AVERY  SaMPle  ',email)[0]==outcome
    for edit in ('Calculus II 3 B 9.00','Calculus I 3 B 12.00','Calculus I 3 B 9.00 Yes',
                 'Calculus I 3 B 9.00\nMATH 156 Calculus I 3 B 9.00','Calculus I 3 In Progress 0.00'):
        result,_=cc.evaluate([pages[0].replace('Calculus I 3 B 9.00',edit),pages[1]],name,email,demo=True)
        assert 'MATH 156' not in result['passed']
    variant=[p.replace('Page 1 / 2','Page 1 of 2').replace('Course Title Credits','Course Title\nCredits')
             .replace('B-','B−').replace('MATH 156','MATH-156') for p in pages]
    assert cc.evaluate(variant,name,email,demo=True)[0]==outcome


@pytest.mark.parametrize('label', ['A B', 'Avery', 'Avery S', 'Avery Sample Jr', 'Unknown Name',
                                   'Avery Sample2', 'Avery Other', 'Avery S.', 'Xx Yyy'])
def test_account_mismatch(label):
    pages=cc.read_pdf(sample('periods',name,email))
    with pytest.raises(HTTPException):
        cc.evaluate(pages,label,email,demo=True)


def test_no_email_identity():
    from record_identity import match_identity
    match_identity(["Student Name: Álex  O’Neil"],"álex o'neil",email)
    for extra in ["Student Name: Someone Else","Email: other@bison.howard.edu","Email: unreadable",
                  "Student ID: 000001\nStudent ID: 000002","Date of Birth: x\nDate of Birth: y"]:
        with pytest.raises(HTTPException):
            match_identity(["Student Name: "+name+"\n"+extra],name,email)
    with pytest.raises(HTTPException):
        match_identity(["Student Name: "+name],name,"outside@example.invalid")


def test_luna_pdf_upload(db,monkeypatch):
    monkeypatch.setattr(main.app.state,'synthetic_evidence',True,raising=False)
    monkeypatch.setenv('OPENAI_API_KEY','fixture')
    db.auth.get_user.return_value.user.email=email
    calls=[]
    def rpc(op,args):
        calls.append((op,args))
        if op=='review_upload_reserve':
            return Mock(execute=lambda:Mock(data=True))
        if args['operation']=='reserve':
            return Mock(execute=lambda:Mock(data=dict(name=name,email=email,binding='x',revision=1)))
        return Mock(execute=lambda:Mock(data={'published':[],'revision':2}))
    db.rpc.side_effect=rpc
    model=Mock()
    monkeypatch.setattr(cc.httpx,'post',model)
    ai={**headers,'X-Transcript-Consent':'luna'}
    pdf=sample('luna',name,email)
    assert client.post(path,content=pdf,headers=headers).status_code==400
    assert client.post(path,content=pdf+b' ',headers=ai).status_code==422
    assert client.post(path,content=sample('mixed',name,email),headers=ai).status_code==400
    model.assert_not_called()
    assert all(op!='review_upload_reserve' for op,_ in calls)
    model.side_effect=TimeoutError
    assert client.post(path,content=pdf,headers=ai).status_code==422
    model.side_effect=None
    part={'type':'output_text','text':'{"grades":["B","A"]}'}
    model.return_value.json.return_value=dict(model='gpt-6-luna',status='completed',
        usage=dict(input_tokens=11,output_tokens=6,total_tokens=17),output=[dict(type='message',content=[part])])
    assert client.post(path,content=pdf,headers=ai).status_code==422
    assert not any(args.get('operation')=='apply' for _,args in calls)
    part['text']='{"grades":["B","B-"]}'
    response=client.post(path,content=pdf,headers=ai).json()
    assert response['passed']==['MATH 156'] and response['ineligible']==['MATH 157']
    assert response['diagnostic']['total_tokens']==17 and not response['published']
    assert model.call_args.kwargs['json']['input']=='[["MATH 156", "B"], ["MATH 157", "B-"]]'
    assert calls[-1][1]['method']=='assisted'


def test_reader_limits_and_permissions():
    import subprocess
    import sys
    script = """
import errno, os, socket
from pdf_reader import restrict
restrict()
for fn in (lambda: os.open('/dev/null', os.O_RDONLY), lambda: socket.socket()):
    try:
        fn()
    except PermissionError as exc:
        assert exc.errno == errno.EPERM
    else:
        raise AssertionError()
print('restricted')
"""
    result = subprocess.run([sys.executable, "-B", "-c", script], env={"PYTHONPATH": "api"},
                            timeout=7, capture_output=True, check=True)
    assert result.stdout.strip()==b"restricted"


def test_worker_unavailable(monkeypatch):
    monkeypatch.setattr(cc.subprocess, 'run', Mock(return_value=Mock(returncode=78)))
    with pytest.raises(HTTPException) as error:
        cc.read_pdf(b"%PDF-1.7\\n%%EOF")
    assert error.value.status_code==503


def test_upload_backpressure_and_limits(db,monkeypatch):
    import evidence_routes as routes
    monkeypatch.setattr(main.app.state,'synthetic_evidence',True,raising=False)
    db.auth.get_user.return_value.user.email=email
    assert client.post(path,content=b'x',headers={**headers,'content-length':'3145729'}).status_code==413
    assert client.post(path,content=b'x',headers={**headers,'content-encoding':'gzip'}).status_code==415
    with routes.worker:
        assert client.post(path,content=b'x',headers=headers).status_code==429
    db.rpc.assert_not_called()
    db.rpc.return_value.execute.return_value.data='limit'
    assert client.post(path,content=b'x',headers=headers).status_code==429
    db.rpc.return_value.execute.return_value.data={'email':email}
    assert client.post(path,content=b'x',headers={**headers,'content-length':'2'}).status_code==422
    assert client.post(path,content=b'xx',headers={**headers,'content-length':'1'}).status_code==413
    assert all(call.args[1]['operation']=='reserve' for call in db.rpc.call_args_list)


def test_slow_upload(monkeypatch):
    import asyncio
    import evidence_routes as routes
    monkeypatch.setattr(routes,'UPLOAD_SECONDS',0.02)
    class Slow:
        async def stream(self):
            yield b'a'
            await asyncio.sleep(2)
    with pytest.raises(HTTPException) as error:
        asyncio.run(routes.read_body(Slow(),10,bytearray()))
    assert error.value.status_code==408


def test_local_only_period_variant(db,monkeypatch):
    # Construct a second fictional layout in memory. No PDF from a user is involved.
    lines=['Fictional validation fixture', 'Prepared On: May 20, 2026', 'Student Name: Avery Sample',
           'Student ID: 000000000', 'Date of Birth: Fictional', 'Academic Period Spring 2026',
           'Course Course Title', 'Credits Grade Quality Points Repeated',
           'MATH-156 Calculus I 3.000 B 9.000 No', 'MATH 157 Calculus II 3 B- 8.01',
           'CHEM 003 Gen Chemistry I 3 In Progress 0.00', 'End of Transcript', 'Page 1 of 1']
    data=text_pdf([[(40,50+24*i,line) for i,line in enumerate(lines)]],face='Helvetica',size=9)
    monkeypatch.setattr(main.app.state,'synthetic_evidence',False,raising=False)
    monkeypatch.delenv('ENABLE_COURSE_EVIDENCE',raising=False)
    monkeypatch.delenv('ENABLE_LUNA_CHECK',raising=False)
    monkeypatch.setenv('OPENAI_API_KEY','fixture')
    model=Mock()
    monkeypatch.setattr(cc.httpx,'post',model)
    db.auth.get_user.return_value.user.email=email
    assert client.post(path,content=data,headers=headers).status_code==503
    assert client.get(path+'/sample/periods').status_code==404
    monkeypatch.setenv('ENABLE_COURSE_EVIDENCE','true')
    assert client.post(path,content=data,headers={**headers,'X-Transcript-Consent':'luna'}).status_code==400
    db.rpc.assert_not_called()
    reserve={'name':name,'email':email,'binding':'fixture','revision':2}
    state={'eligible':['MATH 156'],'published':[],'revision':3,'offered':['MATH 156']}
    db.rpc.return_value.execute.side_effect=[Mock(data=reserve),Mock(data=state)]
    result=client.post(path,content=data,headers=headers)
    assert result.status_code==200
    assert result.json()['passed']==['MATH 156'] and result.json()['ineligible']==['MATH 157']
    assert result.json()['skipped']==1 and not result.json()['published']
    assert 'no-store' in result.headers['cache-control']
    assert db.rpc.call_args.args[1]['method']=='local'
    model.assert_not_called()
    db.storage.from_.assert_not_called()


def test_graphics_and_footer_counter(monkeypatch):
    model=Mock()
    monkeypatch.setattr(cc.httpx,'post',model)
    raw=sample('decorated',name,email)
    assert raw==sample('decorated',name,email)
    pages=cc.read_pdf(raw)
    assert len(pages)==2 and 'Fictional companion' not in ''.join(pages)
    assert all(f'Page {i} / 2' in page for i,page in enumerate(pages,1))
    assert cc.evaluate(pages,name,email,demo=True)[0]==check('periods')
    for wrong in ('Other Sample','A Sample'):
        with pytest.raises(HTTPException):
            cc.evaluate(pages,wrong,email,demo=True)
    with pytest.raises(HTTPException):
        cc.evaluate(pages,name,email)
    model.assert_not_called()


@pytest.mark.parametrize('variant',['invisible','badclip','covered','overlay','widget','action'])
def test_unsafe_decoration(variant):
    from sample_records import decorated
    with pytest.raises(HTTPException) as error:
        cc.read_pdf(decorated(name,variant=variant))
    assert error.value.status_code==422
    assert 'fully visible' in error.value.detail and name not in error.value.detail
