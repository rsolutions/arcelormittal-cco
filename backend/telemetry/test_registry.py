"""Real PostgreSQL checks in an explicitly disposable test database only."""
import os
import unittest

import psycopg
from psycopg.rows import dict_row
from auth import AuthError
from migrate_repeater import SQL
from registry import change, bindings

ADMIN = {'username': 'registry-validation', 'role': 'ADMINISTRADOR'}


@unittest.skipUnless(os.environ.get('CCO_TEST_DATABASE', '').startswith('cco_repeater_test_'), 'Isolated test database required')
class RegistryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.conn = psycopg.connect(dbname=os.environ['CCO_TEST_DATABASE'], user='postgres',
                                  host='/var/run/postgresql', autocommit=True, row_factory=dict_row)
        cls.conn.execute('''CREATE SCHEMA telemetry;
          CREATE TABLE telemetry.device_registry(token text PRIMARY KEY,name text NOT NULL,
            yard_id text NOT NULL,signal_label text NOT NULL,enabled boolean NOT NULL DEFAULT true);
          CREATE TABLE telemetry.device_latest(token text PRIMARY KEY);
          CREATE TABLE telemetry.equipment_locations(yard_id text,signal_label text,yard_name text,PRIMARY KEY(yard_id,signal_label));
          CREATE TABLE telemetry.binding_revision(singleton boolean PRIMARY KEY,revision bigint);
          CREATE TABLE telemetry.binding_audit(actor text,role text,action text,token text,before_state jsonb,after_state jsonb);''')
        cls.conn.execute(SQL)

    @classmethod
    def tearDownClass(cls):
        cls.conn.close()

    def setUp(self):
        self.conn.execute('TRUNCATE telemetry.device_registry,telemetry.device_latest,telemetry.equipment_locations,telemetry.binding_revision,telemetry.binding_audit CASCADE')
        self.conn.execute("INSERT INTO telemetry.binding_revision VALUES(true,1)")
        self.conn.execute("INSERT INTO telemetry.equipment_locations VALUES('X','1E','Pátio X'),('X','2E','Pátio X'),('Y','1E','Pátio Y')")
        self.conn.execute("INSERT INTO telemetry.device_latest VALUES('D0000001'),('D0000002'),('D0000003'),('D0000004')")
        self.save('D0000001')

    def revision(self):
        return self.conn.execute('SELECT revision FROM telemetry.binding_revision').fetchone()['revision']

    def save(self, token, **fields):
        body = {'token': token, 'yardId': 'X', 'signalLabel': '1E', 'equipmentRole': 'PRINCIPAL',
                'hasRepeater': False, 'repeaterForToken': None, 'expectedRevision': self.revision(), **fields}
        change(self.conn, ADMIN, body)

    def child(self, token='D0000002', parent='D0000001', **fields):
        self.save(token, equipmentRole='REPETIDORA', repeaterForToken=parent, **fields)

    def get(self, token):
        return self.conn.execute('SELECT * FROM telemetry.device_registry WHERE token=%s', (token,)).fetchone()

    def rejected(self, status, action):
        revision = self.revision()
        with self.assertRaises(AuthError) as result:
            action()
        self.assertTrue(result.exception.status.startswith(str(status)))
        self.assertEqual(self.revision(), revision)

    def test_relation_sets_parent_configuration_and_has_one_principal_and_repeater(self):
        self.child()
        self.assertTrue(self.get('D0000001')['has_repeater'])
        self.assertEqual(self.get('D0000002')['repeater_for_token'], 'D0000001')
        self.assertEqual(len(bindings(self.conn)), 2)

    def test_rejects_self_reference_and_cross_station(self):
        self.rejected(400, lambda: self.child('D0000001'))
        self.rejected(400, lambda: self.child(yardId='Y'))
        self.assertEqual(len(bindings(self.conn)), 1)

    def test_rejects_repeater_chains(self):
        self.child()
        self.rejected(400, lambda: self.child('D0000003', 'D0000002'))

    def test_parent_role_or_configuration_cannot_orphan_children(self):
        self.child()
        self.rejected(409, lambda: self.save('D0000001'))
        self.rejected(409, lambda: self.child('D0000001', 'D0000002'))

    def test_moving_parent_moves_repeater_in_same_transaction(self):
        self.child()
        self.save('D0000001', yardId='Y', hasRepeater=True)
        self.assertEqual(self.get('D0000002')['yard_id'], 'Y')

    def test_replacing_principal_disables_old_pair_without_deleting_data(self):
        self.child()
        self.save('D0000003')
        self.assertFalse(self.get('D0000001')['enabled'])
        self.assertFalse(self.get('D0000002')['enabled'])
        self.assertEqual(self.conn.execute('SELECT count(*) AS n FROM telemetry.device_latest').fetchone()['n'], 4)

    def test_replacing_child_disables_only_previous_child(self):
        self.child()
        self.child('D0000003')
        self.assertFalse(self.get('D0000002')['enabled'])
        self.assertTrue(self.get('D0000001')['enabled'])
        self.assertTrue(self.get('D0000001')['has_repeater'])

    def test_removing_child_restores_no_repeater_rule(self):
        self.child()
        change(self.conn, ADMIN, {'token': 'D0000002', 'expectedRevision': self.revision()}, remove=True)
        self.assertFalse(self.get('D0000001')['has_repeater'])

    def test_removing_parent_disables_both_with_audit(self):
        self.child()
        change(self.conn, ADMIN, {'token': 'D0000001', 'expectedRevision': self.revision()}, remove=True)
        self.assertEqual(bindings(self.conn), [])
        audit = self.conn.execute("SELECT * FROM telemetry.binding_audit WHERE action='UNASSIGN'").fetchone()
        self.assertEqual(len(audit['before_state']['bindings']), 2)
        self.assertEqual(audit['after_state']['bindings'], [])

    def test_moving_child_resets_previous_parent(self):
        self.save('D0000003', signalLabel='2E')
        self.child()
        self.child(parent='D0000003', signalLabel='2E')
        self.assertFalse(self.get('D0000001')['has_repeater'])
        self.assertTrue(self.get('D0000003')['has_repeater'])

    def test_permissions_revision_and_typed_configuration(self):
        self.rejected(400, lambda: self.save('D0000001', hasRepeater='false'))
        self.rejected(409, lambda: self.save('D0000001', expectedRevision=0))
        self.rejected(403, lambda: change(self.conn, {'username': 'viewer', 'role': 'VISUALIZADOR'},
                      {'token': 'D0000001', 'expectedRevision': self.revision()}, remove=True))

    def test_same_board_repeater_setting_preserves_existing_operation(self):
        self.save('D0000001', hasRepeater=True)
        self.assertTrue(self.get('D0000001')['has_repeater'])


if __name__ == '__main__':
    unittest.main()
