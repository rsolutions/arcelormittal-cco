"""Database-backed users and revocable, hashed, opaque login sessions."""
from datetime import datetime, timedelta, timezone
import hashlib
import re
import secrets
import uuid

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from psycopg.types.json import Jsonb

PH = PasswordHasher(time_cost=3, memory_cost=32768, parallelism=1)
DUMMY_HASH = PH.hash(secrets.token_urlsafe(24))
ROLES = ('VISUALIZADOR', 'ADMINISTRADOR', 'SUPERADMIN')
PUBLIC_COLUMNS = 'id,email,name,role,enabled,version,created_at,last_login_at'


class AuthError(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def password(value):
    if not isinstance(value,str) or not 8 <= len(value) <= 21:
        raise AuthError('400 Bad Request','A senha deve ter entre 8 e 21 caracteres.')
    return value


def email(value):
    if not isinstance(value,str):
        raise AuthError('400 Bad Request','Informe um e-mail válido.')
    result=value.strip().lower()
    if len(result)>254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',result):
        raise AuthError('400 Bad Request','Informe um e-mail válido.')
    return result


def profile(body):
    address=email(body.get('email'))
    name=body.get('name')
    role=body.get('role')
    enabled=body.get('enabled',True)
    if not isinstance(name,str) or not 1<=len(name.strip())<=100:
        raise AuthError('400 Bad Request','Informe um nome de até 100 caracteres.')
    if role not in ROLES or type(enabled) is not bool:
        raise AuthError('400 Bad Request','Papel ou situação inválidos.')
    return address,name.strip(),role,enabled


def public_user(row):
    return {'id':str(row['id']),'email':row['email'],'name':row['name'],'role':row['role'],
            'enabled':row['enabled'],'version':row['version'],'createdAt':row['created_at'],
            'lastLoginAt':row['last_login_at']}


def audit(conn,actor,action,target,details):
    conn.execute('''INSERT INTO telemetry.user_audit(actor_id,actor_email,action,target_id,details)
      VALUES(%s,%s,%s,%s,%s)''',(actor.get('id'),actor['username'],action,target,Jsonb(details)))


def throttle_keys(address,ip):
    return [(hashlib.sha256(('email:'+address).encode()).hexdigest(),8),
            (hashlib.sha256(('ip:'+ip).encode()).hexdigest(),30)]


def check_throttle(conn,keys):
    for key,limit in keys:
        row=conn.execute('''SELECT failures,window_started FROM telemetry.login_throttle
          WHERE key=%s AND window_started>now()-interval '15 minutes' ''',(key,)).fetchone()
        if row and row['failures']>=limit:
            raise AuthError('429 Too Many Requests','Muitas tentativas. Aguarde 15 minutos e tente novamente.')


def failed_attempt(conn,keys):
    for key,_ in keys:
        conn.execute('''INSERT INTO telemetry.login_throttle(key,failures) VALUES(%s,1)
          ON CONFLICT(key) DO UPDATE SET failures=CASE WHEN login_throttle.window_started<now()-interval '15 minutes'
          THEN 1 ELSE login_throttle.failures+1 END,
          window_started=CASE WHEN login_throttle.window_started<now()-interval '15 minutes'
          THEN now() ELSE login_throttle.window_started END''',(key,))


def login(conn,body,ip):
    invalid=AuthError('401 Unauthorized','E-mail ou senha inválidos.')
    try:
        address=email(body.get('email')); secret=password(body.get('password'))
    except AuthError:
        raise invalid
    keys=throttle_keys(address,ip)
    check_throttle(conn,keys)
    row=conn.execute('SELECT * FROM telemetry.app_users WHERE email=%s',(address,)).fetchone()
    try:
        PH.verify(row['password_hash'] if row else DUMMY_HASH,secret)
        valid=bool(row and row['enabled'])
    except VerificationError:
        valid=False
    if not valid:
        failed_attempt(conn,keys)
        raise invalid
    token=secrets.token_urlsafe(32)
    digest=hashlib.sha256(token.encode()).hexdigest()
    with conn.transaction():
        current=conn.execute('SELECT * FROM telemetry.app_users WHERE id=%s FOR UPDATE',(row['id'],)).fetchone()
        if not current['enabled'] or current['password_hash']!=row['password_hash'] or current['version']!=row['version']:
            raise invalid
        expires=datetime.now(timezone.utc)+timedelta(hours=12)
        conn.execute('DELETE FROM telemetry.app_sessions WHERE expires_at<=now()')
        conn.execute('''INSERT INTO telemetry.app_sessions(token_hash,user_id,user_version,expires_at)
          VALUES(%s,%s,%s,%s)''',(digest,current['id'],current['version'],expires))
        conn.execute('UPDATE telemetry.app_users SET last_login_at=now() WHERE id=%s',(current['id'],))
        conn.execute('DELETE FROM telemetry.login_throttle WHERE key=%s',(keys[0][0],))
        result=public_user(current)
    return {'accessToken':token,'expiresAt':expires,'user':result}


def authenticate(conn,header):
    try:
        kind,token=header.split(' ',1)
        if kind.lower()!='bearer' or not re.fullmatch(r'[A-Za-z0-9_-]{43}',token):
            return None
    except ValueError:
        return None
    digest=hashlib.sha256(token.encode()).hexdigest()
    row=conn.execute('''SELECT u.* FROM telemetry.app_sessions s JOIN telemetry.app_users u ON u.id=s.user_id
      WHERE s.token_hash=%s AND s.expires_at>now() AND u.enabled AND u.version=s.user_version''',(digest,)).fetchone()
    if not row:
        return None
    return {'id':str(row['id']),'username':row['email'],'name':row['name'],'role':row['role'],
            'sessionHash':digest,'public':public_user(row)}


def require_super(account):
    if account['role']!='SUPERADMIN':
        raise AuthError('403 Forbidden','Somente o Superadmin pode administrar usuários.')


def current_super(conn,account):
    row=conn.execute('''SELECT 1 FROM telemetry.app_sessions s JOIN telemetry.app_users u ON u.id=s.user_id
      WHERE s.token_hash=%s AND u.id=%s AND s.expires_at>now() AND u.enabled
      AND u.role='SUPERADMIN' AND u.version=s.user_version''',(account['sessionHash'],account['id'])).fetchone()
    if not row:
        raise AuthError('401 Unauthorized','Sua sessão foi encerrada. Entre novamente.')


def list_users(conn,account):
    require_super(account)
    rows=conn.execute('SELECT '+PUBLIC_COLUMNS+' FROM telemetry.app_users ORDER BY name,email').fetchall()
    events=conn.execute('''SELECT id,changed_at AS "changedAt",actor_email AS actor,action,
      target_id AS "targetId",details FROM telemetry.user_audit ORDER BY id DESC LIMIT 30''').fetchall()
    for event in events:
        event['targetId']=str(event['targetId']) if event['targetId'] else None
    return {'users':[public_user(r) for r in rows],'audit':events}


def target_user(conn,body,account):
    try:
        target=uuid.UUID(body.get('id',''))
    except (ValueError,TypeError,AttributeError):
        raise AuthError('400 Bad Request','Usuário inválido.')
    revision=body.get('expectedVersion')
    if type(revision) is not int:
        raise AuthError('400 Bad Request','Revisão inválida.')
    conn.execute('SELECT singleton FROM telemetry.user_management_state FOR UPDATE')
    current_super(conn,account)
    row=conn.execute('SELECT * FROM telemetry.app_users WHERE id=%s FOR UPDATE',(target,)).fetchone()
    if not row:
        raise AuthError('404 Not Found','Usuário não encontrado.')
    if revision!=row['version']:
        raise AuthError('409 Conflict','O usuário foi alterado. Atualize a lista antes de salvar.')
    return row


def create_user(conn,account,body):
    require_super(account)
    address,name,role,enabled=profile(body)
    encoded=PH.hash(password(body.get('password')))
    with conn.transaction():
        conn.execute('SELECT singleton FROM telemetry.user_management_state FOR UPDATE')
        current_super(conn,account)
        row=conn.execute('''INSERT INTO telemetry.app_users(id,email,name,role,enabled,password_hash)
          VALUES(%s,%s,%s,%s,%s,%s) ON CONFLICT(email) DO NOTHING RETURNING *''',
          (uuid.uuid4(),address,name,role,enabled,encoded)).fetchone()
        if not row:
            raise AuthError('409 Conflict','Já existe um usuário com esse e-mail.')
        audit(conn,account,'USER_CREATED',row['id'],{'email':address,'role':role,'enabled':enabled})
    return {'user':public_user(row)}


def update_user(conn,account,body):
    require_super(account)
    address,name,role,enabled=profile(body)
    with conn.transaction():
        old=target_user(conn,body,account)
        if str(old['id'])==account['id'] and not enabled:
            raise AuthError('409 Conflict','Você não pode desativar a própria conta.')
        if old['enabled'] and old['role']=='SUPERADMIN' and (not enabled or role!='SUPERADMIN'):
            count=conn.execute("SELECT count(*) AS n FROM telemetry.app_users WHERE enabled AND role='SUPERADMIN'").fetchone()['n']
            if count<=1:
                raise AuthError('409 Conflict','É necessário manter pelo menos um Superadmin ativo.')
        if conn.execute('SELECT 1 FROM telemetry.app_users WHERE email=%s AND id<>%s',(address,old['id'])).fetchone():
            raise AuthError('409 Conflict','Já existe um usuário com esse e-mail.')
        row=conn.execute('''UPDATE telemetry.app_users SET email=%s,name=%s,role=%s,enabled=%s,
          version=version+1,updated_at=now() WHERE id=%s RETURNING *''',(address,name,role,enabled,old['id'])).fetchone()
        conn.execute('DELETE FROM telemetry.app_sessions WHERE user_id=%s',(old['id'],))
        audit(conn,account,'USER_UPDATED',row['id'],{'email':address,'beforeRole':old['role'],'role':role,'enabled':enabled})
    return {'user':public_user(row),'sessionRevoked':str(row['id'])==account['id']}


def reset_password(conn,account,body):
    require_super(account)
    encoded=PH.hash(password(body.get('password')))
    with conn.transaction():
        old=target_user(conn,body,account)
        if str(old['id'])==account['id']:
            raise AuthError('400 Bad Request','Para alterar sua própria senha, use Minha senha.')
        row=conn.execute('''UPDATE telemetry.app_users SET password_hash=%s,version=version+1,
          updated_at=now() WHERE id=%s RETURNING *''',(encoded,old['id'])).fetchone()
        conn.execute('DELETE FROM telemetry.app_sessions WHERE user_id=%s',(old['id'],))
        audit(conn,account,'PASSWORD_RESET',row['id'],{})
    return {'user':public_user(row)}


def own_password(conn,account,body,ip):
    current=body.get('currentPassword')
    new=password(body.get('password'))
    keys=throttle_keys(account['username'],ip)
    check_throttle(conn,keys)
    row=conn.execute('SELECT * FROM telemetry.app_users WHERE id=%s',(account['id'],)).fetchone()
    try:
        PH.verify(row['password_hash'],current if isinstance(current,str) and len(current)<=21 else '')
    except VerificationError:
        failed_attempt(conn,keys)
        raise AuthError('400 Bad Request','Senha atual incorreta.')
    encoded=PH.hash(new)
    with conn.transaction():
        locked=conn.execute('SELECT version FROM telemetry.app_users WHERE id=%s FOR UPDATE',(account['id'],)).fetchone()
        if locked['version']!=row['version'] or locked['version']!=account['public']['version']:
            raise AuthError('409 Conflict','A conta foi alterada. Entre novamente.')
        conn.execute('''UPDATE telemetry.app_users SET password_hash=%s,version=version+1,
          updated_at=now() WHERE id=%s''',(encoded,account['id']))
        conn.execute('DELETE FROM telemetry.app_sessions WHERE user_id=%s',(account['id'],))
        audit(conn,account,'OWN_PASSWORD_CHANGED',row['id'],{})
    return {'sessionRevoked':True}
