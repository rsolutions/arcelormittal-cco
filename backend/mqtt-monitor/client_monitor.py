"""Follow safe metadata from the independent MQTT/1883 monitoring service."""
import argparse
import datetime
import json
import subprocess
import sys
from zoneinfo import ZoneInfo


def format_event(item):
    date = datetime.datetime.fromisoformat(item['timestamp']).astimezone(ZoneInfo('America/Sao_Paulo'))
    fields = [date.strftime('%d/%m/%Y %H:%M:%S'), item['event'], item.get('client_id') or 'ID ainda desconhecido']
    if 'source_ip' in item:
        fields.append(f"{item['source_ip']}:{item['source_port']}")
    for key in ('direction', 'topic', 'packet_bytes', 'tcp_bytes', 'qos', 'retained', 'message_id', 'reason', 'reason_code', 'accepted'):
        if key in item:
            fields.append(f'{key}={item[key]}')
    if item['event'] == 'MONITOR_STATUS':
        fields.append('capture_dropped=' + str(item['packet_capture_dropped']))
    return ' | '.join(fields)


def main():
    parser = argparse.ArgumentParser(description='Conexões e tráfego MQTT/1883, sem senhas ou payloads. Horários de Brasília.')
    parser.add_argument('client_id', nargs='?', help='Filtrar por ID exato, por exemplo ctl-100')
    parser.add_argument('--since', default='30 minutes ago', help='Início da consulta ao histórico do monitor')
    parser.add_argument('--once', action='store_true', help='Mostrar registros existentes e sair')
    args = parser.parse_args()
    print('MQTT 1883 | ' + (args.client_id or 'todos os clientes') + ' | horários de Brasília', flush=True)
    cmd = ['journalctl', '-u', 'cco-mqtt-client-monitor', '--since', args.since, '-o', 'json', '--no-pager']
    if not args.once:
        cmd.append('-f')
    child = subprocess.Popen(cmd, stdout=subprocess.PIPE, text=True, bufsize=1)
    try:
        for line in child.stdout:
            try:
                item = json.loads(json.loads(line).get('MESSAGE', ''))
                if 'event' not in item or 'timestamp' not in item:
                    continue
                if not args.client_id or item.get('client_id') == args.client_id:
                    print(format_event(item), flush=True)
            except (ValueError, TypeError, KeyError):
                continue
        return child.wait()
    except KeyboardInterrupt:
        return 0
    finally:
        child.terminate()
        try:
            child.wait(timeout=3)
        except subprocess.TimeoutExpired:
            child.kill()


if __name__ == '__main__':
    sys.exit(main())
