# Telemetria e identificação dos equipamentos

Implantação na VPS `187.127.60.38` em 04/12/2026. O frontend continua conectado ao GitHub/Lovable.

## Uso no painel

1. Entre na tela de login com sua conta individual.
2. Use um usuário com papel **Admin** ou **Superadmin**.
3. Abra **Identificar equipamentos**. O botão aparece somente após autenticação com um desses perfis.
4. Selecione um token já recebido; a lista informa o endereço LoRa e o último recebimento.
5. Escolha **Estação / pátio** e **Sinaleiro** e clique em **Salvar vínculo**.
6. Use **Ver no mapa** ou clique no sinal para consultar os dados da controladora vinculada.

O perfil Visualização consulta a telemetria sem alterar equipamentos. Admin e Superadmin mantêm os vínculos. Somente o Superadmin acessa o menu **Usuários** para cadastrar contas, redefinir senhas e alterar papéis. Veja [login e administração de usuários](AUTH.md).

Cada token ocupa uma função em um sinaleiro por vez; cada sinaleiro pode receber uma principal e uma repetidora vinculada. Uma substituição desativa o vínculo anterior na mesma transação. Alterações são registradas com usuário, perfil, horário e estado anterior/novo. Uma revisão do cadastro impede sobrescrever silenciosamente uma alteração simultânea feita por outro administrador. Remover o vínculo mantém as mensagens históricas.

Vínculo inicial preservado: **FFFFFFFF → MOKRA / 1E (E1), sentido Bakhon**, configurada como **principal sem repetidora** por confirmação em 10/12/2026. O endereço LoRa exibido acompanha a mensagem recebida. Outros tokens e vínculos são mantidos; a descoberta não indica quantas placas estão atualmente online. Não há cadastro automático de vínculo para novos tokens.

## Principal e repetidora por estação/sinaleiro

No menu **Identificar equipamentos**, um Admin ou Superadmin escolhe a **Função da placa**:

- **Principal:** selecionar pátio e sinaleiro. A marcação **Possui sinal de repetidora** determina a regra de cor. Sem essa marcação, somente I8/I9 são usados; as saídas não são exibidas nos detalhes. A marcação pode manter a configuração anterior de uma controladora com repetidora integrada.
- **Repetidora de uma principal:** selecionar o pátio e a **Placa principal / instância**. O sinaleiro é herdado da principal, e a marcação de repetidora na principal é ativada automaticamente. Cada principal pode ter uma placa repetidora vinculada. Seus dados aparecem em uma seção própria dos detalhes, sem substituir a principal no mapa.

Vínculos entre pátios/sinaleiros diferentes, autorreferência e cadeias de repetidoras são recusados. Mover uma principal move sua repetidora na mesma transação. Substituir/remover a principal desativa os dois vínculos. Remover a placa repetidora desmarca a principal para voltar à regra I8/I9. Para desmarcar uma principal que tem outra placa vinculada, remover primeiro o vínculo da repetidora. Histórico bruto e dados de cada token são preservados; todas as alterações entram na auditoria e compartilham a revisão do cadastro.

### Regra para placas sem repetidora — 10/12/2026

As posições são **campos separados por `|`, contados a partir de 1**, incluindo token e endereço LoRa; não são deslocamentos de bytes ASCII. O grupo principal é posição 11 = Output 1, 12 = Input 8 e 13 = Input 9. O grupo secundário ocupa 14–16 (Output 2, I10 e I11), sem alteração da regra anterior das placas com repetidora nesta etapa.

| I8 — posição 12 | I9 — posição 13 | Indicação sem repetidora |
|---|---|---|
| 1 | 0 | Vermelho; rota correspondente branca |
| 0 | 1 | Azul; continuidade conforme os sinais existentes |
| 0 | 0 | Retorno indefinido; falha com sinal vermelho e rota branca |
| 1 | 1 | Retorno indefinido; falha com sinal vermelho e rota branca |

