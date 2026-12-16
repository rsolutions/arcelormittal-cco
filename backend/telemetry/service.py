"""Durable decode outbox worker and read-only, authenticated WSGI API."""
from datetime import datetime, timezone
import json
import logging
import threading
import time

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from protocol import decode, InvalidFrame, equipment_indication, resolve_indications
import auth
import registry

LOG = logging.getLogger('cco-telemetry')
DSN = 'dbname=cco user=cco-telemetry host=/var/run/postgresql'


def connect():
    return psycopg.connect(DSN, autocommit=True, connect_timeout=5, row_factory=dict_row,
                          application_name='cco-telemetry')


def process_batch(conn):
    with conn.transaction():
        work = conn.execute('''SELECT q.received_at,q.ingest_id,m.topic,m.payload,m.qos,m.retained
          FROM telemetry.decode_queue q LEFT JOIN telemetry.mqtt_messages m
            USING(received_at,ingest_id)
          ORDER BY q.received_at,q.ingest_id LIMIT 100 FOR UPDATE OF q SKIP LOCKED''').fetchall()
        for row in work:
            key = (row['received_at'], row['ingest_id'])
            if row['payload'] is not None:
                try:
                    decoded = decode(bytes(row['payload']))
                except InvalidFrame as error:
                    conn.execute('''INSERT INTO telemetry.decode_rejections(received_at,ingest_id,topic,reason)
                      VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING''', (*key, row['topic'], str(error)))
                else:
                    conn.execute('''INSERT INTO telemetry.device_latest
                      (token,received_at,ingest_id,topic,qos,retained,data)
                      VALUES(%s,%s,%s,%s,%s,%s,%s)
                      ON CONFLICT(token) DO UPDATE SET received_at=EXCLUDED.received_at,
                      ingest_id=EXCLUDED.ingest_id,topic=EXCLUDED.topic,qos=EXCLUDED.qos,
                      retained=EXCLUDED.retained,data=EXCLUDED.data
                      WHERE (EXCLUDED.received_at,EXCLUDED.ingest_id) >
                            (device_latest.received_at,device_latest.ingest_id)''',
                      (decoded['token'], *key, row['topic'], row['qos'], row['retained'], Jsonb(decoded)))
            conn.execute('DELETE FROM telemetry.decode_queue WHERE received_at=%s AND ingest_id=%s', key)
    return len(work)


def worker():
    conn, delay, last_cleanup = None, 1, 0
    while True:
        try:
            if conn is None or conn.closed:
                conn = connect()
            count = process_batch(conn)
            if time.monotonic()-last_cleanup > 3600:
                # Projection follows the existing twelve-month raw-history policy.
                for table in ('device_latest', 'decode_rejections', 'decode_queue'):
                    conn.execute(f"DELETE FROM telemetry.{table} WHERE received_at < now()-interval '12 months'")
                conn.execute('DELETE FROM telemetry.app_sessions WHERE expires_at<=now()')
                conn.execute("DELETE FROM telemetry.login_throttle WHERE window_started<now()-interval '2 days'")
                last_cleanup = time.monotonic()
            delay = 1
            time.sleep(.05 if count == 100 else 2)
        except Exception:
            LOG.exception('Decoding failed; outbox preserved; retry in %ss', delay)
            if conn:
                conn.close()
            conn = None
            time.sleep(delay)
            delay = min(delay*2, 30)


def device_online(received_at, data, now):
    if not received_at or not data:
        return False
    age = (now-received_at).total_seconds()
    source_age = now.timestamp()-data['deviceTimestamp']
    return 0 <= age <= 660 and -60 <= source_age <= 660


