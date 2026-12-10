"""Root-only deployment; generate credentials on the server, never in Git."""
import argparse
import os
from pathlib import Path
import pwd
import shutil
import subprocess


def run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


assert os.geteuid() == 0
os.umask(0o077)
parser = argparse.ArgumentParser()
parser.add_argument('--superadmin-email',required=True)
args = parser.parse_args()
base = Path(__file__).resolve().parent
assert not Path('/opt/cco-telemetry').exists(), 'Review existing deployment before upgrading'
run(['useradd', '--system', '--user-group', '--home-dir', '/var/lib/cco-telemetry',
     '--shell', '/usr/sbin/nologin', 'cco-telemetry'])
account = pwd.getpwnam('cco-telemetry')
target = Path('/opt/cco-telemetry')
target.mkdir(mode=0o755)
target.chmod(0o755)
for name in ('service.py', 'protocol.py', 'auth.py', 'registry.py'):
    shutil.copyfile(base / name, target / name)
    (target / name).chmod(0o644)
config_dir = Path('/etc/cco-telemetry')
config_dir.mkdir(mode=0o750)
os.chown(config_dir, 0, account.pw_gid)
config_dir.chmod(0o750)
sql = '''CREATE ROLE "cco-telemetry" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT CONNECT ON DATABASE cco TO "cco-telemetry";
ALTER ROLE "cco-telemetry" SET statement_timeout='5s';
ALTER ROLE "cco-telemetry" SET lock_timeout='2s';
'''
run(['runuser','-u','postgres','--','psql','-X','-v','ON_ERROR_STOP=1','-d','postgres'], input=sql, text=True)
sql = '''CREATE TABLE telemetry.device_registry (
 token text PRIMARY KEY CHECK(length(token)=8), name text NOT NULL,
 yard_id text NOT NULL, signal_label text NOT NULL, enabled boolean NOT NULL DEFAULT true);
CREATE TABLE telemetry.device_latest (
 token text PRIMARY KEY, received_at timestamptz NOT NULL, ingest_id uuid NOT NULL,
 topic text NOT NULL, qos smallint NOT NULL, retained boolean NOT NULL, data jsonb NOT NULL);
CREATE TABLE telemetry.decode_queue (
 received_at timestamptz NOT NULL, ingest_id uuid NOT NULL, PRIMARY KEY(received_at,ingest_id));
CREATE TABLE telemetry.decode_rejections (
 received_at timestamptz NOT NULL, ingest_id uuid NOT NULL, topic text NOT NULL,
 reason text NOT NULL, PRIMARY KEY(received_at,ingest_id));
ALTER TABLE telemetry.device_registry OWNER TO cco_owner;
ALTER TABLE telemetry.device_latest OWNER TO cco_owner;
ALTER TABLE telemetry.decode_queue OWNER TO cco_owner;
ALTER TABLE telemetry.decode_rejections OWNER TO cco_owner;
GRANT USAGE ON SCHEMA telemetry TO "cco-telemetry";
GRANT SELECT ON telemetry.mqtt_messages,telemetry.device_registry TO "cco-telemetry";
GRANT SELECT,INSERT,UPDATE,DELETE ON telemetry.device_latest,telemetry.decode_queue,
 telemetry.decode_rejections TO "cco-telemetry";
INSERT INTO telemetry.device_registry(token,name,yard_id,signal_label)
 VALUES('FFFFFFFF','MOKRA · 1E — Bakhon','PAT-MOK','1E');
CREATE FUNCTION telemetry.queue_board_decode() RETURNS trigger LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=pg_catalog,telemetry AS $$
 BEGIN
 IF octet_length(NEW.payload)<=4096 AND
   (NEW.topic LIKE 'cco/v1/devices/%/telemetry/%' OR NEW.topic LIKE 'cco/testes/%/telemetria') THEN
   INSERT INTO telemetry.decode_queue(received_at,ingest_id) VALUES(NEW.received_at,NEW.ingest_id)
     ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
 END $$;
ALTER FUNCTION telemetry.queue_board_decode() OWNER TO cco_owner;
REVOKE ALL ON FUNCTION telemetry.queue_board_decode() FROM PUBLIC;
CREATE TRIGGER mqtt_board_decode AFTER INSERT ON telemetry.mqtt_messages
 FOR EACH ROW EXECUTE FUNCTION telemetry.queue_board_decode();
INSERT INTO telemetry.decode_queue SELECT received_at,ingest_id FROM telemetry.mqtt_messages
 WHERE octet_length(payload)<=4096 AND received_at>=now()-interval '12 months' AND
 (topic LIKE 'cco/v1/devices/%/telemetry/%' OR topic LIKE 'cco/testes/%/telemetria')
 ON CONFLICT DO NOTHING;
'''
run(['runuser','-u','postgres','--','psql','-X','-v','ON_ERROR_STOP=1','-d','cco'], input=sql,text=True)
unit = Path('/etc/systemd/system/cco-telemetry.service')
unit.write_text('''[Unit]
Description=CCO board decoder and read-only API
After=network.target postgresql@18-main.service
StartLimitIntervalSec=0

[Service]
User=cco-telemetry
Group=cco-telemetry
UMask=0077
WorkingDirectory=/opt/cco-telemetry
ExecStart=/usr/bin/gunicorn --workers 1 --threads 4 --worker-class gthread --no-control-socket --bind 127.0.0.1:8081 --timeout 30 service:application
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
MemoryMax=256M
CPUQuota=50%
TasksMax=16

[Install]
WantedBy=multi-user.target
''')
unit.chmod(0o644)
site = Path('/etc/nginx/sites-available/cco-telemetry')
site.write_text('''limit_req_zone $binary_remote_addr zone=cco_api:10m rate=10r/s;
server {
 listen 443 ssl;
 server_name 187.127.60.38;
 ssl_certificate /etc/mosquitto/certs/server.crt;
 ssl_certificate_key /etc/mosquitto/certs/server.key;
 ssl_protocols TLSv1.2 TLSv1.3;
 client_max_body_size 1k;
 location ^~ /api/v1/ {
   limit_req zone=cco_api burst=20 nodelay;
   limit_req_status 429;
   proxy_pass http://127.0.0.1:8081;
   proxy_set_header X-Real-IP $remote_addr;
   proxy_set_header X-Forwarded-For $remote_addr;
   proxy_connect_timeout 5s;
   proxy_read_timeout 10s;
 }
 location / { return 404; }
}
''')
site.chmod(0o644)
default = Path('/etc/nginx/sites-enabled/default')
if default.is_symlink():
    default.unlink()
(Path('/etc/nginx/sites-enabled') / 'cco-telemetry').symlink_to(site)
run(['nginx','-t'])
run(['python3',str(base/'migrate_identification.py')])
run(['python3',str(base/'migrate_repeater.py'),'--without-repeater','FFFFFFFF'])
run(['python3',str(base/'migrate_auth.py'),'--email',args.superadmin_email])
hook = Path('/etc/letsencrypt/renewal-hooks/deploy/cco-mqtt')
backup = Path('/root/cco-mqtt-backup/cco-mqtt-before-api-hook')
shutil.copyfile(hook, backup)
backup.chmod(0o600)
with hook.open('a') as stream:
    stream.write('\nif systemctl is-active --quiet nginx; then nginx -t && systemctl reload nginx; fi\n')
run(['systemctl','unmask','nginx.service'])
run(['systemctl','daemon-reload'])
run(['systemctl','enable','--now','cco-telemetry','nginx'])
run(['ufw','allow','443/tcp','comment','CCO read-only HTTPS API'])
print('API deployed. Initial login: /root/cco-mqtt-access/superadmin-login.json')
