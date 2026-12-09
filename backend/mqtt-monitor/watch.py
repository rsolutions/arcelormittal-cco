"""Passive IPv4 MQTT/1883 diagnostics. Never log credentials or payload contents."""
import collections
import datetime
import json
import os
import re
import selectors
import socket
import struct
import subprocess
import time

PORT = 1883
MAX_FRAME = 1048576
MAX_FLOWS = 256
MAX_BUFFER_TOTAL = 8 * 1048576
NAMES = {1: 'CONNECT', 2: 'CONNACK', 3: 'PUBLISH', 4: 'PUBACK', 5: 'PUBREC',
         6: 'PUBREL', 7: 'PUBCOMP', 8: 'SUBSCRIBE', 9: 'SUBACK',
         10: 'UNSUBSCRIBE', 11: 'UNSUBACK', 12: 'PINGREQ', 13: 'PINGRESP',
         14: 'DISCONNECT', 15: 'AUTH'}


def safe(value, limit=256):
    return ''.join(c if c.isprintable() else '?' for c in str(value))[:limit]


def utc(epoch=None):
    return datetime.datetime.fromtimestamp(epoch if epoch is not None else time.time(),
                                           datetime.timezone.utc).isoformat()


def variable(data, start=0):
    value, scale = 0, 1
    for i in range(start, min(len(data), start + 4)):
        b = data[i]
        value += (b & 127) * scale
        if not b & 128:
            return value, i + 1
        scale *= 128
    return None, None


def utf(data, position):
    if position + 2 > len(data):
        raise ValueError('Truncated string')
    length = int.from_bytes(data[position:position + 2], 'big')
    end = position + 2 + length
    if end > len(data):
        raise ValueError('Truncated string')
    return data[position + 2:end].decode('utf-8', errors='strict'), end


def connect_metadata(body):
    protocol, position = utf(body, 0)
    if protocol != 'MQTT' or position + 4 > len(body):
        raise ValueError('Invalid CONNECT')
    level, flags = body[position], body[position + 1]
    if level not in (4, 5):
        raise ValueError('Unsupported protocol')
    keepalive = int.from_bytes(body[position + 2:position + 4], 'big')
    position += 4
    if level == 5:
        length, end = variable(body, position)
        if end is None:
            raise ValueError('Incomplete properties')
        position = end + length
    client_id, _ = utf(body, position)
    # Deliberately stop here: username, password and Will payload are never read.
    return {'client_id': safe(client_id, 128), 'protocol': level,
            'keepalive': keepalive, 'clean_start': bool(flags & 2)}


def packet_metadata(frame):
    remaining, position = variable(frame, 1)
    if position is None or len(frame) != position + remaining:
        raise ValueError('Incomplete frame')
    kind, flags = frame[0] >> 4, frame[0] & 15
    if kind not in NAMES or (kind != 3 and flags != (2 if kind in (6, 8, 10) else 0)):
        raise ValueError('Invalid flags')
    body = frame[position:]
    item = {'event': NAMES[kind], 'packet_bytes': len(frame)}
    if kind == 1:
        item.update(connect_metadata(body))
    elif kind == 2:
        if len(body) < 2:
            raise ValueError('Truncated CONNACK')
        item.update(reason_code=body[1], accepted=body[1] == 0)
    elif kind == 3:
        topic, end = utf(body, 0)
        qos = (flags >> 1) & 3
        if qos == 3:
            raise ValueError('Invalid QoS')
        item.update(topic=safe(topic), qos=qos, retained=bool(flags & 1), duplicate=bool(flags & 8))
        if qos:
            if end + 2 > len(body):
                raise ValueError('Truncated message ID')
            item['message_id'] = int.from_bytes(body[end:end + 2], 'big')
        # No application payload parsing, copying into logs or persistence.
    elif kind in (4, 5, 6, 7):
        if len(body) < 2:
            raise ValueError('Truncated ACK')
        item.update(message_id=int.from_bytes(body[:2], 'big'),
                    reason_code=body[2] if len(body) > 2 else 0)
    elif kind == 14:
        item['reason_code'] = body[0] if body else 0
    elif kind in (12, 13) and body:
        raise ValueError('Invalid ping')
    return item


