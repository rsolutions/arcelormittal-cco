"""Create user tables and seed the initial Superadmin exactly once."""
import argparse
from datetime import datetime,timezone
import json
import os
from pathlib import Path
import secrets
import string
import subprocess
import uuid
from argon2 import PasswordHasher

assert os.geteuid()==0
os.umask(0o077)
parser=argparse.ArgumentParser()
parser.add_argument('--email',required=True)
args=parser.parse_args()
address=args.email.strip().lower()
assert '@' in address and len(address)<=254
sql='''CREATE TABLE IF NOT EXISTS telemetry.app_users (
 id uuid PRIMARY KEY,email text NOT NULL UNIQUE CHECK(email=lower(email)),name text NOT NULL,
 role text NOT NULL CHECK(role IN ('VISUALIZADOR','ADMINISTRADOR','SUPERADMIN')),
 enabled boolean NOT NULL DEFAULT true,password_hash text NOT NULL,
 version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),last_login_at timestamptz);
CREATE TABLE IF NOT EXISTS telemetry.app_sessions (
 token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES telemetry.app_users(id) ON DELETE CASCADE,
 user_version integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS app_sessions_user ON telemetry.app_sessions(user_id);
CREATE INDEX IF NOT EXISTS app_sessions_expiry ON telemetry.app_sessions(expires_at);
CREATE TABLE IF NOT EXISTS telemetry.login_throttle (
 key text PRIMARY KEY,failures integer NOT NULL DEFAULT 0,window_started timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS telemetry.user_management_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton));
INSERT INTO telemetry.user_management_state VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS telemetry.user_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,changed_at timestamptz NOT NULL DEFAULT now(),
 actor_id uuid,actor_email text NOT NULL,action text NOT NULL,target_id uuid,details jsonb NOT NULL);
ALTER TABLE telemetry.app_users OWNER TO cco_owner;
ALTER TABLE telemetry.app_sessions OWNER TO cco_owner;
ALTER TABLE telemetry.login_throttle OWNER TO cco_owner;
ALTER TABLE telemetry.user_management_state OWNER TO cco_owner;
ALTER TABLE telemetry.user_audit OWNER TO cco_owner;
GRANT SELECT,INSERT,UPDATE ON telemetry.app_users TO "cco-telemetry";
GRANT SELECT,INSERT,UPDATE,DELETE ON telemetry.app_sessions,telemetry.login_throttle TO "cco-telemetry";
GRANT SELECT,UPDATE ON telemetry.user_management_state TO "cco-telemetry";
GRANT SELECT,INSERT ON telemetry.user_audit TO "cco-telemetry";
GRANT USAGE ON SEQUENCE telemetry.user_audit_id_seq TO "cco-telemetry";
'''
subprocess.run(['runuser','-u','postgres','--','psql','-X','-v','ON_ERROR_STOP=1','-d','cco'],input=sql,text=True,check=True)
secret=''.join(secrets.choice(string.ascii_letters+string.digits+'!@#$%*_-.') for _ in range(20))
encoded=PasswordHasher(time_cost=3,memory_cost=32768,parallelism=1).hash(secret)
child='''import sys,json,psycopg
x=json.load(sys.stdin)
with psycopg.connect('dbname=cco user=postgres host=/var/run/postgresql') as c:
 r=c.execute("INSERT INTO telemetry.app_users(id,email,name,role,password_hash) VALUES(%s,%s,'Superadmin','SUPERADMIN',%s) ON CONFLICT(email) DO NOTHING RETURNING id",(x['id'],x['email'],x['hash'])).fetchone()
 print('created' if r else 'existing')
'''
result=subprocess.run(['runuser','-u','postgres','--','python3','-c',child],
 input=json.dumps({'id':str(uuid.uuid4()),'email':address,'hash':encoded}),text=True,capture_output=True,check=True)
if result.stdout.strip()=='created':
    private=Path('/root/cco-mqtt-access/superadmin-login.json')
    private.write_text(json.dumps({'email':address,'password':secret,'role':'SUPERADMIN',
      'passwordLength':len(secret),'createdAt':datetime.now(timezone.utc).isoformat()},indent=2)+'\n')
    private.chmod(0o600)
    print('Initial Superadmin created. Credential handoff: /root/cco-mqtt-access/superadmin-login.json')
else:
    print('Initial account already exists; password unchanged.')
