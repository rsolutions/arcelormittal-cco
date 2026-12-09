import io
import json
import socket
import struct
import unittest
from contextlib import redirect_stdout

from watch import Stream, Watcher, broker_event, ethernet_tcp, packet_metadata


def text(value):
    value = value.encode()
    return len(value).to_bytes(2, 'big') + value


def frame(first, body):
    size, encoded = len(body), bytearray()
    while True:
        byte, size = size % 128, size // 128
        encoded.append(byte | (128 if size else 0))
        if not size:
            break
    return bytes([first]) + encoded + body


CONNECT = frame(0x10, text('MQTT') + b'\x05\xc2\x00\x78\x00' + text('ctl-100') + text('user') + text('PRIVATE_PASSWORD'))
PUBLISH = frame(0x33, text('cco/testes/device/telemetria') + b'\x00\x07\x00PRIVATE_PAYLOAD')


def tcp_packet(src, dst, sport, dport, sequence, data, flags=0x18):
    tcp = struct.pack('!HHIIBBHHH', sport, dport, sequence, 0, 0x50, flags, 1000, 0, 0) + data
    ip = struct.pack('!BBHHHBBH4s4s', 0x45, 0, 20 + len(tcp), 0, 0, 64, 6, 0,
                     socket.inet_aton(src), socket.inet_aton(dst))
    return b'\x00' * 12 + b'\x08\x00' + ip + tcp


class MonitorTests(unittest.TestCase):
    def test_connect_metadata_never_contains_credentials(self):
        data = packet_metadata(CONNECT)
        self.assertEqual(data['client_id'], 'ctl-100')
        self.assertEqual(data['protocol'], 5)
        self.assertEqual(data['keepalive'], 120)
        self.assertNotIn('PRIVATE_PASSWORD', json.dumps(data))
        self.assertNotIn('user', data)

    def test_publish_metadata_and_negative_ack(self):
        data = packet_metadata(PUBLISH)
        self.assertEqual(data['topic'], 'cco/testes/device/telemetria')
        self.assertEqual(data['qos'], 1)
        self.assertEqual(data['message_id'], 7)
        self.assertTrue(data['retained'])
        self.assertNotIn('PRIVATE_PAYLOAD', json.dumps(data))
        self.assertEqual(packet_metadata(b'\x40\x03\x00\x07\x87')['reason_code'], 0x87)
        self.assertEqual(packet_metadata(b'\x40\x02\x00\x07')['reason_code'], 0)
        self.assertEqual(packet_metadata(b'\xe0\x01\x8e')['reason_code'], 0x8e)

    def test_segmented_tcp_frames_and_multiple_frames(self):
        stream = Stream(100)
        self.assertEqual(stream.feed(100, CONNECT[:8]), [])
        events = stream.feed(108, CONNECT[8:] + b'\xc0\x00' + PUBLISH)
        self.assertEqual([e['event'] for e in events], ['CONNECT', 'PINGREQ', 'PUBLISH'])
        self.assertNotIn('PRIVATE_', json.dumps(events))

    def test_retransmissions_are_not_logged_as_new_publications(self):
        stream = Stream(100)
        self.assertEqual(len(stream.feed(100, PUBLISH)), 1)
        self.assertEqual(stream.feed(100, PUBLISH), [])
        # Partial overlap must keep the correct sequence after trimming.
        stream = Stream(100)
        self.assertEqual(stream.feed(100, PUBLISH[:10]), [])
        self.assertEqual(len(stream.feed(105, PUBLISH[5:])), 1)
        self.assertEqual(stream.feed(100 + len(PUBLISH), b'\xc0\x00')[0]['event'], 'PINGREQ')

    def test_midstream_capture_waits_for_safe_alignment(self):
        stream = Stream()
        self.assertEqual(stream.feed(100, b'PRIVATE_PASSWORD')[0]['event'], 'TCP_DATA_UNALIGNED')
        self.assertEqual(stream.feed(116, b'\xc0\x00')[0]['event'], 'PINGREQ')
        self.assertEqual(stream.feed(118, PUBLISH)[0]['event'], 'PUBLISH')

    def test_ipv4_direction_filter_and_stream_identity(self):
        packet = tcp_packet('1.2.3.4', '187.127.60.38', 45678, 1883, 100, CONNECT)
        parsed = ethernet_tcp(packet)
        self.assertEqual(parsed['peer'], ('1.2.3.4', 45678))
        self.assertEqual(parsed['direction'], 'RECEBIDO')
        self.assertIsNone(ethernet_tcp(tcp_packet('1.2.3.4', '187.127.60.38', 45678, 22, 100, CONNECT)))
        watcher = Watcher()
        out = io.StringIO()
        with redirect_stdout(out):
            watcher.tcp(packet)
            watcher.tcp(tcp_packet('1.2.3.4', '187.127.60.38', 45678, 1883, 100 + len(CONNECT), PUBLISH))
        records = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual([r['client_id'] for r in records], ['ctl-100', 'ctl-100'])
        self.assertNotIn('PRIVATE_', out.getvalue())

    def test_other_listener_is_excluded_from_broker_journal(self):
        watcher = Watcher()
        record = lambda message: {'MESSAGE': message}
        with redirect_stdout(io.StringIO()) as out:
            watcher.broker(record('New connection from 1.2.3.4:45678 on port 8883.'))
            watcher.broker(record("New client connected from 1.2.3.4:45678 as prod (p5, c1, k120, u'user')."))
        self.assertEqual(out.getvalue(), '')
        with redirect_stdout(io.StringIO()) as out:
            watcher.broker(record('New connection from 1.2.3.4:45679 on port 1883.'))
            watcher.broker(record("New client connected from 1.2.3.4:45679 as ctl-100 (p5, c1, k120, u'user')."))
            watcher.broker(record('Client ctl-100 [1.2.3.4:45679] disconnected: session taken over.'))
        self.assertEqual(json.loads(out.getvalue().splitlines()[-1])['reason'], 'session taken over')

    def test_invalid_and_truncated_packets_do_not_expose_contents(self):
        for bad in (b'\xc0\x01X', b'\x10\x02XX', b'\x40\x00', b'\x30\x02\xff\xff'):
            with self.assertRaises(ValueError):
                packet_metadata(bad)
        self.assertIsNone(broker_event('unrelated log text'))
        stream = Stream(100)
        self.assertEqual(stream.feed(100, b'\xc0\x01X')[0]['event'], 'CAPTURE_PARSE_UNCERTAIN')
        self.assertFalse(stream.aligned)
        self.assertEqual(stream.feed(103, b'PRIVATE_PAYLOAD')[0]['event'], 'TCP_DATA_UNALIGNED')


if __name__ == '__main__':
    unittest.main()
