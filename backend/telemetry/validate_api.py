"""Live equipment-binding regression with the individual Superadmin login."""
import json
from pathlib import Path
import time
import urllib.request
import urllib.error

initial=json.loads(Path('/root/cco-mqtt-access/superadmin-login.json').read_text())
BASE='https://187.127.60.38/api/v1/'
token=None

def req(route,method='GET',body=None):
    time.sleep(.15)
    headers={'Content-Type':'application/json'}
    if token: headers['Authorization']='Bearer '+token
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE+route,headers=headers,method=method,
             data=json.dumps(body).encode() if body is not None else None),timeout=15) as response:
            return response.status,json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code,json.loads(error.read())

code,login=req('auth/login','POST',{'email':initial['email'],'password':initial['password']})
assert code==200
token=login['accessToken']
code,start=req('identification'); assert code==200
assert len(start['locations'])==27
assert not any(b['token']=='AAAAAAAA' for b in start['bindings'])
assert not any(b['yardId']=='PAT-MOK' and b['signalLabel']=='1D' for b in start['bindings'])
created=False
try:
    code,changed=req('bindings','PUT',{'token':'AAAAAAAA','yardId':'PAT-MOK','signalLabel':'1D','expectedRevision':start['revision']})
    assert code==200,changed
    created=True
    code,data=req('equipment'); assert code==200
    assert any(d['token']=='AAAAAAAA' and d['signalLabel']=='1D' for d in data['devices'])
    assert req('bindings','PUT',{'token':'FFFFFFFF','yardId':'PAT-MOK','signalLabel':'1D','expectedRevision':start['revision']})[0]==409
    assert req('bindings','PUT',{'token':'UNSEEN99','yardId':'PAT-MOK','signalLabel':'1D','expectedRevision':changed['revision']})[0]==400
finally:
    if created:
        code,current=req('identification'); assert code==200
        binding=next((b for b in current['bindings'] if b['token']=='AAAAAAAA'),None)
        if binding and binding['yardId']=='PAT-MOK' and binding['signalLabel']=='1D':
            code,end=req('bindings','DELETE',{'token':'AAAAAAAA','expectedRevision':current['revision']})
            assert code==200,end
code,end=req('identification'); assert code==200
assert end['bindings']==start['bindings']
assert req('auth/logout','POST',{})[0]==200
print('INDIVIDUAL_LOGIN_BINDING_ASSIGNMENT_REVISION_AND_REMOVAL_PASSED')
