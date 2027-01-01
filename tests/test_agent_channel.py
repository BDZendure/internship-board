import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import queue_mcp
from unittest.mock import patch
from queue_mcp import browser_live, browser_request, form_command, form_exchange, identity_allowed

key = '0'*32
job = dict(task_id=key, company='Example', role='Software Intern', status='review', url='https://example.test/job')
snapshot = dict(board='fixture',roles=[dict(job,application_url=job['url'])])
def command(action,**kwargs):
    return form_command(dict(task_id=key, action=action, **kwargs), {key:job}, snapshot, live)

def reject(action, **kwargs):
    try:
        command(action, **kwargs)
    except ValueError:
        return
    raise AssertionError('Accepted invalid agent command: '+action)

with tempfile.TemporaryDirectory() as room:
    folder = Path(room)
    with subprocess.Popen([sys.argv[1],room]) as app:
        for _ in range(100):
            live = browser_live(folder,'fixture')
            if live:
                break
            time.sleep(0.05)
        assert live and live['agentVersion']==1
        for invalid in ['submit','claim','navigate','advance','fill','attach','attach_transcript','handoff','sign_in','create_account']:
            reject(invalid)
        assert command('claim',continue_existing=True)['task']==key
        request = command('fill',field='f0-'+'a'*24,session=live['instance'],value='x'*10000)
        fd = os.open(folder,os.O_RDONLY)
        try:
            fcntl.flock(fd,fcntl.LOCK_EX)
            assert live['workdayAuthVersion'] == 1 and live['registrationFallbackVersion'] == 1
            snapshot['roles'][0]['application_url'] = 'https://example.wd5.myworkdayjobs.com/Careers/job/City/Software-Intern_J123'
            live['sessions'][key] = 'agent'
            for action, expected in [('sign_in', 'account_not_found'), ('create_account', 'verification')]:
                account = command(action, session=live['instance'])
                assert form_exchange(folder, fd, live, account) == {'status': expected}
            assert live['transcriptVersion'] == 1
            snapshot['transcript_available'] = True
            attach = command('attach_transcript', session=live['instance'])
            assert form_exchange(folder, fd, live, attach) == {'status':'ok', 'attachment':'attached'}
            snapshot['roles'][0]['application_url'] = 'https://careers.example.org/JobDetail?jobId=943#/apply'
            inspect = command('inspect',session=live['instance'])
            assert form_exchange(folder, fd, live, inspect) == {'status':'ok','advance':'Next'}
            advance = command('advance',session=live['instance'])
            assert advance['url'] == snapshot['roles'][0]['application_url']
            assert form_exchange(folder, fd, live, advance) == {'status':'pending'}
            assert live['snapshotVersion'] == live['navigationVersion'] == 1
            capture = command('snapshot',session=live['instance'])
            picture = form_exchange(folder, fd, live, capture)
            assert picture['jpeg'] == '/9j/2Q=='
            def image_result(value):
                with patch.object(queue_mcp, 'invoke', return_value=value):
                    return queue_mcp.handle(dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(
                        name='application_form',arguments=dict(task_id=key,action='snapshot',session=live['instance']))))['result']
            content = image_result(picture)['content']
            assert json.loads(content[0]['text']) == dict(status='ok',captured=123)
            assert content[1] == dict(type='image',mimeType='image/jpeg',data=picture['jpeg'])
            assert image_result(dict(status='ok',jpeg='invalid',captured=123))['isError']
            result = form_exchange(folder,fd,live,request)
            assert result['status']=='ok' and len(result['data'])==100000
        finally:
            os.close(fd)
        assert app.wait(timeout=5)==0
        assert set(p.name for p in folder.iterdir())=={'.browser-live.json'}
        assert 'xxxxxxxx' not in (folder/'.browser-live.json').read_text()
    row = snapshot['roles'][0]
    portal = 'https://example.wd5.myworkdayjobs.com/en-US/Careers/job/City/Software-Intern_J123'
    session = live['instance']
    def auth_available():
        (folder/'.browser-live.json').write_text(json.dumps(live))
        return browser_request(folder,{key:job},snapshot,key,None)['workday_auth']
    live.update(workdayAuthVersion=1,sessions={key:'agent'})
    assert command('snapshot',session=session)['action']=='snapshot'
    for extra in ('field','value','url','script','selector','phase'):
        reject('snapshot',session=session,**{extra:'unexpected'})
    del live['snapshotVersion']
    reject('snapshot',session=session)
    live['snapshotVersion']=1
    for phase in ('verification','outside','manual','input','parked','signin'):
        live['sessions'][key]=phase
        reject('snapshot',session=session)
    live['sessions'][key]='agent'
    token = 'f0-'+'a'*24
    assert live['backgroundVersion'] == 1
    assert command('advance',session=session,field=token)['field'] == token
    del live['navigationVersion']
    reject('advance',session=session,field=token)
    live['navigationVersion']=1
    assert command('interact',session=session,field=token)['field'] == token
    for extra in ('value','url','selector','script','phase'):
        reject('interact',session=session,field=token,**{extra:'arbitrary'})
    reject('interact',session=session,field='submit')
    del live['backgroundVersion']
    reject('interact',session=session,field=token)
    live['backgroundVersion']=1
    ack=dict(task_id=key,session=session,action='acknowledge_privacy',field='f0-'+'a'*24)
    def privacy_request(args=ack,enabled=True):
        return form_command(args,{key:job},snapshot,live,privacy_enabled=enabled)
    assert live['privacyVersion']==1
    assert privacy_request()['field']==ack['field']
    for bad,enabled in [(ack,False),({**ack,'value':'Yes'},True),({**ack,'field':'anything'},True),
                         ({**ack,'selector':'#test'},True),({**ack,'privacyEnabled':True},True)]:
        try: privacy_request(bad,enabled)
        except ValueError: pass
        else: raise AssertionError('privacy action accepted outside its scope')
    del live['privacyVersion']
    try: privacy_request()
    except ValueError: pass
    else: raise AssertionError('old app accepted privacy action')
    live['privacyVersion']=1
    assert live['termsVersion']==1
    terms={**ack,'action':'accept_terms'}
    def terms_request(args=terms,enabled=True):
        return form_command(args,{key:job},snapshot,live,terms_enabled=enabled)
    assert terms_request()['field']==token
    for bad,enabled in [(terms,False),({**terms,'value':'Yes'},True),({**terms,'field':'#box'},True),
                        ({**terms,'termsEnabled':True},True),({**terms,'selector':'#box'},True)]:
        try: terms_request(bad,enabled)
        except ValueError: pass
        else: raise AssertionError('terms action outside its scope')
    del live['termsVersion']
    try: terms_request()
    except ValueError: pass
    else: raise AssertionError('older app accepted terms')
    live['termsVersion']=1
    assert live['identityVersion']==1
    shared=dict(details=dict(sections=['personal','demographics']))
    desk=dict(defaults=dict(useVoluntary='Yes'))
    assert identity_allowed(shared,desk)
    assert not identity_allowed(shared,{})
    assert not identity_allowed(dict(details=dict(sections=['demographics'])),desk)
    identity=dict(task_id=key,session=session,action='fill_disability_identity')
    def identity_request(**more):
        return form_command({**identity,**more},{key:job},snapshot,live,identity_enabled=True)
    assert identity_request()['action']=='fill_disability_identity'
    reject('fill_disability_identity',session=session)
    for extra in ('field','date','value','identityName','selector','submit'):
        try: identity_request(**{extra:'unexpected'})
        except ValueError: pass
        else: raise AssertionError('caller changed name or date action')
    del live['identityVersion']
    try: identity_request()
    except ValueError: pass
    else: raise AssertionError('older app accepted disclosure action')
    live['identityVersion']=1
    for extra in ('field','value','phase','continue_existing','url','selector','submit'):
        reject('advance',session=session,**{extra:'unexpected'})
    reject('advance',session='expired')
    row['history'] = dict(same_link=True)
    reject('advance',session=session)
    del row['history']
    for link in ('https://127.0.0.1/job','https://localhost/job','file:///tmp/role'):
        row['application_url'] = link
        reject('advance',session=session)
        reject('inspect',session=session)
        reject('fill',session=session,field='f0-'+'a'*24,value='test')
    row['application_url'] = 'https://careers.example.org/jobs?jobId=1'
    del live['universalVersion']
    reject('inspect',session=session)
    row['application_url'] = 'https://job-boards.greenhouse.io/example/jobs/123'
    assert command('inspect',session=session)['url'] == row['application_url']
    reject('advance',session=session)
    live['universalVersion'] = 1
    # Transcript attachment is separate from résumé sharing. The request tells
    # the native app which task to operate on and carries no file information.
    row['application_url'] = 'https://job-boards.greenhouse.io/example/jobs/123'
    def transcript_flags():
        (folder/'.browser-live.json').write_text(json.dumps(live))
        status = browser_request(folder,{key:job},snapshot,key,None)
        return status['transcript_attachment'],status['transcript_available']
    live.pop('transcriptVersion',None)
    snapshot['transcript_available'] = True
    assert transcript_flags() == (False,True)
    reject('attach_transcript',session=session)
    live['transcriptVersion'] = 1
    for unavailable in (None,False,1,'true',{'file':'untrusted'}):
        snapshot['transcript_available'] = unavailable
        assert transcript_flags() == (True,False)
        reject('attach_transcript',session=session)
    snapshot['transcript_available'] = True
    assert transcript_flags() == (True,True)
    assert command('attach_transcript',session=session) == dict(board='fixture',task=key,url=row['application_url'],
        company=job['company'],role=job['role'],session=session,action='attach_transcript')
    reject('attach_transcript')
    for extra in ('value','field','phase','continue_existing','path','filename','pdf','url'):
        reject('attach_transcript',session=session,**{extra:'unexpected'})
    row['history'] = dict(same_link=True)
    reject('attach_transcript',session=session)
    del row['history']
    del snapshot['transcript_available']
    assert transcript_flags() == (True,False)
    reject('attach_transcript',session=session)
    assert command('attach',session=session)['action']=='attach'
    for link in [job['url'],portal.replace('https:','http:'),portal.replace('.com/','.com.example.org/'),
                 portal.replace('/job/','/auth/'),portal+'?redirect=other',portal+'#other',
                 portal.replace('/City/','//'),portal.replace('/City/','/../')]:
        row['application_url'] = link
        assert not auth_available()
        reject('sign_in',session=session)
        reject('create_account',session=session)
    row['application_url'] = portal
    assert auth_available()
    assert browser_request(folder,{key:job},snapshot,key,None)['registration_fallback']
    del live['registrationFallbackVersion']
    assert auth_available()
    assert not browser_request(folder,{key:job},snapshot,key,None)['registration_fallback']
    for action in ('sign_in','create_account'):
        assert auth_available()
        assert command(action,session=session) == dict(board='fixture',task=key,url=portal,
            company=job['company'],role=job['role'],session=session,action=action)
        reject(action)
        for extra in ('value','field','phase','continue_existing','email','password','url'):
            reject(action,session=session,**{extra:'unexpected'})
        row['history'] = dict(same_link=True)
        reject(action,session=session)
        del row['history']
    live['sessions'][key] = 'signin'
    reject('claim')
    assert command('claim',continue_existing=True)['task']==key
    del live['workdayAuthVersion']
    assert not auth_available()
    reject('claim',continue_existing=True)
    reject('sign_in',session=session)
    reject('create_account',session=session)
    live['workdayAuthVersion'] = 1
    for phase in ('outside','verification','manual','stale'):
        live['sessions'][key] = phase
        reject('advance',session=session)
        reject('claim',continue_existing=True)
        reject('sign_in',session=session)
        reject('create_account',session=session)
print('PASS private MCP form exchange, explicit continuation, no submit and cleanup.')
