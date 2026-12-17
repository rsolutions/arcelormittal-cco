"""Decode only the agreed visible fields. Red rows are deliberately skipped."""
from datetime import datetime, timezone
import math
import re

VERSION = 'cco-board-v1'
INPUT_POSITIONS = {8: 11, 9: 12, 10: 14, 11: 15, 12: 16, 13: 17, 14: 18, 15: 19}
IGNORED_POSITIONS = (*range(2, 10), 28, 29, 30, 31)


class InvalidFrame(ValueError):
    pass


def integer(value, maximum, label):
    if not re.fullmatch(r'[0-9]+', value) or int(value) > maximum:
        raise InvalidFrame(f'{label}: inteiro fora do intervalo 0..{maximum}')
    return int(value)


def bit(value, label):
    if value not in ('0', '1'):
        raise InvalidFrame(f'{label}: esperado 0 ou 1')
    return int(value)


def number(value, label):
    if not re.fullmatch(r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)', value):
        raise InvalidFrame(f'{label}: número decimal inválido')
    result = float(value)
    if not math.isfinite(result):
        raise InvalidFrame(f'{label}: número não finito')
    return result


def pair(red, blue):
    if (red, blue) == (1, 0):
        return 'VERMELHO'
    if (red, blue) == (0, 1):
        return 'AZUL'
    return 'INDEFINIDO'


def signal_actuation(outputs):
    """Output 2 forces Output 1 logically low; retain the original received bits."""
    forced_red = outputs['2'] == 1
    effective = 0 if forced_red else outputs['1']
    return {'effectiveOutput1': effective, 'forcedRed': forced_red,
            'aspect': 'AZUL' if effective else 'VERMELHO'}


def equipment_indication(data, has_repeater, role='PRINCIPAL'):
    """Registry configuration selects the rule; raw received outputs are preserved."""
    if not data:
        return None
    if role == 'DESVIO' or not has_repeater:
        return {'source': 'INPUTS_8_9', 'aspect': pair(data['inputs']['8'], data['inputs']['9'])}
    return {'source': 'OUTPUTS_1_2', 'aspect': signal_actuation(data['outputs'])['aspect']}


def resolve_indications(devices):
    """A connected red siding signal restricts its principal; I10 is diagnostic only."""
    principals = {d['token']: d for d in devices if d['equipmentRole'] == 'PRINCIPAL'}
    # A separately registered Repetidora does not enable the legacy integrated-output rule.
    feedback_principals = {d['repeaterForToken'] for d in devices if d['equipmentRole'] == 'REPETIDORA'
                           and d.get('repeaterForToken') in principals
                           and principals[d['repeaterForToken']].get('yardId') == d.get('yardId')}
    result = {d['token']: equipment_indication(d.get('data'),
              d['hasRepeater'] and d['token'] not in feedback_principals, d['equipmentRole'])
              for d in devices if d['equipmentRole'] != 'REPETIDORA'}
    for token, principal in principals.items():
        blockers = [d['token'] for d in devices if d['equipmentRole'] == 'DESVIO'
                    and d.get('principalForToken') == token and d.get('yardId') == principal.get('yardId')
                    and d.get('online', True) and result.get(d['token'])
                    and result[d['token']]['aspect'] in ('VERMELHO', 'INDEFINIDO')]
        if blockers:
            result[token] = {'source': 'SECONDARY_SIGNAL_RED', 'aspect': 'VERMELHO', 'blockers': sorted(blockers)}
    for device in devices:
        if device['equipmentRole'] != 'REPETIDORA':
            continue
        parent = principals.get(device.get('repeaterForToken'))
        indication = result.get(parent['token']) if parent and parent.get('yardId') == device.get('yardId') else None
        result[device['token']] = ({**indication, 'source': 'MIRROR_PRINCIPAL', 'referenceToken': parent['token']}
                                   if indication else None)
    return result


def decode(payload):
    if len(payload) > 4096:
        raise InvalidFrame('Mensagem maior que 4096 bytes')
    try:
        text = payload.decode('ascii')
    except UnicodeDecodeError as error:
        raise InvalidFrame('Mensagem não é ASCII') from error
    fields = text.strip('\r\n').split('|')
    if len(fields) != 33:
        raise InvalidFrame(f'Protocolo exige 33 campos; recebidos {len(fields)}')
    token = fields[0]
    if len(token) != 8 or any(ord(c) < 33 or ord(c) > 126 or c in '|,' for c in token):
        raise InvalidFrame('Token deve ter 8 caracteres ASCII sem separadores')
    final = fields[32].split(',')
    if len(final) != 2:
        raise InvalidFrame('Último campo exige código de erro,timestamp')
    inputs = {str(i): bit(fields[p], f'Input {i}') for i, p in INPUT_POSITIONS.items()}
    outputs = {'1': bit(fields[10], 'Output 1'), '2': bit(fields[13], 'Output 2')}
    actuation = signal_actuation(outputs)
    epoch = integer(final[1], 253402300799, 'Timestamp')
    return {
        'protocol': VERSION, 'token': token,
        'loraAddress': integer(fields[1], 65535, 'Endereço LoRa'),
        'inputs': inputs, 'outputs': outputs, 'actuation': actuation,
        'analog': [number(fields[20+i], f'Analog Input {i}') for i in range(8)],
        'principal': {
            'aspect': pair(inputs['8'], inputs['9']),
            'red': inputs['8'], 'blue': inputs['9'],
            'requestedAspect': actuation['aspect'],
            'auxiliaryRed': inputs['12'], 'auxiliaryBlue': inputs['13']},
        'repeater': {
            'aspect': pair(inputs['14'], inputs['15']),
            'red': inputs['14'], 'blue': inputs['15']},
        'errorCode': integer(final[0], 255, 'Código de erro'),
        'deviceTimestamp': epoch,
        'deviceTime': datetime.fromtimestamp(epoch, timezone.utc).isoformat(),
    }
