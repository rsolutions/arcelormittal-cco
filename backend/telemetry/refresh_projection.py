"""Re-decode latest snapshots only. Never alter raw messages or receipt timestamps.

Run as the cco-telemetry OS user after installing the updated protocol.py.
Each batch locks its snapshots so a concurrent incoming message cannot be replaced
by an older projection. Re-running this command is safe.
"""
import json

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from protocol import decode


def refresh():
    cursor, scanned, updated = '', 0, 0
    with psycopg.connect('dbname=cco user=cco-telemetry host=/var/run/postgresql',
                         autocommit=True, connect_timeout=5, row_factory=dict_row,
                         application_name='cco-refresh-projection') as conn:
        while True:
            with conn.transaction():
                rows = conn.execute('''SELECT d.token,d.data,m.payload
                  FROM telemetry.device_latest d JOIN telemetry.mqtt_messages m
                    USING(received_at,ingest_id)
                  WHERE d.token>%s ORDER BY d.token LIMIT 100 FOR UPDATE OF d''',
                  (cursor,)).fetchall()
                for row in rows:
                    decoded = decode(bytes(row['payload']))
                    if decoded['token'] != row['token']:
                        raise ValueError('Token divergente; projeção preservada')
                    if decoded != row['data']:
                        conn.execute('UPDATE telemetry.device_latest SET data=%s WHERE token=%s',
                                     (Jsonb(decoded), row['token']))
                        updated += 1
                    scanned += 1
            if not rows:
                break
            cursor = rows[-1]['token']
    return {'scanned': scanned, 'updated': updated}


if __name__ == '__main__':
    print(json.dumps(refresh()))