def equipment(account):
    with connect() as conn:
        rows = conn.execute('''SELECT r.token,r.name,r.yard_id,r.signal_label,
          r.equipment_role,r.has_repeater,r.repeater_for_token,r.principal_for_token,
          d.received_at,d.topic,d.qos,d.retained,d.data
          FROM telemetry.device_registry r LEFT JOIN telemetry.device_latest d USING(token)
          WHERE r.enabled ORDER BY (r.equipment_role<>'REPETIDORA') DESC,r.token''').fetchall()
        pending = conn.execute('SELECT count(*) AS n FROM telemetry.decode_queue').fetchone()['n']
        rejection = conn.execute('''SELECT received_at,reason FROM telemetry.decode_rejections
          WHERE received_at > now()-interval '1 day' ORDER BY received_at DESC LIMIT 1''').fetchone()
    now = datetime.now(timezone.utc)
    devices = []
    for row in rows:
        age = (now-row['received_at']).total_seconds() if row['received_at'] else None
        online = device_online(row['received_at'], row['data'], now)
        devices.append({'token': row['token'], 'name': row['name'], 'yardId': row['yard_id'],
                        'equipmentRole': row['equipment_role'], 'hasRepeater': row['has_repeater'],
                        'repeaterForToken': row['repeater_for_token'],
                        'principalForToken': row['principal_for_token'],
                        'indication': equipment_indication(row['data'], row['has_repeater']) if row['data'] else None,
                        'signalLabel': row['signal_label'], 'receivedAt': row['received_at'],
                        'topic': row['topic'], 'qos': row['qos'], 'retained': row['retained'],
                        'online': online, 'ageSeconds': round(age, 1) if age is not None else None,
                        'data': row['data']})
    indications=resolve_indications(devices)
    for device in devices:
        device['indication']=indications.get(device['token'])
    return {'version': 1, 'generatedAt': now, 'devices': devices,
            'pendingDecodes': pending, 'latestRejection': rejection,
            'user': {'username':account['username'],'role':account['role']}}


def identification(conn):
    # A consistent revision and dataset prevent editing a mixed snapshot.
    with conn.transaction():
        conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        revision=conn.execute('SELECT revision FROM telemetry.binding_revision WHERE singleton').fetchone()['revision']
        locations=conn.execute('''SELECT yard_id AS "yardId",yard_name AS "yardName",
          signal_label AS "signalLabel",signal_id AS "signalId" FROM telemetry.equipment_locations
          ORDER BY yard_name,signal_label''').fetchall()
        bindings=registry.bindings(conn)
        observed=conn.execute('''SELECT d.token,(d.data->>'loraAddress')::int AS "loraAddress",
          d.received_at AS "receivedAt",d.data->>'deviceTime' AS "deviceTime",d.data,
          COALESCE(r.equipment_role,'PRINCIPAL') AS "equipmentRole",
          COALESCE(r.has_repeater,false) AS "hasRepeater",r.repeater_for_token AS "repeaterForToken",
          r.principal_for_token AS "principalForToken",r.yard_id AS "yardId",r.enabled
          FROM telemetry.device_latest d LEFT JOIN telemetry.device_registry r USING(token)
          ORDER BY d.received_at DESC''').fetchall()
        now = datetime.now(timezone.utc)
        for row in observed:
            row['online'] = device_online(row['receivedAt'], row['data'], now)
        indications=resolve_indications([row for row in observed if row['enabled']])
        for row in observed:
            indication=indications.get(row['token']) or (equipment_indication(row['data'],row['hasRepeater'],row['equipmentRole']) if row['equipmentRole']!='REPETIDORA' else None)
            row['principalAspect']=indication['aspect'] if indication else 'INDEFINIDO'
            row.pop('data');row.pop('enabled');row.pop('yardId');row.pop('online')
        audit=conn.execute('''SELECT id,changed_at AS "changedAt",actor,role,action,token,
          before_state AS "beforeState",after_state AS "afterState"
          FROM telemetry.binding_audit ORDER BY id DESC LIMIT 20''').fetchall()
    return {'revision':revision,'locations':locations,'bindings':bindings,'observedTokens':observed,'audit':audit}


class ApiError(auth.AuthError):
    pass


def change_binding(conn, account, body, remove=False):
    registry.change(conn,account,body,remove)
    return identification(conn)


