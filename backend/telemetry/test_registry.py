"""Real PostgreSQL binding validation in an explicitly isolated database."""
import os
import unittest
import psycopg
from psycopg.rows import dict_row
from auth import AuthError
from migrate_repeater import SQL
from registry import change, bindings
ADMIN={'username':'registry-validation','role':'ADMINISTRADOR'}

@unittest.skipUnless(os.environ.get('CCO_TEST_DATABASE','').startswith('cco_repeater_test_'),'Isolated database required')
class RegistryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.conn=psycopg.connect(dbname=os.environ['CCO_TEST_DATABASE'],user='postgres',host='/var/run/postgresql',autocommit=True,row_factory=dict_row)
        cls.conn.execute('''CREATE SCHEMA telemetry;
          CREATE TABLE telemetry.device_registry(token text PRIMARY KEY,name text NOT NULL,yard_id text NOT NULL,signal_label text NOT NULL,enabled boolean NOT NULL DEFAULT true);
          CREATE TABLE telemetry.device_latest(token text PRIMARY KEY);
          CREATE TABLE telemetry.equipment_locations(yard_id text,signal_label text,yard_name text,PRIMARY KEY(yard_id,signal_label));
          CREATE TABLE telemetry.binding_revision(singleton boolean PRIMARY KEY,revision bigint);
          CREATE TABLE telemetry.binding_audit(actor text,role text,action text,token text,before_state jsonb,after_state jsonb);''')
        cls.conn.execute(SQL)
    @classmethod
    def tearDownClass(cls):cls.conn.close()
    def setUp(self):
        self.conn.execute('TRUNCATE telemetry.device_registry,telemetry.device_latest,telemetry.equipment_locations,telemetry.binding_revision,telemetry.binding_audit CASCADE')
        self.conn.execute('INSERT INTO telemetry.binding_revision VALUES(true,1)')
        self.conn.execute("INSERT INTO telemetry.equipment_locations VALUES('X','1E','X'),('X','2E','X'),('X','3E','X'),('X','1D','X'),('Y','1E','Y'),('Y','2E','Y')")
        self.conn.execute("INSERT INTO telemetry.device_latest VALUES('D0000001'),('D0000002'),('D0000003'),('D0000004')")
        self.save('D0000001')
    def revision(self):return self.conn.execute('SELECT revision FROM telemetry.binding_revision').fetchone()['revision']
    def save(self,token,**fields):
        change(self.conn,ADMIN,{'token':token,'yardId':'X','signalLabel':'1E','equipmentRole':'PRINCIPAL','hasRepeater':False,'repeaterForToken':None,'principalForToken':None,'expectedRevision':self.revision(),**fields})
    def child(self,token='D0000002',parent='D0000001',**fields):
        self.save(token,equipmentRole='REPETIDORA',repeaterForToken=parent,**{'signalLabel':'2E',**fields})
    def secondary(self,token='D0000003',parent='D0000001',**fields):
        self.save(token,equipmentRole='DESVIO',principalForToken=parent,**{'signalLabel':'3E',**fields})
    def get(self,token):return self.conn.execute('SELECT * FROM telemetry.device_registry WHERE token=%s',(token,)).fetchone()
    def reject(self,status,action):
        before=self.revision()
        with self.assertRaises(AuthError) as error:action()
        self.assertTrue(error.exception.status.startswith(str(status)))
        self.assertEqual(before,self.revision())
    def test_repeater_has_own_signal_and_parent(self):
        self.child();self.assertTrue(self.get('D0000001')['has_repeater']);self.assertEqual(self.get('D0000002')['signal_label'],'2E')
    def test_secondary_has_own_signal_and_parent(self):
        self.secondary();self.assertFalse(self.get('D0000001')['has_repeater']);self.assertEqual(self.get('D0000003')['principal_for_token'],'D0000001')
    def test_reject_self_and_cross_station(self):
        self.reject(400,lambda:self.child('D0000001'));self.reject(400,lambda:self.secondary(yardId='Y',signalLabel='2E'))
    def test_reference_must_be_principal(self):
        self.secondary();self.reject(400,lambda:self.child(parent='D0000003'))
    def test_reject_same_signal_as_parent(self):
        self.reject(400,lambda:self.child(signalLabel='1E'));self.reject(400,lambda:self.secondary(signalLabel='1E'))
    def test_child_requires_explicit_principal(self):
        self.reject(400,lambda:self.save('D0000002',equipmentRole='DESVIO',signalLabel='2E'))
    def test_parent_role_cannot_orphan_children(self):
        self.child();self.reject(409,lambda:self.secondary('D0000001','D0000002'))
    def test_parent_cannot_unmark_linked_repeaters(self):
        self.child();self.reject(409,lambda:self.save('D0000001'))
    def test_parent_can_move_own_signal_without_moving_children(self):
        self.child();self.save('D0000001',signalLabel='1D',hasRepeater=True);self.assertEqual(self.get('D0000002')['signal_label'],'2E')
    def test_parent_cannot_move_yard_with_dependents(self):
        self.child();self.reject(409,lambda:self.save('D0000001',yardId='Y',hasRepeater=True))
    def test_replace_principal_disables_dependents_without_deleting_data(self):
        self.child();self.secondary();self.save('D0000004');self.assertFalse(self.get('D0000002')['enabled']);self.assertFalse(self.get('D0000003')['enabled']);self.assertEqual(self.conn.execute('SELECT count(*) AS n FROM telemetry.device_latest').fetchone()['n'],4)
    def test_own_signal_is_unique_across_all_roles(self):
        self.child();self.secondary(signalLabel='2E');self.assertFalse(self.get('D0000002')['enabled']);self.assertEqual(self.get('D0000003')['signal_label'],'2E')
    def test_multiple_repeaters_are_allowed_on_different_signals(self):
        self.child();self.child('D0000003',signalLabel='3E');self.assertEqual(len(bindings(self.conn)),3)
    def test_removing_last_repeater_resets_flag(self):
        self.child();change(self.conn,ADMIN,{'token':'D0000002','expectedRevision':self.revision()},True);self.assertFalse(self.get('D0000001')['has_repeater'])
    def test_removing_one_of_multiple_repeaters_keeps_flag(self):
        self.child();self.child('D0000003',signalLabel='3E');change(self.conn,ADMIN,{'token':'D0000002','expectedRevision':self.revision()},True);self.assertTrue(self.get('D0000001')['has_repeater'])
    def test_removing_principal_has_audited_cascade(self):
        self.child();self.secondary();change(self.conn,ADMIN,{'token':'D0000001','expectedRevision':self.revision()},True)
        self.assertEqual(bindings(self.conn),[]);a=self.conn.execute("SELECT * FROM telemetry.binding_audit WHERE action='UNASSIGN'").fetchone();self.assertEqual(len(a['before_state']['bindings']),3)
    def test_reference_change_resets_old_repeater_flag(self):
        self.save('D0000003',signalLabel='3E');self.child();self.child(parent='D0000003');self.assertFalse(self.get('D0000001')['has_repeater']);self.assertTrue(self.get('D0000003')['has_repeater'])
    def test_permissions_revision_and_type(self):
        self.reject(400,lambda:self.save('D0000001',hasRepeater='false'));self.reject(409,lambda:self.save('D0000001',expectedRevision=0));self.reject(403,lambda:change(self.conn,{'username':'viewer','role':'VISUALIZADOR'},{'token':'D0000001','expectedRevision':self.revision()},True))
    def test_migration_is_idempotent(self):
        self.child();self.secondary();self.conn.execute(SQL);self.assertEqual(len(bindings(self.conn)),3)

if __name__=='__main__':unittest.main()
