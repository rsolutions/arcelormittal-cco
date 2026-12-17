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

Cada token ocupa um sinaleiro próprio por vez, inclusive a Repetidora. Cada sinaleiro aceita somente um vínculo ativo. Uma substituição desativa o vínculo anterior e suas placas dependentes na mesma transação. Alterações são registradas com usuário, perfil, horário e estado anterior/novo. Uma revisão do cadastro impede sobrescrever silenciosamente uma alteração simultânea feita por outro administrador. Remover o vínculo mantém as mensagens históricas.

Configuração inicial de teste: **FFFFFFFF → MOKRA / 1E (E1), sentido Bakhon**, definida como **principal sem repetidora** por confirmação em 10/12/2026. Os locais atuais são administrados pelo painel; atualizações não restauram o local inicial nem alteram vínculos escolhidos pelo usuário. O endereço LoRa exibido acompanha a mensagem recebida. A descoberta não indica quantas placas estão atualmente online. Não há cadastro automático de vínculo para novos tokens.

## Principal, Desvio e Repetidora por estação/sinaleiro

No menu **Identificar equipamentos**, um Admin ou Superadmin escolhe a **Função da placa**:

- **Principal:** selecionar pátio e sinaleiro. Sem repetidora, ou com uma **placa Repetidora vinculada por token**, a cor segue I8/I9, como em Yila. Vincular uma placa Repetidora não muda a Principal para a regra das saídas. A marcação **Possui sinal de repetidora** mantém a configuração anterior por Saídas 1/2 apenas quando não há placa Repetidora separada cadastrada (repetidora integrada).
- **Desvio:** selecionar pátio, **Principal de referência** do mesmo pátio e um **Sinaleiro** próprio. Sua cor sempre segue I8/I9, independentemente das saídas. Se o sinal do Desvio ficar vermelho, a Principal selecionada também fica vermelha. Desvio azul mantém a regra própria da Principal, mesmo com I10 em 1. I10/I11 são retornos secundários para consulta, sem prioridade de cor.
- **Repetidora:** selecionar pátio, **Principal de referência** do mesmo pátio e um **Sinaleiro** próprio, diferente do da Principal. Seu sinal espelha a indicação final da referência, inclusive o vermelho causado por um sinal de Desvio. Entradas e saídas da Repetidora não definem sua cor. Uma Principal pode ter várias Repetidoras em sinaleiros diferentes; a marcação de repetidora é ativada automaticamente.

**Espelhamento em 17/12/2026:** mapa, detalhes e lista de equipamentos usam o mesmo estado operacional do sinal. Em Tropoi, 1E (`CCCCCCCC`) é Repetidora de 2E (`FFFFFFFF`): ambos acompanham azul/ONLINE, vermelho/ONLINE, vermelho/FALHA ou cinza/OFFLINE da Principal. A atualização do sinal também usa o recebimento da Principal. Entradas divergentes, ausência de dados ou desconexão própria da placa Repetidora não mudam esse espelhamento. A comunicação física e as medições de cada placa continuam identificadas separadamente para manutenção, incluindo os alertas de falta de atualização da Repetidora. O cadastro e a regra própria de leitura da Principal são preservados.

**Correção da leitura da Principal em 17/12/2026:** uma Repetidora cadastrada como placa separada faz a referência seguir **I8/I9**, independentemente de `hasRepeater=true` e das saídas. O vínculo continua valendo mesmo que a Repetidora esteja sem dados/comunicação; não se alterna a regra conforme sua conectividade. No caso real de Tropoi, 2E recebia I8=0/I9=1 e Saídas 1=0/2=0: 2E fica azul e 1E espelha azul. I8=1/I9=0 deixa ambos vermelhos; 0/0 ou 1/1 é falha vermelha; a referência sem atualização deixa ambos cinza. Um Desvio vermelho ainda prevalece antes do espelhamento, como em Yila. Front-end e API resolvem essa regra sem alterar os bits recebidos nem o cadastro.

Referências entre pátios diferentes, autorreferência, referência a Desvio/Repetidora e uso do mesmo sinaleiro da Principal são recusados. Mudar o sinaleiro da Principal dentro do pátio preserva os sinaleiros próprios das dependentes. Para mudar o pátio ou a função de uma Principal com dependentes, desvincular antes essas placas. Substituir/remover a Principal desativa também seus Desvios e Repetidoras. Remover a última Repetidora desmarca a Principal para voltar à regra I8/I9; remover uma entre várias não desmarca. Histórico bruto e dados de cada token são preservados; todas as alterações entram na auditoria e compartilham a revisão do cadastro.

**Regra revista em 16/12/2026:** a prioridade usa a **cor do sinal do Desvio conectado**, calculada por I8/I9, e não o I10. Em YILA, 2E azul permite que 1E siga sua própria regra; 2E vermelho força 1E para vermelho. Um retorno indefinido de I8/I9 já é apresentado como falha vermelha e também restringe a Principal. Vários Desvios podem referenciar a mesma Principal: basta um sinal vermelho para aplicar essa prioridade. Um Desvio sem comunicação/dados recentes aparece cinza e não cria um bloqueio por vermelho histórico. A Repetidora acompanha a indicação e a disponibilidade da Principal: referência desatualizada/sem comunicação deixa ambos cinza; a comunicação própria da Repetidora continua visível separadamente nos detalhes.

