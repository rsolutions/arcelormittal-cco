"""Add role-checked equipment binding maintenance to an existing deployment."""
import json
import os
from pathlib import Path
import secrets
import subprocess

assert os.geteuid() == 0
os.umask(0o077)
base = Path(__file__).resolve().parent
access = Path('/etc/cco-telemetry/access.json')
config = json.loads(access.read_text())
if 'accounts' not in config:
    config['accounts'] = [{'username':config['username'],'password':config['password'],'role':'OPERADOR'}]
for username, role, filename in [('painel-admin','ADMINISTRADOR','admin-painel.json'),
                                  ('painel-superadmin','SUPERADMIN','superadmin-painel.json')]:
    account = next((a for a in config['accounts'] if a['username']==username), None)
    if account is None:
        account = {'username':username,'role':role,'password':secrets.token_urlsafe(30)}
        config['accounts'].append(account)
    private = Path('/root/cco-mqtt-access') / filename
    private.write_text(json.dumps({'endpoint':config['endpoint'], **account},indent=2)+'\n')
    private.chmod(0o600)
temporary=access.with_suffix('.candidate')
temporary.write_text(json.dumps(config,indent=2)+'\n')
stat=access.stat()
os.chown(temporary,stat.st_uid,stat.st_gid)
temporary.chmod(0o640)
os.replace(temporary,access)
sql='''CREATE TABLE IF NOT EXISTS telemetry.equipment_locations (
 yard_id text NOT NULL, yard_name text NOT NULL, signal_label text NOT NULL,
 signal_id text NOT NULL UNIQUE, PRIMARY KEY(yard_id,signal_label));
CREATE TABLE IF NOT EXISTS telemetry.binding_revision (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), revision bigint NOT NULL DEFAULT 1);
INSERT INTO telemetry.binding_revision(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE UNIQUE INDEX IF NOT EXISTS one_equipment_per_signal ON telemetry.device_registry(yard_id,signal_label) WHERE enabled;
CREATE TABLE IF NOT EXISTS telemetry.binding_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor text NOT NULL, role text NOT NULL, action text NOT NULL, token text NOT NULL,
 before_state jsonb NOT NULL, after_state jsonb NOT NULL);
ALTER TABLE telemetry.equipment_locations OWNER TO cco_owner;
ALTER TABLE telemetry.binding_revision OWNER TO cco_owner;
ALTER TABLE telemetry.binding_audit OWNER TO cco_owner;
GRANT SELECT ON telemetry.equipment_locations TO "cco-telemetry";
GRANT SELECT,UPDATE ON telemetry.binding_revision TO "cco-telemetry";
GRANT SELECT,INSERT,UPDATE ON telemetry.device_registry TO "cco-telemetry";
GRANT SELECT,INSERT ON telemetry.binding_audit TO "cco-telemetry";
GRANT USAGE ON SEQUENCE telemetry.binding_audit_id_seq TO "cco-telemetry";
'''
subprocess.run(['runuser','-u','postgres','--','psql','-X','-v','ON_ERROR_STOP=1','-d','cco'],input=sql,text=True,check=True)
locations=json.loads((base/'locations.json').read_text())
child='''import json,sys,psycopg
with psycopg.connect('dbname=cco user=postgres host=/var/run/postgresql') as c:
 for l in json.load(sys.stdin):
  c.execute('INSERT INTO telemetry.equipment_locations VALUES(%s,%s,%s,%s) ON CONFLICT(yard_id,signal_label) DO UPDATE SET yard_name=EXCLUDED.yard_name,signal_id=EXCLUDED.signal_id',
    (l['yardId'],l['yardName'],l['signalLabel'],l['signalId']))
'''
subprocess.run(['runuser','-u','postgres','--','python3','-c',child],input=json.dumps(locations),text=True,check=True)
site=Path('/etc/nginx/sites-available/cco-telemetry')
site.write_text(site.read_text().replace('location = /api/v1/equipment {','location ^~ /api/v1/ {'))
site.chmod(0o644)
subprocess.run(['nginx','-t'],check=True)
subprocess.run(['systemctl','reload','nginx'],check=True)
print('Identification schema and roles ready; private login files remain under /root/cco-mqtt-access.')
