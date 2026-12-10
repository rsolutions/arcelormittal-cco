"""Add principal/repeater configuration without changing raw MQTT history."""
import argparse
import json
import os
import subprocess

SQL = '''ALTER TABLE telemetry.device_registry
 ADD COLUMN IF NOT EXISTS equipment_role text NOT NULL DEFAULT 'PRINCIPAL',
 ADD COLUMN IF NOT EXISTS has_repeater boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS repeater_for_token text,
 ADD COLUMN IF NOT EXISTS principal_for_token text;
DO $$ BEGIN
 ALTER TABLE telemetry.device_registry DROP CONSTRAINT IF EXISTS equipment_repeater_shape;
  ALTER TABLE telemetry.device_registry ADD CONSTRAINT equipment_repeater_shape CHECK (
   (equipment_role='PRINCIPAL' AND repeater_for_token IS NULL AND principal_for_token IS NULL) OR
   (equipment_role='DESVIO' AND repeater_for_token IS NULL AND (principal_for_token IS NULL OR principal_for_token<>token)) OR
   (equipment_role='REPETIDORA' AND repeater_for_token IS NOT NULL AND repeater_for_token<>token AND principal_for_token IS NULL AND NOT has_repeater));
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='telemetry.device_registry'::regclass AND conname='equipment_repeater_parent') THEN
  ALTER TABLE telemetry.device_registry ADD CONSTRAINT equipment_repeater_parent
   FOREIGN KEY(repeater_for_token) REFERENCES telemetry.device_registry(token);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='telemetry.device_registry'::regclass AND conname='equipment_secondary_parent') THEN
  ALTER TABLE telemetry.device_registry ADD CONSTRAINT equipment_secondary_parent
   FOREIGN KEY(principal_for_token) REFERENCES telemetry.device_registry(token);
 END IF;
END $$;
DROP INDEX IF EXISTS telemetry.one_equipment_per_signal;
CREATE UNIQUE INDEX one_equipment_per_signal ON telemetry.device_registry(yard_id,signal_label)
 WHERE enabled;
DROP INDEX IF EXISTS telemetry.one_repeater_per_principal;
CREATE INDEX IF NOT EXISTS repeater_parent_lookup ON telemetry.device_registry(repeater_for_token) WHERE enabled;
CREATE INDEX IF NOT EXISTS secondary_parent_lookup ON telemetry.device_registry(principal_for_token) WHERE enabled;
'''


def main():
    assert os.geteuid() == 0, 'Execute como root'
    parser = argparse.ArgumentParser()
    parser.add_argument('--without-repeater', action='append', default=[])
    args = parser.parse_args()
    subprocess.run(['runuser', '-u', 'postgres', '--', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-1', '-d', 'cco'],
                   input=SQL, text=True, check=True)
    child = '''import json,sys,psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
with psycopg.connect('dbname=cco user=postgres host=/var/run/postgresql',row_factory=dict_row) as c:
 c.execute('SELECT revision FROM telemetry.binding_revision WHERE singleton FOR UPDATE')
 for token in json.load(sys.stdin):
  if not isinstance(token,str) or len(token)!=8:raise ValueError('Token inválido')
  old=c.execute("SELECT * FROM telemetry.device_registry WHERE token=%s AND equipment_role IN ('PRINCIPAL','DESVIO')",(token,)).fetchone()
  if not old:raise ValueError('Placa de referência não cadastrada: '+token)
  if c.execute('SELECT 1 FROM telemetry.device_registry WHERE enabled AND repeater_for_token=%s',(token,)).fetchone():raise ValueError('Remova a repetidora vinculada')
  if old['has_repeater']:
   c.execute('UPDATE telemetry.device_registry SET has_repeater=false WHERE token=%s',(token,))
   new={**old,'has_repeater':False}
   c.execute("INSERT INTO telemetry.binding_audit(actor,role,action,token,before_state,after_state) VALUES('maintenance','SUPERADMIN','ASSIGN',%s,%s,%s)",(token,Jsonb(old),Jsonb(new)))
   c.execute('UPDATE telemetry.binding_revision SET revision=revision+1 WHERE singleton')
'''
    subprocess.run(['runuser', '-u', 'postgres', '--', 'python3', '-c', child],
                   input=json.dumps(args.without_repeater), text=True, check=True)
    print('Principal/repeater schema ready; explicit configurations applied.')


if __name__ == '__main__':
    main()
