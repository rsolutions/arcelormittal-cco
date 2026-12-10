"""Atomic role/physical-signal bindings and principal references within a yard."""
from psycopg.types.json import Jsonb
from auth import AuthError

COLUMNS = '''token,name,yard_id AS "yardId",signal_label AS "signalLabel",
 equipment_role AS "equipmentRole",has_repeater AS "hasRepeater",
 repeater_for_token AS "repeaterForToken",principal_for_token AS "principalForToken",enabled'''


def bindings(conn):
    return conn.execute('SELECT '+COLUMNS+' FROM telemetry.device_registry WHERE enabled ORDER BY name,token').fetchall()


def reset_parent(conn, token):
    if token:
        conn.execute('''UPDATE telemetry.device_registry SET has_repeater=false
          WHERE token=%s AND equipment_role='PRINCIPAL' AND NOT EXISTS
          (SELECT 1 FROM telemetry.device_registry c WHERE c.enabled AND c.repeater_for_token=%s)''', (token, token))


def disable(conn, token):
    conn.execute('''UPDATE telemetry.device_registry SET enabled=false
      WHERE token=%s OR repeater_for_token=%s OR principal_for_token=%s''', (token, token, token))


def change(conn, account, body, remove=False):
    if account['role'] not in ('ADMINISTRADOR', 'SUPERADMIN'):
        raise AuthError('403 Forbidden', 'Seu perfil permite apenas visualização')
    token, revision = body.get('token'), body.get('expectedRevision')
    if not isinstance(token, str) or len(token) != 8 or type(revision) is not int:
        raise AuthError('400 Bad Request', 'Token ou revisão inválidos')
    with conn.transaction():
        current = conn.execute('SELECT revision FROM telemetry.binding_revision WHERE singleton FOR UPDATE').fetchone()['revision']
        if revision != current:
            raise AuthError('409 Conflict', 'O cadastro mudou. Atualize a lista antes de salvar novamente.')
        before = {'bindings': bindings(conn)}
        old = conn.execute('SELECT '+COLUMNS+' FROM telemetry.device_registry WHERE token=%s', (token,)).fetchone()
        old_repeater_parent = old['repeaterForToken'] if old else None
        dependents = conn.execute('''SELECT token,equipment_role FROM telemetry.device_registry
          WHERE enabled AND (repeater_for_token=%s OR principal_for_token=%s)''', (token, token)).fetchall()
        if remove:
            if not old or not old['enabled']:
                raise AuthError('404 Not Found', 'Este equipamento não tem vínculo ativo')
            disable(conn, token)
            reset_parent(conn, old_repeater_parent)
        else:
            role = body.get('equipmentRole', old['equipmentRole'] if old else 'PRINCIPAL')
            has_repeater = body.get('hasRepeater', old['hasRepeater'] if old else False)
            repeater_parent = body.get('repeaterForToken', old_repeater_parent)
            secondary_parent = body.get('principalForToken', old['principalForToken'] if old else None)
            yard, signal = body.get('yardId'), body.get('signalLabel')
            if role not in ('PRINCIPAL', 'DESVIO', 'REPETIDORA') or type(has_repeater) is not bool:
                raise AuthError('400 Bad Request', 'Função ou configuração da repetidora inválida')
            if not isinstance(yard, str) or not isinstance(signal, str):
                raise AuthError('400 Bad Request', 'Selecione estação e sinaleiro')
            if not conn.execute('SELECT 1 FROM telemetry.device_latest WHERE token=%s', (token,)).fetchone():
                raise AuthError('400 Bad Request', 'Token ainda não recebido pelo backend')
            location = conn.execute('''SELECT yard_name FROM telemetry.equipment_locations
              WHERE yard_id=%s AND signal_label=%s''', (yard, signal)).fetchone()
            if not location:
                raise AuthError('400 Bad Request', 'Estação ou sinaleiro não pertence ao mapa')
            if dependents and (role != 'PRINCIPAL' or (old and yard != old['yardId']) or
                               (not has_repeater and any(d['equipment_role'] == 'REPETIDORA' for d in dependents))):
                raise AuthError('409 Conflict', 'Desvincule as placas dependentes antes de alterar esta configuração.')
            if role == 'PRINCIPAL':
                if repeater_parent is not None or secondary_parent is not None:
                    raise AuthError('400 Bad Request', 'Uma Principal não pode depender de outra placa')
            else:
                parent = repeater_parent if role == 'REPETIDORA' else secondary_parent
                if (not isinstance(parent, str) or len(parent) != 8 or parent == token or has_repeater or
                        (role == 'DESVIO' and repeater_parent is not None) or
                        (role == 'REPETIDORA' and secondary_parent is not None)):
                    raise AuthError('400 Bad Request', 'Selecione uma Principal válida e um sinaleiro próprio')
                principal = conn.execute('''SELECT yard_id,signal_label FROM telemetry.device_registry
                  WHERE token=%s AND enabled AND equipment_role='PRINCIPAL' ''', (parent,)).fetchone()
                if not principal or principal['yard_id'] != yard or principal['signal_label'] == signal:
                    raise AuthError('400 Bad Request', 'Use uma Principal do mesmo pátio e um sinaleiro diferente do dela')
            occupied = conn.execute('''SELECT token,repeater_for_token FROM telemetry.device_registry
              WHERE enabled AND yard_id=%s AND signal_label=%s AND token<>%s''', (yard, signal, token)).fetchall()
            for other in occupied:
                disable(conn, other['token'])
                reset_parent(conn, other['repeater_for_token'])
            name = location['yard_name']+' · '+signal+({'REPETIDORA': ' · Repetidora', 'DESVIO': ' · Desvio'}.get(role, ''))
            conn.execute('''INSERT INTO telemetry.device_registry
              (token,name,yard_id,signal_label,enabled,equipment_role,has_repeater,repeater_for_token,principal_for_token)
              VALUES(%s,%s,%s,%s,true,%s,%s,%s,%s) ON CONFLICT(token) DO UPDATE SET name=EXCLUDED.name,
              yard_id=EXCLUDED.yard_id,signal_label=EXCLUDED.signal_label,enabled=true,
              equipment_role=EXCLUDED.equipment_role,has_repeater=EXCLUDED.has_repeater,
              repeater_for_token=EXCLUDED.repeater_for_token,principal_for_token=EXCLUDED.principal_for_token''',
              (token, name, yard, signal, role, has_repeater, repeater_parent, secondary_parent))
            if old_repeater_parent != repeater_parent:
                reset_parent(conn, old_repeater_parent)
            if repeater_parent:
                conn.execute('UPDATE telemetry.device_registry SET has_repeater=true WHERE token=%s', (repeater_parent,))
        conn.execute('''INSERT INTO telemetry.binding_audit(actor,role,action,token,before_state,after_state)
          VALUES(%s,%s,%s,%s,%s,%s)''', (account['username'], account['role'],
          'UNASSIGN' if remove else 'ASSIGN', token, Jsonb(before), Jsonb({'bindings': bindings(conn)})))
        conn.execute('UPDATE telemetry.binding_revision SET revision=revision+1 WHERE singleton')