### Regra para placas sem repetidora — 10/12/2026

As posições são **campos separados por `|`, contados a partir de 1**, incluindo token e endereço LoRa; não são deslocamentos de bytes ASCII. O grupo principal é posição 11 = Output 1, 12 = Input 8 e 13 = Input 9. O grupo secundário é posição 14 = Output 2, 15 = Input 10 e 16 = Input 11.

| I8 — posição 12 | I9 — posição 13 | Indicação sem repetidora |
|---|---|---|
| 1 | 0 | Vermelho; rota correspondente branca |
| 0 | 1 | Azul; continuidade conforme os sinais existentes |
| 0 | 0 | Retorno indefinido; falha com sinal vermelho e rota branca |
| 1 | 1 | Retorno indefinido; falha com sinal vermelho e rota branca |

**Output 1 e Output 2 não interferem nessa regra.** A tabela vale também para o Desvio. Auxiliares não definem essa cor. O sinal vermelho de um Desvio vinculado prevalece sobre a regra normal da Principal; I10 não altera a cor. Não se geram alertas de repetidora inexistente nem se mostram suas correntes/entradas nos detalhes. Dados antigos ou indisponíveis continuam deixando o sinal cinza. A recepção bruta continua preservando a mensagem completa; a configuração não inventa nem altera valores recebidos.

`equipment.indication` na API contém `source=INPUTS_8_9` para Principal sem repetidora, Principal com placa Repetidora vinculada por token e Desvio; `source=OUTPUTS_1_2` apenas para a configuração anterior com repetidora integrada sem outra placa vinculada; `source=SECONDARY_SIGNAL_RED` e `blockers` para prioridade de sinal vermelho de Desvio; ou `source=MIRROR_PRINCIPAL` e `referenceToken` para Repetidora. A prioridade é calculada antes do espelhamento. `data.actuation` continua sendo a projeção das saídas recebidas; não é a indicação final de todos os papéis. Mudar o cadastro aplica a regra imediatamente, sem reescrever histórico ou horários de recebimento.

Os 30 sinaleiros disponíveis são derivados de `YARDS`/`SIGNALS` do mapa, pelo script `scripts/equipment-catalog.cjs`. Os pontos operacionais desta versão são pátios; a interface usa o rótulo Estação / pátio. O cadastro não modifica geometria.

**Mapa em 10/12/2026:** os símbolos SC1/MC1 deixaram de ser desenhados. A geometria das linhas e o cadastro interno de desvios foram preservados. Em Gae Peter Town, 3E (`S-128`) e 2D (`S-129`) ocupam as posições dos antigos símbolos manuais esquerdo e direito. Os 27 IDs anteriores foram mantidos. Esses dois sinais pertencem ao desvio inferior; 2D tem direção oeste, mas está marcado como rota de desvio e não controla a linha principal.

**Limite visual em 14/12/2026:** a marcação da linha principal continua à esquerda do sinal 1D. O branco por sinal vermelho termina na entrada esquerda do desvio do próprio pátio, antes de alcançar o 2E ao percorrer a linha para a esquerda. O limite usa o primeiro ponto da via de referência no desenho compartilhado, preservando os afastamentos visuais; não se estende até o 1D do pátio anterior nem à direita do sinal vermelho. O cinza por falta de comunicação usa o mesmo limite. Estados de bloqueio/manutenção do trecho permanecem independentes.

**Desvios em 14/12/2026:** o segundo desvio de cada pátio, desenhado abaixo do primeiro, permanece branco enquanto seus sinais estão conectados, mesmo com indicação azul ou vermelha. Se qualquer sinal associado ao desvio estiver desconectado, a via correspondente fica cinza. Essa prioridade de desconexão vale também no primeiro desvio, inclusive quando outro sinal da mesma via está vermelho. Ao reconectar, o segundo desvio volta a branco e o primeiro segue as indicações recebidas. Por exemplo, YILA / 2E desconectado deixa somente seu segundo desvio cinza; YILA / 1E controla o primeiro. Os sinais mantêm seus estados azul, vermelho e cinza, e a linha principal mantém a regra de indicação e os limites acima. Geometria, afastamentos, vínculos e telemetria são preservados.

**Grebo — 3E em 14/12/2026:** o segundo desvio recebeu um sinal 3E (`S-130`) na mesma posição relativa do 3E de Blezi, com rota de desvio e direção leste. Ele fica disponível para vínculo de token em GREBO, seguindo as mesmas regras de leitura e cadastro dos demais sinais. O traçado inferior fica cinza se o 3E estiver desconectado e branco enquanto conectado, independentemente de sua indicação. Os 29 IDs anteriores foram preservados.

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
| Input 10 — posição 15 | Retorno secundário recebido, exibido para consulta; não bloqueia a Principal |
| Input 11 — posição 16 | Retorno secundário recebido, sem acionamento adicional definido |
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

