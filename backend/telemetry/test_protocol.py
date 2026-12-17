import unittest
from protocol import decode, InvalidFrame, IGNORED_POSITIONS, equipment_indication, resolve_indications

FRAME = 'AAAAAAAA|102|1|1|1|1|1|1|1|1|1|0|1|1|1|0|1|1|1|1|0.5|0.5|0.5|0.5|35.5|35.5|35.5|35.5|1|2|3|27.5|255,1796082468'


class ProtocolTests(unittest.TestCase):
    def test_expected_frame(self):
        data = decode(FRAME.encode())
        self.assertEqual(data['token'], 'AAAAAAAA')
        self.assertEqual(data['loraAddress'], 102)
        self.assertEqual(data['principal']['aspect'], 'AZUL')
        self.assertEqual(data['repeater']['aspect'], 'INDEFINIDO')
        self.assertEqual(data['outputs'], {'1': 1, '2': 1})
        self.assertEqual(data['actuation'], {'effectiveOutput1': 0, 'forcedRed': True, 'aspect': 'VERMELHO'})
        self.assertEqual(data['principal']['requestedAspect'], 'VERMELHO')
        self.assertNotIn('requestedAspect', data['repeater'])
        self.assertEqual(data['analog'], [.5]*4+[35.5]*4)
        self.assertEqual(data['errorCode'], 255)
        self.assertEqual(data['deviceTime'], '2026-11-30T23:47:48+00:00')

    def test_red_rows_are_neither_parsed_nor_projected(self):
        fields = FRAME.split('|')
        for index in IGNORED_POSITIONS:
            fields[index] = 'IGNORAR-NAO-NUMERICO'
        data = decode('|'.join(fields).encode())
        self.assertEqual(data, decode(FRAME.encode()))
        self.assertEqual(set(data['inputs']), {'8','9','10','11','12','13','14','15'})
        self.assertNotIn('temperature', data)
        self.assertNotIn('angles', data)

    def test_no_color_is_invented_for_ambiguous_feedback(self):
        for red, blue, expected in [('1','0','VERMELHO'),('0','1','AZUL'),('0','0','INDEFINIDO'),('1','1','INDEFINIDO')]:
            fields = FRAME.split('|')
            fields[11], fields[12] = red, blue
            self.assertEqual(decode('|'.join(fields).encode())['principal']['aspect'], expected)

    def test_output2_overrides_output1_in_all_four_combinations(self):
        for first, second, effective, aspect in [(0, 0, 0, 'VERMELHO'), (1, 0, 1, 'AZUL'),
                                                  (0, 1, 0, 'VERMELHO'), (1, 1, 0, 'VERMELHO')]:
            with self.subTest(output1=first, output2=second):
                fields = FRAME.split('|')
                fields[10], fields[13] = str(first), str(second)
                data = decode('|'.join(fields).encode())
                self.assertEqual(data['outputs'], {'1': first, '2': second})
                self.assertEqual(data['actuation'], {'effectiveOutput1': effective,
                                                     'forcedRed': bool(second), 'aspect': aspect})
                self.assertEqual(data['principal']['requestedAspect'], aspect)
                # Independent feedback remains available even when it disagrees.
                self.assertEqual(data['principal']['aspect'], 'AZUL')

    def test_output2_release_uses_current_output1_without_latching(self):
        for first, second, expected in [(1, 0, 'AZUL'), (1, 1, 'VERMELHO'),
                                         (0, 1, 'VERMELHO'), (0, 0, 'VERMELHO'), (1, 0, 'AZUL')]:
            fields = FRAME.split('|')
            fields[10], fields[13] = str(first), str(second)
            self.assertEqual(decode('|'.join(fields).encode())['actuation']['aspect'], expected)

    def test_bad_frames(self):
        for payload in [b'AAAA', b'\xff', FRAME.replace('AAAAAAAA','AAAA').encode(),
                        FRAME.replace('255,','256,').encode(),FRAME.replace('0.5','NaN',1).encode(),
                        FRAME.replace('102|','65536|',1).encode(),FRAME.replace('255,','255|').encode()]:
            with self.assertRaises(InvalidFrame):
                decode(payload)

    def test_no_repeater_uses_one_based_positions_12_and_13_independently_of_outputs(self):
        for red, blue, aspect in [(1, 0, 'VERMELHO'), (0, 1, 'AZUL'), (0, 0, 'INDEFINIDO'), (1, 1, 'INDEFINIDO')]:
            for first in (0, 1):
                for second in (0, 1):
                    fields = FRAME.split('|')
                    fields[10], fields[11], fields[12], fields[13] = map(str, (first, red, blue, second))
                    data = decode('|'.join(fields).encode())
                    self.assertEqual(equipment_indication(data, False), {'source': 'INPUTS_8_9', 'aspect': aspect})
                    self.assertEqual(data['outputs'], {'1': first, '2': second})
                    self.assertEqual(equipment_indication(data, True)['aspect'], 'AZUL' if first and not second else 'VERMELHO')

    def test_secondary_red_feedback_restricts_principal_independently_of_input10(self):
        data=decode(FRAME.encode())
        data['inputs'].update({'8':0,'9':1,'10':0})
        principal={'token':'FFFFFFFF','equipmentRole':'PRINCIPAL','yardId':'X','hasRepeater':False,'data':data}
        secondary={'token':'AAAAAAAA','equipmentRole':'DESVIO','yardId':'X','hasRepeater':True,'principalForToken':'FFFFFFFF','data':decode(FRAME.encode())}
        secondary['data']['inputs'].update({'8':0,'9':1,'10':1})
        repeater={'token':'BBBBBBBB','equipmentRole':'REPETIDORA','yardId':'X','hasRepeater':False,'repeaterForToken':'FFFFFFFF','data':None}
        states=resolve_indications([repeater,secondary,principal])
        self.assertEqual(states['AAAAAAAA']['aspect'],'AZUL')
        self.assertEqual(states['FFFFFFFF']['aspect'],'AZUL')
        self.assertEqual(states['BBBBBBBB']['aspect'],'AZUL')
        self.assertEqual(states['BBBBBBBB']['source'],'MIRROR_PRINCIPAL')
        for input10 in (0,1):
            secondary['data']['inputs'].update({'8':1,'9':0,'10':input10})
            states=resolve_indications([principal,secondary,repeater])
            self.assertEqual(states['FFFFFFFF']['aspect'],'VERMELHO')
            self.assertEqual(states['BBBBBBBB']['aspect'],'VERMELHO')
            self.assertEqual(states['FFFFFFFF']['source'],'SECONDARY_SIGNAL_RED')
        secondary['online']=False
        states=resolve_indications([principal,secondary,repeater])
        self.assertEqual(states['FFFFFFFF']['aspect'],'AZUL')
        self.assertEqual(states['BBBBBBBB']['aspect'],'AZUL')
        secondary['online']=True
        secondary['yardId']='Y';secondary['data']['inputs']['10']=1
        self.assertEqual(resolve_indications([principal,secondary])['FFFFFFFF']['aspect'],'AZUL')
        secondary['yardId']='X';secondary['data']['inputs'].update({'8':0,'9':1})
        principal['hasRepeater']=True;principal['data']['outputs']={'1':1,'2':0}
        self.assertEqual(resolve_indications([principal,secondary])['FFFFFFFF']['aspect'],'AZUL')
        principal['data']['outputs']['2']=1
        self.assertEqual(resolve_indications([principal,secondary])['FFFFFFFF']['aspect'],'VERMELHO')

    def test_secondary_fields_14_to_16_are_output2_input10_input11(self):
        fields=FRAME.split('|');fields[13:16]=['0','1','0']
        data=decode('|'.join(fields).encode())
        self.assertEqual(data['outputs']['2'],0)
        self.assertEqual(data['inputs']['10'],1)
        self.assertEqual(data['inputs']['11'],0)

    def test_linked_separate_repeater_uses_yila_feedback_rule_for_principal(self):
        principal={'token':'FFFFFFFF','equipmentRole':'PRINCIPAL','yardId':'PAT-TRO',
                   'hasRepeater':True,'data':decode(FRAME.encode())}
        repeater={'token':'CCCCCCCC','equipmentRole':'REPETIDORA','yardId':'PAT-TRO',
                  'hasRepeater':False,'repeaterForToken':'FFFFFFFF','online':False,'data':None}
        for red,blue,aspect in [(0,1,'AZUL'),(1,0,'VERMELHO'),(0,0,'INDEFINIDO'),(1,1,'INDEFINIDO')]:
            for first in (0,1):
                for second in (0,1):
                    with self.subTest(red=red,blue=blue,output1=first,output2=second):
                        principal['data']['inputs'].update({'8':red,'9':blue})
                        principal['data']['outputs']={'1':first,'2':second}
                        result=resolve_indications([repeater,principal])
                        self.assertEqual(result['FFFFFFFF'],equipment_indication(principal['data'],False))
                        self.assertEqual(result['CCCCCCCC']['aspect'],aspect)
                        self.assertEqual(result['CCCCCCCC']['source'],'MIRROR_PRINCIPAL')
                        self.assertEqual(result['CCCCCCCC']['referenceToken'],'FFFFFFFF')
                        foreign={**repeater,'yardId':'OTHER'}
                        self.assertEqual(resolve_indications([foreign,principal])['FFFFFFFF'],
                                         equipment_indication(principal['data'],True))


if __name__ == '__main__':
    unittest.main()