class Stream:
    """Bounded TCP reconstruction; gaps lose alignment until a safe boundary."""
    def __init__(self, sequence=None):
        self.next = sequence
        self.buffer = b''
        self.aligned = sequence is not None
        self.updated = time.monotonic()

    def feed(self, sequence, data):
        self.updated = time.monotonic()
        if not data:
            return []
        end_sequence = (sequence + len(data)) % (1 << 32)
        if self.next is not None:
            delta = ((sequence - self.next + (1 << 31)) % (1 << 32)) - (1 << 31)
            if delta < 0:
                if -delta >= len(data):
                    return []
                data = data[-delta:]
            elif delta > 0:
                self.buffer = b''
                self.aligned = False
        self.next = end_sequence
        if not self.aligned:
            if data in (b'\xc0\x00', b'\xd0\x00'):
                self.aligned = True
            elif data[0] == 0x10:
                size, position = variable(data, 1)
                if position is not None and len(data) >= position + size:
                    try:
                        packet_metadata(data[:position + size])
                        self.aligned = True
                    except (ValueError, UnicodeError):
                        pass
            if not self.aligned:
                return [{'event': 'TCP_DATA_UNALIGNED', 'tcp_bytes': len(data)}]
        if len(self.buffer) + len(data) > MAX_FRAME + 5:
            self.buffer = b''
            self.aligned = False
            return [{'event': 'CAPTURE_BUFFER_LIMIT'}]
        self.buffer += data
        items = []
        while self.buffer:
            size, position = variable(self.buffer, 1)
            if position is None:
                if len(self.buffer) >= 5:
                    self.buffer = b''
                    self.aligned = False
                break
            if size > MAX_FRAME or self.buffer[0] >> 4 not in NAMES:
                self.buffer = b''
                self.aligned = False
                break
            end = position + size
            if len(self.buffer) < end:
                break
            try:
                items.append(packet_metadata(self.buffer[:end]))
            except (ValueError, UnicodeError):
                items.append({'event': 'CAPTURE_PARSE_UNCERTAIN'})
                self.buffer = b''
                self.aligned = False
                break
            self.buffer = self.buffer[end:]
        return items


def ethernet_tcp(packet):
    if len(packet) < 14:
        return None
    protocol = int.from_bytes(packet[12:14], 'big')
    offset = 14
    for _ in range(2):
        if protocol not in (0x8100, 0x88a8) or len(packet) < offset + 4:
            break
        protocol = int.from_bytes(packet[offset + 2:offset + 4], 'big')
        offset += 4
    if protocol != 0x0800:
        return None
    ip = packet[offset:]
    if len(ip) < 20 or ip[0] >> 4 != 4 or ip[9] != 6:
        return None
    ihl = (ip[0] & 15) * 4
    total = int.from_bytes(ip[2:4], 'big')
    if ihl < 20 or total > len(ip) or total < ihl + 20 or int.from_bytes(ip[6:8], 'big') & 0x3fff:
        return None
    tcp = ip[ihl:total]
    sport, dport, sequence = struct.unpack('!HHI', tcp[:8])
    header = (tcp[12] >> 4) * 4
    if header < 20 or header > len(tcp) or PORT not in (sport, dport):
        return None
    src, dst = socket.inet_ntoa(ip[12:16]), socket.inet_ntoa(ip[16:20])
    inbound = dport == PORT
    return {'key': (src, sport, dst, dport), 'peer': (src, sport) if inbound else (dst, dport),
            'direction': 'RECEBIDO' if inbound else 'ENVIADO', 'sequence': sequence,
            'flags': tcp[13], 'data': tcp[header:]}


def broker_event(message):
    # Addresses reflect the IPv4 listener configured on this VPS.
    address = r'([0-9.]+):(\d+)'
    m = re.search(r'New client connected from ' + address + r' as (\S+) ', message)
    if m:
        return {'event': 'CLIENT_CONNECTED', 'source_ip': m[1], 'source_port': int(m[2]), 'client_id': safe(m[3], 128)}
    m = re.search(r'New connection from ' + address + r' on port (\d+)\.', message)
    if m:
        return {'event': 'CONNECTION_ATTEMPT', 'source_ip': m[1], 'source_port': int(m[2]), 'broker_port': int(m[3])}
    m = re.search(r'Client (\S+) \[' + address + r'\] disconnected(?:: (.*?))?\.$', message)
    if m:
        return {'event': 'CLIENT_DISCONNECTED', 'client_id': safe(m[1], 128),
                'source_ip': m[2], 'source_port': int(m[3]), 'reason': safe(m[4] or 'normal')}
    return None