**Output 1 e Output 2 não interferem nessa regra.** Auxiliares e retornos de repetidora não definem a cor da principal. Não se geram alertas de repetidora inexistente nem se mostram suas correntes/entradas nos detalhes. Dados antigos ou indisponíveis continuam deixando o sinal cinza. A recepção bruta continua preservando a mensagem completa; a configuração não inventa nem altera valores recebidos.

`equipment.indication` na API contém `source=INPUTS_8_9` e o aspecto dessa regra, ou `source=OUTPUTS_1_2` para a regra anterior quando há repetidora. `data.actuation` continua sendo a projeção das saídas recebidas; não é a indicação da placa sem repetidora. Assim, mudar o cadastro aplica a regra imediatamente, sem reescrever histórico ou horários de recebimento.

Os 27 sinaleiros disponíveis são derivados de `YARDS`/`SIGNALS` do mapa, pelo script `scripts/equipment-catalog.cjs`. Os pontos operacionais desta versão são pátios; a interface usa o rótulo Estação / pátio. O cadastro não modifica geometria.

## Acessos privados

O primeiro acesso Superadmin é entregue em `/root/cco-mqtt-access/superadmin-login.json`, fora do GitHub. As demais contas são criadas no menu **Usuários**. Os antigos acessos compartilhados `cco-leitura`, `painel-admin` e `painel-superadmin` foram substituídos e não autenticam na API atual.

As senhas de 8 a 21 caracteres são armazenadas como hash Argon2id. As consultas posteriores usam uma sessão aleatória, mantida apenas em memória e revogável pelo servidor. Fechar/recarregar a página exige conectar novamente. O acesso usa HTTPS com certificado público válido para o IP, renovado pelo mecanismo existente. O token de oito caracteres identifica a placa e **não é uma senha de acesso**.

## Leitura da mensagem

Formato: **33 campos separados por `|`**; o último contém `código,timestamp`. Pacotes com formato anterior ou campos utilizados inválidos são rejeitados somente na projeção; o original permanece no histórico bruto.

| Campo utilizado | Interpretação |
|---|---|
| Token | Identificador de 8 caracteres |
| Endereço LoRa | Inteiro sem sinal de 16 bits |
| Output 1 | Comando principal: 1 azul, 0 vermelho, sujeito à prioridade da Output 2 |
| Input 8 / 9 | Retorno vermelho / azul; define a cor nas placas sem repetidora |
| Output 2 | Prioridade de vermelho: 1 força a Output 1 efetiva para 0; 0 mantém a Output 1 recebida |
| Input 12 / 13 | Auxiliares vermelho / azul da principal; não prevalecem sobre I8/I9 |
| Input 14 / 15 | Retorno vermelho / azul da repetidora |
| Analog Input 0 / 1 | Corrente vermelha / azul da principal |
| Analog Input 2 / 3 | Corrente vermelha / azul da repetidora |
| Analog Input 4 | Tensão do banco de baterias |
| Analog Input 5 | Corrente consumida |
| Analog Input 6 | Tensão do painel solar |
| Analog Input 7 | Corrente de carregamento |
| Código de erro | Inteiro de 0 a 255; descrições ainda não fornecidas |
| Timestamp | Unix em segundos, separado da data de recepção no servidor |

**Campos em vermelho ignorados:** Input 0–7, Input 10–11, ângulos X/Y/Z e temperatura. Suas posições são saltadas, sem conversão, validação numérica, medição derivada ou exibição. A recepção bruta anterior continua arquivando o pacote integral para preservar o original; a nova projeção e a API não incluem esses campos nem o payload bruto.

As medições analógicas são apresentadas como números, sem inventar escala, unidade ou limites elétricos ainda não especificados. O código 255 é mostrado como recebido, sem atribuir uma descrição ou alarme crítico não definido.

### Regra de acionamento com repetidora — mantida desde 04/12/2026

| Output 1 recebida | Output 2 recebida | Output 1 efetiva | Cor do acionamento |
|---|---|---|---|
| 0 | 0 | 0 | Vermelho |
| 1 | 0 | 1 | Azul |
| 0 | 1 | 0 | Vermelho |
| 1 | 1 | 0 | Vermelho |

