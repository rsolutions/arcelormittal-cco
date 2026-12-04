"""Live authorization tests. Temporary accounts are deactivated and listed for root cleanup."""
import base64
from datetime import datetime,timezone
import json
from pathlib import Path
import secrets
import time
import urllib.request
import urllib.error

BASE='https://187.127.60.38/api/v1/'
initial=json.loads(Path('/root/cco-mqtt-access/superadmin-login.json').read_text())
assert 8<=len(initial['password'])<=21
created=[]
report={'verified_at':datetime.now(timezone.utc).isoformat(),'checks':{}}
state=Path('/root/cco-mqtt-setup/telemetry/validation-users-state.json')


def save():
    state.write_text(json.dumps({'ids':created,**report},indent=2)+'\n')


def req(route,method='GET',body=None,token=None,legacy=False):
    time.sleep(.14)  # Stay below the public gateway's rate limit.
    headers={'Origin':'https://validation.lovable.app'}
    if token: headers['Authorization']=('Basic ' if legacy else 'Bearer ')+token
    if body is not None: headers['Content-Type']='application/json'
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE+route,headers=headers,method=method,
            data=json.dumps(body).encode() if body is not None else None),timeout=15) as r:
            return r.status,json.loads(r.read())
    except urllib.error.HTTPError as error:
        raw=error.read()
        try: data=json.loads(raw)
        except ValueError: data={'error':'HTTP '+str(error.code)}
        return error.code,data


def sign(address,secret):
    code,data=req('auth/login','POST',{'email':address,'password':secret})
    assert code==200,(code,data)
    return data


def record(name):
    report['checks'][name]=True; save(); print(name,flush=True)


super_login=sign(initial['email'].upper(),initial['password'])
super_token=super_login['accessToken']
assert super_login['user']['role']=='SUPERADMIN'
assert req('equipment')[0]==401
assert req('users')[0]==401
old=json.loads(Path('/root/cco-mqtt-access/superadmin-painel.json').read_text())
assert req('equipment',token=base64.b64encode((old['username']+':'+old['password']).encode()).decode(),legacy=True)[0]==401
record('individual_login_required_legacy_basic_revoked')
code,directory=req('users',token=super_token); assert code==200
own=next(u for u in directory['users'] if u['id']==super_login['user']['id'])
assert not any('password' in k for u in directory['users'] for k in u)
assert req('users','PUT',{**own,'role':'VISUALIZADOR','expectedVersion':own['version']},super_token)[0]==409
assert req('users','PUT',{**own,'enabled':False,'expectedVersion':own['version']},super_token)[0]==409
record('last_superadmin_and_self_deactivation_protected')

run=secrets.token_hex(4)
short='A1b2C3d4'; long='A1b2C3d4E5f6G7h8I9j0K'; reset='Z9y8X7w6'
assert len(short)==8 and len(long)==21
viewer_email=f'cco-validation-{run}-viewer@example.invalid'
admin_email=f'cco-validation-{run}-admin@example.invalid'
for bad in ('x'*7,'x'*22):
    assert req('users','POST',{'name':'[Teste] policy','email':viewer_email,'role':'VISUALIZADOR','enabled':True,'password':bad},super_token)[0]==400
code,viewer=req('users','POST',{'name':'[Teste] Visualização','email':viewer_email,'role':'VISUALIZADOR','enabled':True,'password':short},super_token)
assert code==200,viewer
viewer=viewer['user']; created.append(viewer['id']); save()
code,admin=req('users','POST',{'name':'[Teste] Admin','email':admin_email,'role':'ADMINISTRADOR','enabled':True,'password':long},super_token)
assert code==200,admin
admin=admin['user']; created.append(admin['id']); save()
record('password_min8_max21_enforced_and_users_created')
vtoken=sign(viewer_email,short)['accessToken']; atoken=sign(admin_email,long)['accessToken']
assert req('equipment',token=vtoken)[0]==200
assert req('identification',token=vtoken)[0]==403
assert req('users',token=vtoken)[0]==403
assert req('identification',token=atoken)[0]==200
assert req('users',token=atoken)[0]==403
assert req('users','POST',{'role':'SUPERADMIN'},atoken)[0]==403
record('view_admin_superadmin_permissions_verified_on_server')
code,result=req('users','PUT',{**viewer,'role':'ADMINISTRADOR','expectedVersion':viewer['version']},super_token)
assert code==200,result
viewer=result['user']
assert req('auth/me',token=vtoken)[0]==401
vtoken=sign(viewer_email,short)['accessToken']
assert req('identification',token=vtoken)[0]==200
assert req('users','PUT',{**viewer,'expectedVersion':viewer['version']-1},super_token)[0]==409
record('role_change_revokes_sessions_and_stale_edit_rejected')
code,result=req('users/reset-password','POST',{'id':viewer['id'],'expectedVersion':viewer['version'],'password':reset},super_token)
assert code==200,result
viewer=result['user']
assert req('auth/me',token=vtoken)[0]==401
assert req('auth/login','POST',{'email':viewer_email,'password':short})[0]==401
vtoken=sign(viewer_email,reset)['accessToken']
record('password_reset_invalidates_old_password_and_all_sessions')
assert req('auth/password','PUT',{'currentPassword':reset,'password':long},vtoken)[0]==200
assert req('auth/me',token=vtoken)[0]==401
vlogin=sign(viewer_email,long); vtoken=vlogin['accessToken']; viewer=vlogin['user']
record('own_password_change_requires_current_password_and_revokes_session')
code,result=req('users','PUT',{**viewer,'enabled':False,'expectedVersion':viewer['version']},super_token)
assert code==200,result
viewer=result['user']
assert req('auth/me',token=vtoken)[0]==401
assert req('auth/login','POST',{'email':viewer_email,'password':long})[0]==401
code,result=req('users','PUT',{**viewer,'enabled':True,'expectedVersion':viewer['version']},super_token)
assert code==200,result
vtoken=sign(viewer_email,long)['accessToken']
assert req('auth/logout','POST',{},vtoken)[0]==200
assert req('auth/me',token=vtoken)[0]==401
record('disable_reactivate_and_logout_revoke_access')
for i in range(8):
    assert req('auth/login','POST',{'email':f'cco-validation-{run}-absent@example.invalid','password':short})[0]==401
assert req('auth/login','POST',{'email':f'cco-validation-{run}-absent@example.invalid','password':short})[0]==429
record('brute_force_throttling_verified')
for target in created:
    code,d=req('users',token=super_token); assert code==200
    u=next(u for u in d['users'] if u['id']==target)
    code,r=req('users','PUT',{**u,'enabled':False,'expectedVersion':u['version']},super_token); assert code==200,r
req('auth/logout','POST',{},super_token)
report['passed']=True; save()
Path('/root/cco-mqtt-setup/telemetry/validation-users.json').write_text(json.dumps(report,indent=2)+'\n')
print('ALL_USER_AUTHORIZATION_CHECKS_PASSED')