**Campos ignorados:** Input 0–7, ângulos X/Y/Z e temperatura. Suas posições são saltadas, sem conversão, validação numérica, medição derivada ou exibição. I10 e I11 passaram a ser lidos pela regra de Desvio de 10/12/2026. A recepção bruta continua arquivando o pacote integral para preservar o original; a projeção e a API não incluem os campos ignorados nem o payload bruto.

As medições analógicas são apresentadas como números, sem inventar escala, unidade ou limites elétricos ainda não especificados. O código 255 é mostrado como recebido, sem atribuir uma descrição ou alarme crítico não definido.

### Regra de acionamento com repetidora — mantida desde 04/12/2026

| Output 1 recebida | Output 2 recebida | Output 1 efetiva | Cor do acionamento |
|---|---|---|---|
| 0 | 0 | 0 | Vermelho |
| 1 | 0 | 1 | Azul |
| 0 | 1 | 0 | Vermelho |
| 1 | 1 | 0 | Vermelho |

Quando a Principal está configurada **com repetidora integrada, sem placa Repetidora vinculada por token**, sua regra anterior segue o **acionamento efetivo**: `Output 2 == 1 ? 0 : Output 1`. Com Output 2 em 0, usa-se a Output 1 do mesmo pacote, sem memorizar a condição anterior. Com uma placa Repetidora vinculada, a Principal segue I8/I9. O sinal vermelho de um Desvio vinculado prevalece sobre ambas as regras; I10 não interfere. Vermelho mantém a rota correspondente branca; azul mantém as regras de continuidade azul existentes. A Repetidora vinculada espelha o resultado final da Principal; sua própria Output 2 não altera a referência.

`outputs` preserva os dois bits originais recebidos. `actuation` informa `effectiveOutput1`, `forcedRed` e `aspect`. O `principal.requestedAspect` da API acompanha o acionamento efetivo. `principal.aspect` continua sendo o retorno independente de I8/I9, e `repeater.aspect` o de I14/I15: vermelho=1/azul=0 é vermelho, vermelho=0/azul=1 é azul e bits iguais são retorno indefinido. Os detalhes mostram acionamento e retornos em cartões separados; os alertas de retorno indefinido continuam disponíveis, sem substituir a regra de cor das saídas. Não se presume confirmação física pelo cálculo nem se publica comando para a placa.

Após atualizar `protocol.py` e `service.py` em `/opt/cco-telemetry`, copiar também `refresh_projection.py`, executar `systemctl restart cco-telemetry` e então `runuser -u cco-telemetry -- python3 /opt/cco-telemetry/refresh_projection.py`. Esse procedimento recalcula somente os últimos estados já arquivados, em lotes transacionais de até 100 equipamentos, preservando mensagens brutas, vínculos e horários originais. Pode ser repetido e não injeta mensagens MQTT.

A revisão de prioridade de cor de 16/12/2026 altera somente o cálculo da indicação: atualizar `protocol.py` e `service.py` e reiniciar `cco-telemetry`. Ela não altera o decodificador, portanto não exige migração, troca de vínculos ou execução de `refresh_projection.py`.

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

PUT recebe `token`, `yardId`, `signalLabel`, `equipmentRole` (`PRINCIPAL`/`DESVIO`/`REPETIDORA`), `hasRepeater` (boolean), `repeaterForToken` (referência da Repetidora), `principalForToken` (referência do Desvio) e `expectedRevision`. Referências não aplicáveis devem ser null. Desvio e Repetidora exigem a referência e `hasRepeater=false`. DELETE recebe `token` e `expectedRevision`. Token ainda não recebido, configuração inválida e local fora do catálogo retornam 400; falta de autenticação retorna 401; perfil sem permissão, 403; revisão antiga ou dependência que impede a alteração, 409. Campos de perfil enviados pelo cliente não elevam privilégios. Não há rota de comando MQTT.

Atualizar implantação existente: criar backup do banco; verificar se vínculos antigos de Repetidora ainda compartilham o sinaleiro da Principal e resolver esses casos no cadastro antes da migração; aplicar `migrate_repeater.py` como root; enviar `registry.py`, `protocol.py` e `service.py` para `/opt/cco-telemetry`; reiniciar apenas `cco-telemetry`; executar `refresh_projection.py` para incluir I10/I11 nos últimos estados. A migração é repetível e não reposiciona equipamentos. A opção `--without-repeater TOKEN` é uma alteração explícita de configuração e só deve ser usada se solicitada. Em nova instalação, `install.py` aplica a migração após criar o cadastro.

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
- Testes de cadastro em banco temporário separado, sem alterar os vínculos operacionais; teste visual verifica Desvio azul com I10 em 1 sem bloquear a Principal, prioridade de sinal vermelho e Repetidora em sinaleiro próprio.
