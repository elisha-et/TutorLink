from unittest.mock import Mock
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
import course_check as cc
from sample_records import sample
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


def test_hidden_pdf():
    import pymupdf
    with pymupdf.open() as doc:
        p=doc.new_page()
        p.insert_text((35,45),'VISIBLE')
        p.insert_text((35,80),'Hidden',render_mode=3)
        with pytest.raises(HTTPException):
            cc.read_pdf(doc.tobytes())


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
