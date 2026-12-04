import unittest
from protocol import decode, InvalidFrame, IGNORED_POSITIONS

FRAME = 'AAAAAAAA|102|1|1|1|1|1|1|1|1|1|0|1|1|1|0|1|1|1|1|0.5|0.5|0.5|0.5|35.5|35.5|35.5|35.5|1|2|3|27.5|255,1796082468'


class ProtocolTests(unittest.TestCase):
    def test_expected_frame(self):
        data = decode(FRAME.encode())
        self.assertEqual(data['token'], 'AAAAAAAA')
        self.assertEqual(data['loraAddress'], 102)
        self.assertEqual(data['principal']['aspect'], 'AZUL')
        self.assertEqual(data['repeater']['aspect'], 'INDEFINIDO')
        self.assertEqual(data['outputs'], {'1': 1, '2': 1})
        self.assertEqual(data['analog'], [.5]*4+[35.5]*4)
        self.assertEqual(data['errorCode'], 255)
        self.assertEqual(data['deviceTime'], '2026-11-30T23:47:48+00:00')

    def test_red_rows_are_neither_parsed_nor_projected(self):
        fields = FRAME.split('|')
        for index in IGNORED_POSITIONS:
            fields[index] = 'IGNORAR-NAO-NUMERICO'
        data = decode('|'.join(fields).encode())
        self.assertEqual(data, decode(FRAME.encode()))
        self.assertEqual(set(data['inputs']), {'8','9','12','13','14','15'})
        self.assertNotIn('temperature', data)
        self.assertNotIn('angles', data)

    def test_no_color_is_invented_for_ambiguous_feedback(self):
        for red, blue, expected in [('1','0','VERMELHO'),('0','1','AZUL'),('0','0','INDEFINIDO'),('1','1','INDEFINIDO')]:
            fields = FRAME.split('|')
            fields[11], fields[12] = red, blue
            self.assertEqual(decode('|'.join(fields).encode())['principal']['aspect'], expected)

    def test_bad_frames(self):
        for payload in [b'AAAA', b'\xff', FRAME.replace('AAAAAAAA','AAAA').encode(),
                        FRAME.replace('255,','256,').encode(),FRAME.replace('0.5','NaN',1).encode(),
                        FRAME.replace('102|','65536|',1).encode(),FRAME.replace('255,','255|').encode()]:
            with self.assertRaises(InvalidFrame):
                decode(payload)


if __name__ == '__main__':
    unittest.main()