Quando a principal está configurada **com repetidora**, sua cor no mapa segue o **acionamento efetivo**: `Output 2 == 1 ? 0 : Output 1`. Com Output 2 em 0, usa-se a Output 1 do mesmo pacote, sem memorizar a condição anterior. Vermelho mantém a rota correspondente branca; azul mantém as regras de continuidade azul existentes. A Output 2 não é interpretada como comando independente da placa repetidora vinculada.

`outputs` preserva os dois bits originais recebidos. `actuation` informa `effectiveOutput1`, `forcedRed` e `aspect`. O `principal.requestedAspect` da API acompanha o acionamento efetivo. `principal.aspect` continua sendo o retorno independente de I8/I9, e `repeater.aspect` o de I14/I15: vermelho=1/azul=0 é vermelho, vermelho=0/azul=1 é azul e bits iguais são retorno indefinido. Os detalhes mostram acionamento e retornos em cartões separados; os alertas de retorno indefinido continuam disponíveis, sem substituir a regra de cor das saídas. Não se presume confirmação física pelo cálculo nem se publica comando para a placa.

Após atualizar `protocol.py` e `service.py` em `/opt/cco-telemetry`, copiar também `refresh_projection.py`, executar `systemctl restart cco-telemetry` e então `runuser -u cco-telemetry -- python3 /opt/cco-telemetry/refresh_projection.py`. Esse procedimento recalcula somente os últimos estados já arquivados, em lotes transacionais de até 100 equipamentos, preservando mensagens brutas, vínculos e horários originais. Pode ser repetido e não injeta mensagens MQTT.

Um dado só é considerado recente com recebimento e timestamp da placa dentro de **11 minutos** (dois ciclos de cinco minutos e margem), aceitando até um minuto de adiantamento do relógio. Falha de consulta ou dados antigos deixam o sinal vinculado cinza. Uma mensagem retida antiga recebida agora não aparece como estado atual. Datas são armazenadas em UTC e exibidas no horário do navegador.

## Arquitetura e persistência

```text
Broker MQTT → consumidor bruto → mqtt_messages + decode_queue (mesma transação)
                             → decodificador → device_latest
Admin/Superadmin → API HTTPS → device_registry + binding_audit
Frontend → API HTTPS → vínculo ativo + último dado daquele token → sinal no mapa
```

O histórico bruto de 12 meses e seus consumidores anteriores foram preservados. Um trigger PostgreSQL insere a referência na fila de interpretação na mesma transação do registro bruto. O worker processa lotes de 100 referências, preserva a fila após erro e mantém uma projeção por token. Reprocessar a mesma referência não altera a data nem duplica o estado. Pacotes rejeitados têm motivo em `decode_rejections`. A projeção/fila/rejeições seguem 12 meses; configuração de vínculos e auditoria são dados de manutenção separados.

O serviço `cco-telemetry` inicia automaticamente e utiliza usuário de sistema próprio, conexão PostgreSQL local por identidade e limites de 256 MiB e 50% de um núcleo. Sua API interna escuta somente em `127.0.0.1:8081`; o Nginx publica HTTPS em 443. A porta 5432 continua fechada, e a porta 80 permanece livre para o Certbot. A renovação do certificado recarrega também o Nginx.

Somente os tokens com vínculo habilitado são retornados para a leitura operacional. Alterar o vínculo atualiza imediatamente quem salvou e os outros painéis na próxima consulta, a cada 10 segundos. Demais sinais continuam no simulador, identificado no header. Não há envio de comandos físicos às placas. Os alertas derivados de telemetria são somente leitura; reconhecimento/resolução permanecem recursos da simulação.

## API

Todas as rotas de dados exigem uma sessão individual `Bearer` obtida no login por HTTPS. A resposta informa o perfil verificado pelo servidor. CORS permite clientes web com Authorization explícito; não há autenticação por cookies ou credenciais embutidas na URL. As rotas de login e usuários estão detalhadas em [AUTH.md](AUTH.md).