class Watcher:
    def __init__(self):
        self.peers = {}
        self.ports = {}
        self.streams = collections.OrderedDict()
        self.counts = collections.Counter()

    def emit(self, item):
        item = {'timestamp': utc(), 'broker_port': PORT, **item}
        print(json.dumps(item, ensure_ascii=True), flush=True)

    def broker(self, record, historical=False):
        event = broker_event(record.get('MESSAGE', ''))
        if not event:
            return
        peer = (event['source_ip'], event['source_port'])
        kind = event['event']
        if kind == 'CONNECTION_ATTEMPT':
            self.ports[peer] = event['broker_port']
            if event['broker_port'] != PORT:
                return
            self.peers.setdefault(peer, {'client_id': None, 'updated': time.monotonic()})
        elif peer not in self.peers or self.ports.get(peer) != PORT:
            return
        if kind == 'CLIENT_CONNECTED':
            self.peers[peer] = {'client_id': event['client_id'], 'updated': time.monotonic()}
        elif kind == 'CLIENT_DISCONNECTED':
            # Keep the identity briefly so late FIN/DISCONNECT packets can be attributed.
            self.peers[peer]['updated'] = time.monotonic() - 850
        if not event.get('client_id') or event['client_id'].startswith('<'):
            event['client_id'] = self.peers[peer].get('client_id')
        if not historical:
            self.emit(event)

    def tcp(self, packet):
        tcp = ethernet_tcp(packet)
        if not tcp:
            return
        key, peer = tcp['key'], tcp['peer']
        self.ports[peer] = PORT
        self.counts['tcp_packets'] += 1
        self.counts['tcp_bytes_' + tcp['direction']] += len(tcp['data'])
        identity = self.peers.setdefault(peer, {'client_id': None, 'updated': time.monotonic()})
        identity['updated'] = time.monotonic()
        if tcp['flags'] & 2:
            self.streams[key] = Stream((tcp['sequence'] + 1) % (1 << 32))
        if tcp['data']:
            stream = self.streams.setdefault(key, Stream())
            self.streams.move_to_end(key)
            sequence = (tcp['sequence'] + (1 if tcp['flags'] & 2 else 0)) % (1 << 32)
            for event in stream.feed(sequence, tcp['data']):
                if event['event'] == 'CONNECT':
                    identity['client_id'] = event['client_id']
                self.counts[tcp['direction'] + '_' + event['event']] += 1
                self.emit({'source_ip': peer[0], 'source_port': peer[1],
                           'client_id': identity['client_id'], 'direction': tcp['direction'], **event})
        while len(self.streams) > MAX_FLOWS:
            self.streams.popitem(last=False)
        if sum(len(v.buffer) for v in self.streams.values()) > MAX_BUFFER_TOTAL:
            self.streams.clear()
            self.emit({'event': 'CAPTURE_BUFFER_LIMIT', 'scope': 'global'})
        if tcp['flags'] & 5:
            self.streams.pop(key, None)

    def cleanup(self):
        now = time.monotonic()
        self.streams = collections.OrderedDict((k, v) for k, v in self.streams.items() if now - v.updated < 900)
        self.peers = {k: v for k, v in self.peers.items() if now - v['updated'] < 900}
        self.ports = {k: v for k, v in self.ports.items() if k in self.peers}

    def run(self):
        # Subscribe before history loading to avoid losing connection identities.
        follower = subprocess.Popen(['journalctl', '-u', 'mosquitto', '-f', '-n', '0', '-o', 'json', '--no-pager'],
                                    stdout=subprocess.PIPE)
        history = subprocess.check_output(['journalctl', '-u', 'mosquitto', '--since', '24 hours ago',
                                           '-n', '20000', '-o', 'json', '--no-pager'], text=True)
        for line in history.splitlines():
            self.broker(json.loads(line), historical=True)
        self.cleanup()
        raw = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(3))
        raw.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 * 1048576)
        raw.setblocking(False)
        select = selectors.DefaultSelector()
        select.register(raw, selectors.EVENT_READ, 'network')
        select.register(follower.stdout, selectors.EVENT_READ, 'journal')
        os.set_blocking(follower.stdout.fileno(), False)
        journal_buffer = b''
        self.emit({'event': 'MONITOR_STARTED', 'known_peers': len(self.peers),
                   'mode': 'passive', 'credentials_logged': False, 'payloads_logged': False})
        last_report = time.monotonic()
        try:
            while True:
                if follower.poll() is not None:
                    raise RuntimeError('Broker journal follower stopped')
                for key, _ in select.select(timeout=1):
                    if key.data == 'journal':
                        chunk = os.read(follower.stdout.fileno(), 65536)
                        journal_buffer += chunk
                        while b'\n' in journal_buffer:
                            line, journal_buffer = journal_buffer.split(b'\n', 1)
                            if line:
                                self.broker(json.loads(line))
                        if len(journal_buffer) > 1048576:
                            raise RuntimeError('Broker journal record too large')
                    else:
                        try:
                            packet, _ = raw.recvfrom(65535)
                        except BlockingIOError:
                            continue
                        self.tcp(packet)
                if time.monotonic() - last_report >= 60:
                    received, dropped = struct.unpack('II', raw.getsockopt(263, 6, 8))
                    self.emit({'event': 'MONITOR_STATUS', 'packet_capture_received': received,
                               'packet_capture_dropped': dropped, 'counters': dict(self.counts)})
                    self.counts.clear()
                    self.cleanup()
                    last_report = time.monotonic()
        finally:
            select.close()
            raw.close()
            follower.terminate()
            try:
                follower.wait(timeout=3)
            except subprocess.TimeoutExpired:
                follower.kill()


if __name__ == '__main__':
    Watcher().run()
