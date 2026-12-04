"""Controlled live read/authorization/binding checks; restore the initial active bindings."""
import base64
from datetime import datetime,timezone
import json
from pathlib import Path
import urllib.request
import urllib.error

root=Path('/root/cco-mqtt-access')
read=json.loads((root/'leitura-painel.json').read_text())
admin=json.loads((root/'admin-painel.json').read_text())
superadmin=json.loads((root/'superadmin-painel.json').read_text())
base='https://187.127.60.38'


def request(account,path,method='GET',body=None):
    headers={'Origin':'https://cco-validation.lovable.app'}
    if account:
        headers['Authorization']='Basic '+base64.b64encode((account['username']+':'+account['password']).encode()).decode()
    if body is not None:
        headers['Content-Type']='application/json'
    req=urllib.request.Request(base+path,headers=headers,method=method,
                               data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req,timeout=12) as response:
            raw=response.read()
            return response.status,json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        return error.code,json.loads(error.read())


assert request(None,'/api/v1/equipment')[0]==401
assert request({**read,'password':'wrong'},'/api/v1/equipment')[0]==401
assert request(read,'/api/v1/identification')[0]==403
assert request(read,'/api/v1/bindings','PUT',{'role':'SUPERADMIN'})[0]==403
assert request(read,'/api/v1/equipment','POST',{})[0]==405
assert request(None,'/api/v1/bindings','OPTIONS')[0]==204
code,baseline=request(admin,'/api/v1/identification')
assert code==200
assert len(baseline['locations'])==27
assert request(superadmin,'/api/v1/identification')[0]==200
assert request(admin,'/api/v1/equipment')[1]['user']['role']=='ADMINISTRADOR'
assert request(superadmin,'/api/v1/equipment')[1]['user']['role']=='SUPERADMIN'
observed={d['token'] for d in baseline['observedTokens']}
assert 'AAAAAAAA' in observed and 'FFFFFFFF' in observed
assert not any(b['token']=='AAAAAAAA' for b in baseline['bindings']), 'Choose another unbound historical token for this validation'
assert not any(b['yardId']=='PAT-MOK' and b['signalLabel']=='1D' for b in baseline['bindings']), 'Validation slot is occupied'
revision=baseline['revision']
created=False
try:
    code,changed=request(admin,'/api/v1/bindings','PUT',{'token':'AAAAAAAA','yardId':'PAT-MOK','signalLabel':'1D','expectedRevision':revision})
    assert code==200,changed
    created=True
    assert changed['revision']==revision+1
    assert any(d['token']=='AAAAAAAA' and d['signalLabel']=='1D' for d in request(read,'/api/v1/equipment')[1]['devices'])
    assert request(admin,'/api/v1/bindings','PUT',{'token':'FFFFFFFF','yardId':'PAT-MOK','signalLabel':'1D','expectedRevision':revision})[0]==409
    assert request(admin,'/api/v1/bindings','PUT',{'token':'UNSEEN99','yardId':'PAT-MOK','signalLabel':'1D','expectedRevision':changed['revision']})[0]==400
    assert request(admin,'/api/v1/bindings','PUT',{'token':'AAAAAAAA','yardId':'INVALID','signalLabel':'1E','expectedRevision':changed['revision']})[0]==400
    code,final=request(superadmin,'/api/v1/bindings','DELETE',{'token':'AAAAAAAA','expectedRevision':changed['revision']})
    assert code==200,final
    created=False
    assert sorted(final['bindings'],key=lambda b:b['token'])==sorted(baseline['bindings'],key=lambda b:b['token'])
    assert final['audit'][0]['role']=='SUPERADMIN' and final['audit'][1]['role']=='ADMINISTRADOR'
finally:
    if created:
        _,latest=request(admin,'/api/v1/identification')
        binding=next((b for b in latest['bindings'] if b['token']=='AAAAAAAA'),None)
        if binding and binding['yardId']=='PAT-MOK' and binding['signalLabel']=='1D':
            code,result=request(superadmin,'/api/v1/bindings','DELETE',{'token':'AAAAAAAA','expectedRevision':latest['revision']})
            assert code==200,result

code,body=request(read,'/api/v1/equipment')
assert code==200 and len(body['devices'])==len(baseline['bindings'])
device=next(d for d in body['devices'] if d['token']=='FFFFFFFF')
assert device['data']['loraAddress']==101
assert set(device['data']['inputs'])=={'8','9','12','13','14','15'}
assert not any(k in device['data'] for k in ('temperature','angles','raw','payload'))
report={'verified_at':datetime.now(timezone.utc).isoformat(),'https_ip_validated':True,
        'unauthenticated_401':True,'bad_password_401':True,'operator_admin_routes_403':True,
        'forged_client_role_403':True,'admin_assignment_persisted':True,'superadmin_unassignment_persisted':True,
        'stale_revision_409':True,'unknown_token_and_location_400':True,'initial_active_bindings_restored':True,
        'audit_actor_roles_verified':True,'catalog_signal_count':27,'ignored_fields_absent':True,
        'registered_devices':len(body['devices']),'last_received_at':device['receivedAt'],'online':device['online']}
Path('/root/cco-mqtt-setup/telemetry/validation-api.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