| Método / rota | Permissão |
|---|---|
| `GET /api/v1/equipment` | Visualização, Admin, Superadmin |
| `GET /api/v1/identification` | Admin, Superadmin |
| `PUT /api/v1/bindings` | Admin, Superadmin |
| `DELETE /api/v1/bindings` | Admin, Superadmin |

PUT recebe `token`, `yardId`, `signalLabel`, `equipmentRole` (`PRINCIPAL`/`REPETIDORA`), `hasRepeater` (boolean), `repeaterForToken` (token ou null) e `expectedRevision`. DELETE recebe `token` e `expectedRevision`. Token ainda não recebido, configuração inválida e local fora do catálogo retornam 400; falta de autenticação retorna 401; perfil sem permissão, 403; revisão antiga ou dependência que impede a alteração, 409. Campos de perfil enviados pelo cliente não elevam privilégios. Não há rota de comando MQTT.

Atualizar implantação existente: criar backup do banco, enviar `registry.py`, `protocol.py` e `service.py` para `/opt/cco-telemetry`, aplicar `migrate_repeater.py --without-repeater FFFFFFFF` como root e reiniciar apenas `cco-telemetry`. A migração é repetível; preserva a configuração anterior dos outros tokens e registra a alteração explícita da FFFFFFFF em auditoria. Em nova instalação, `install.py` aplica essa migração após criar o cadastro.

## Operação por SSH

Para acompanhar tentativas de conexão, client_id, manutenção da conexão, tópicos publicados e confirmações da porta 1883, use o [monitor passivo de clientes MQTT](../mqtt-monitor/README.md):

```sh
cco-mqtt-client-monitor
cco-mqtt-client-monitor ctl-100
cco-mqtt-client-monitor ctl-100 --since today --once
```

Esse serviço inicia com a VPS e guarda metadados no journal, sem senhas ou payloads. O comando `cco-mqtt-monitor` permanece disponível para ver o conteúdo completo dos tópicos de testes.

```sh
systemctl status cco-telemetry nginx --no-pager
journalctl -u cco-telemetry -f
cco-db-status
cco-db-recent --limit 10 --topic cco/testes/placa-001/telemetria
```

As contas individuais e sessões ficam no PostgreSQL. O arquivo privado do primeiro acesso em `/root/cco-mqtt-access` é acessível somente por root. O antigo `/etc/cco-telemetry/access.json` não é mais usado na autenticação. Backups diários incluem projeção, fila, usuários, hashes e cadastros; a entrega privada de acesso deve ser protegida separadamente. Backup externo continua pendente.

Instalação em outra VPS preparada com banco/broker: instalar Nginx, Gunicorn e `python3-argon2`, enviar esta pasta sem arquivos de acesso e executar `install.py --superadmin-email EMAIL_DO_RESPONSAVEL`. O instalador aplica as migrações. Não é um atualizador: interrompe se já houver implantação. Gerar novamente `locations.json` com `npm run catalog` e aplicar a migração quando houver mudança na lista de pátios/sinaleiros. Em uma restauração, criar também o usuário/papel `cco-telemetry` antes de restaurar permissões.

## Validação

- Testes do protocolo: `python -m unittest discover -s backend/telemetry -p 'test_protocol.py'`.
- Testes de mapa/projeção: `npm test`; verificação TypeScript e build de produção.
- HTTP externo real: 401 sem sessão, 403 para Visualização, Admin/Superadmin autorizados, revisão antiga 409 e local/token desconhecidos 400.
- Cadastro e remoção persistidos na VPS, com auditoria e restauração dos vínculos iniciais após os testes.
- Teste visual no desktop e celular: autenticação, tokens descobertos, escolha de pátio/sinaleiro, atualização do mapa e remoção do vínculo.
- Token FFFFFFFF permaneceu vinculado a MOKRA/1E ao final. Os registros mais recentes recebidos eram de 30/11/2026; sua condição é indicada como desatualizada.
