# Monitor de clientes e tráfego MQTT/1883

Serviço independente do Mosquitto e do armazenamento de telemetria. Observa passivamente a porta IPv4 1883 e correlaciona os pacotes com os registros do broker. Não abre conexão com os IDs das placas, não envia comandos e não altera autenticação, ACLs, tópicos ou configurações do broker.

## Acesso por SSH

```sh
# Todos os clientes e tentativas, acompanhando ao vivo
cco-mqtt-client-monitor

# Um identificador específico, acompanhando ao vivo
cco-mqtt-client-monitor ctl-100

# Consultar o histórico já registrado e sair
cco-mqtt-client-monitor ctl-100 --since today --once

systemctl status cco-mqtt-client-monitor --no-pager
journalctl -u cco-mqtt-client-monitor -f
```

O comando mostra horários de Brasília. Os eventos estruturados no journal têm data UTC. O histórico começa na instalação do serviço; os registros anteriores do Mosquitto são lidos para identificar as conexões existentes, sem serem reapresentados como tráfego novo. A retenção e a rotação seguem o journal já configurado na VPS.

O comando anterior `cco-mqtt-monitor` continua apresentando os **payloads completos** dos tópicos `cco/testes/#`. O novo monitor apresenta metadados por conexão, sem usuário, senha ou conteúdo das mensagens.

## Eventos e interpretação

| Evento | Significado |
|---|---|
| CONNECTION_ATTEMPT | Conexão TCP recebida em 1883; ainda não confirma autenticação |
| CONNECT / CLIENT_CONNECTED | Tentativa MQTT identificada / aceitação confirmada pelo broker |
| CONNACK | `accepted=true` e `reason_code=0` indicam conexão aceita |
| PINGREQ / PINGRESP | Manutenção da conexão; não são telemetria |
| PUBLISH | Publicação: direção, client_id, IP/porta, tópico, tamanho do pacote, QoS e message_id |
| PUBACK | Confirmação de publicação QoS 1; correlacionar message_id e verificar reason_code |
| DISCONNECT / CLIENT_DISCONNECTED | Encerramento; `reason_code=142` ou `session taken over` indica substituição por outra conexão com o mesmo ID |
| TCP_DATA_UNALIGNED | Captura começou no meio de um fluxo; a identificação dos pacotes aguarda um limite seguro |
| MONITOR_STATUS | Estatísticas a cada minuto; perdas de captura são informadas em packet_capture_dropped |

O tamanho registrado é o pacote MQTT completo, incluindo seus cabeçalhos. Um PUBLISH recebido pelo broker não comprova, por si só, aceitação/autorização nem gravação no banco. Conferir os serviços de armazenamento e, em QoS 1, o PUBACK correspondente. Senhas, Will e payloads de aplicação nunca são incluídos nos registros desse monitor. Não são gerados arquivos de captura de rede.

**QoS atual da VPS (09/12/2026):** os listeners 1883 e 8883 usam `max_qos 0`, conforme solicitado. A placa deve publicar com QoS 0; o broker não converte publicações QoS 1/2 para QoS 0 e desconecta clientes que excedem esse limite. MQTT 5 informa `MaximumQoS=0` no CONNACK. Publicações QoS 0 não geram PUBACK nem confirmação MQTT de entrega; verificar sua chegada no monitor de payloads e no armazenamento. O comando `cco-mqtt-monitor` usa QoS 0, e os consumidores recebem mensagens nesse nível. A política pode ser validada com `mosquitto -c /etc/mosquitto/mosquitto.conf --test-config`; alterar `max_qos` exige reiniciar o broker.

Uma substituição de sessão também pode acontecer após perda silenciosa de rede, quando o cliente reconecta antes de o broker expirar a conexão anterior. O evento sozinho não distingue essa situação de duas placas ou duas instâncias MQTT usando o mesmo ID. Confirmar com logs de inicialização, Wi-Fi, instância MQTT e publicação do firmware.

## Instalação e limites

Na VPS Linux com Mosquitto/systemd, enviar esta pasta e executar `python3 install.py` como root. O instalador é repetível e reinicia somente o monitor. O serviço inicia com a VPS e roda como usuário `cco-mqtt-monitor`, com somente CAP_NET_RAW e acesso de leitura ao journal. Não necessita de senhas MQTT nem de acesso ao banco.

Limites: CPU 10%, memória 96 MiB, reconstrução TCP limitada a 256 fluxos/8 MiB totais, descarte de fluxos inativos e rate limit de logs. O monitor atende os listeners IPv4/1883 atualmente configurados. Pacotes fora de ordem, fragmentação IP, perda de captura ou início no meio de uma sessão podem impedir a classificação de um trecho; esses registros não devem ser usados para afirmar ausência absoluta de tráfego.

Validação do decodificador, remontagem TCP, exclusão de outra porta e proteção dos dados: `python3 -m unittest discover -s . -p test_watch.py`.