def read_json(environ):
    if environ.get('CONTENT_TYPE','').split(';')[0]!='application/json':
        raise ApiError('415 Unsupported Media Type','Envie os dados em JSON')
    try:
        size=int(environ.get('CONTENT_LENGTH','0'))
        if not 0<size<=4096: raise ValueError()
        result=json.loads(environ['wsgi.input'].read(size))
        if not isinstance(result,dict): raise ValueError()
        return result
    except (ValueError,UnicodeError):
        raise ApiError('400 Bad Request','Dados inválidos')


def application(environ, start_response):
    headers = [('Content-Type', 'application/json; charset=utf-8'), ('Cache-Control', 'no-store'),
               ('Access-Control-Allow-Origin', '*'), ('Access-Control-Allow-Headers', 'Authorization, Content-Type'),
               ('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS'), ('X-Content-Type-Options', 'nosniff')]
    if environ['REQUEST_METHOD'] == 'OPTIONS':
        start_response('204 No Content', headers)
        return [b'']
    try:
        path,method=environ.get('PATH_INFO'),environ['REQUEST_METHOD']
        ip=environ.get('HTTP_X_REAL_IP',environ.get('REMOTE_ADDR','unknown'))
        if path=='/api/v1/auth/login' and method=='POST':
            with connect() as conn:
                body=auth.login(conn,read_json(environ),ip)
            status='200 OK'
            start_response(status,headers)
            return [json.dumps(body,default=lambda v:v.isoformat(),ensure_ascii=False).encode()]
        with connect() as conn:
            account=auth.authenticate(conn,environ.get('HTTP_AUTHORIZATION',''))
        if not account:
            raise ApiError('401 Unauthorized','Sua sessão expirou. Entre novamente.')
        if path=='/api/v1/auth/me' and method=='GET':
            body={'user':account['public']}
        elif path=='/api/v1/auth/logout' and method=='POST':
            with connect() as conn:
                conn.execute('DELETE FROM telemetry.app_sessions WHERE token_hash=%s',(account['sessionHash'],))
            body={'loggedOut':True}
        elif path=='/api/v1/auth/password' and method=='PUT':
            with connect() as conn:
                body=auth.own_password(conn,account,read_json(environ),ip)
        elif path in ('/api/v1/users','/api/v1/users/reset-password'):
            auth.require_super(account)
            with connect() as conn:
                if path=='/api/v1/users' and method=='GET': body=auth.list_users(conn,account)
                elif path=='/api/v1/users' and method=='POST': body=auth.create_user(conn,account,read_json(environ))
                elif path=='/api/v1/users' and method=='PUT': body=auth.update_user(conn,account,read_json(environ))
                elif path=='/api/v1/users/reset-password' and method=='POST': body=auth.reset_password(conn,account,read_json(environ))
                else: raise ApiError('405 Method Not Allowed','Método não permitido')
        elif path=='/api/v1/equipment' and method=='GET':
            body=equipment(account)
        elif path in ('/api/v1/identification','/api/v1/bindings'):
            if account['role'] not in ('ADMINISTRADOR','SUPERADMIN'):
                raise ApiError('403 Forbidden','Somente Admin e Superadmin podem identificar equipamentos')
            with connect() as conn:
                if path=='/api/v1/identification' and method=='GET':
                    body=identification(conn)
                elif path=='/api/v1/bindings' and method in ('PUT','DELETE'):
                    body=change_binding(conn,account,read_json(environ),remove=method=='DELETE')
                else:
                    raise ApiError('405 Method Not Allowed','Método não permitido')
        elif path=='/api/v1/equipment':
            raise ApiError('405 Method Not Allowed','Consulta somente para leitura')
        else:
            raise ApiError('404 Not Found','Recurso não encontrado')
        status='200 OK'
    except auth.AuthError as error:
        status,body=error.status,{'error':error.message}
    except Exception:
        LOG.exception('API unavailable')
        status, body = '503 Service Unavailable', {'error': 'Dados temporariamente indisponíveis'}
    start_response(status, headers)
    return [json.dumps(body, default=lambda v: v.isoformat(), ensure_ascii=False).encode()]


logging.basicConfig(level=logging.INFO)
threading.Thread(target=worker, daemon=True, name='decode-outbox').start()
