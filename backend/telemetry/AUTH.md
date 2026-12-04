# Login e administração dos usuários

Implantado em 04/12/2026. O painel e o histórico agora exigem login individual. Não há cadastro público.

## Primeiro acesso

O Superadmin inicial é definido durante a implantação. Seu acesso é entregue em `/root/cco-mqtt-access/superadmin-login.json`, com permissão 600. Uma cópia privada é entregue ao responsável fora do repositório. A senha inicial é aleatória, com **20 caracteres**.

1. Atualize o projeto conectado no Lovable ou abra a versão local atualizada.
2. Na tela **Acessar o painel**, informe o e-mail e a senha entregues.
3. Use **Usuários** no header para cadastrar contas e manter os acessos.
4. Use **Identificar equipamentos** para manter os vínculos entre token, pátio e sinaleiro.
5. Use **Minha senha** para alterar sua senha e **Sair** para encerrar a sessão.

Os antigos acessos compartilhados `cco-leitura`, `painel-admin` e `painel-superadmin` foram substituídos por contas individuais. Seus arquivos anteriores não concedem acesso à nova API.

## Papéis

| Papel | Permissões |
|---|---|
| Visualização | Consultar mapa, equipamentos, alertas e histórico; alterar a própria senha |
| Admin / Controle | Visualização, funções de controle disponíveis no painel e manutenção dos vínculos de equipamentos |
| Superadmin | Todas as anteriores; cadastrar usuários, editar nome/e-mail/papel, ativar/desativar contas e redefinir senhas |

As funções de controle operacional atuais continuam sendo as do simulador. Esta alteração não cria comandos físicos MQTT para as placas. Alertas reais derivados de telemetria continuam somente para consulta.

Papéis e situação da conta são verificados na VPS em cada solicitação. O frontend não possui seletor para elevar o próprio papel. O Superadmin pode criar outros Superadmins; o servidor impede desativar a própria conta e demover/desativar o último Superadmin ativo.

## Cadastro e senhas

- Nome, e-mail, papel e senha inicial são informados em **Usuários**. O e-mail é único e normalizado para minúsculas.
- As senhas devem ter **de 8 a 21 caracteres**, inclusive nos limites. A regra é aplicada na interface e no servidor.
- **Gerar senha** cria uma senha aleatória de 20 caracteres. A senha pode ser copiada para entrega ao usuário.
- O cadastro não mostra senhas existentes. Após criar uma conta ou redefinir a senha, a nova senha fica disponível somente no fluxo de entrega daquela operação.
- O Superadmin redefine a senha de outras contas. Para a própria conta, usa **Minha senha**, informando a senha atual e confirmando a nova.
- Não há envio automático de e-mail; a senha deve ser entregue ao usuário pelo responsável.
- Alterar cadastro/papel/situação ou redefinir senha encerra todas as sessões da conta alterada. Ao alterar a própria senha, o usuário precisa entrar novamente.
- Versões do cadastro impedem que duas edições simultâneas sobrescrevam alterações sem aviso.

## Segurança e sessões

As senhas são armazenadas como **Argon2id**, com salt próprio por senha, custo de memória de 32 MiB, três iterações e paralelismo 1. A senha em texto da entrega inicial permanece apenas no arquivo privado de provisionamento; não faz parte do banco de usuários, do frontend nem do GitHub.

O login gera um token de sessão opaco e aleatório. O PostgreSQL guarda somente seu SHA-256 e sua validade, não o token original. Cada solicitação verifica expiração, situação da conta e versão do usuário. A validade máxima é de **12 horas**. O token fica somente em memória no navegador, sem localStorage, sessionStorage, cookies ou URL; recarregar/fechar a página exige um novo login. A senha não é reutilizada nas consultas de equipamentos.

Logout, alteração de conta e redefinição de senha revogam as sessões correspondentes. Não há cache público das respostas. As chamadas usam HTTPS com certificado público válido para o IP da VPS.

Falhas de login têm mensagem genérica. Há limitação por e-mail (8 falhas em 15 minutos) e IP (30 falhas em 15 minutos), além dos limites do Nginx. O IP é informado por cabeçalho substituído pelo proxy local; o cliente externo não escolhe esse valor. Usuários desconhecidos passam por verificação de hash equivalente para reduzir diferenças de tempo.

Auditoria registra criação, alteração e redefinição de senha com ator, horário e conta de destino. Senhas, hashes e tokens não aparecem nas respostas do cadastro nem nos detalhes de auditoria.

## Rotas

Todas usam o prefixo `/api/v1/`. A API de dados existente passa a exigir `Authorization: Bearer <sessão>`. HTTP Basic antigo é recusado.

| Método / rota | Permissão |
|---|---|
| `POST auth/login` | E-mail/senha; retorna sessão e usuário |
| `GET auth/me` | Sessão válida |
| `POST auth/logout` | Sessão válida; revoga a sessão |
| `PUT auth/password` | Usuário autenticado, senha atual e nova senha |
| `GET users` | Superadmin |
| `POST users` | Superadmin; cria conta |
| `PUT users` | Superadmin; exige `id` e `expectedVersion` |
| `POST users/reset-password` | Superadmin; exige destino, versão e nova senha |
| `GET equipment` | Qualquer conta ativa autenticada |
| `GET identification`, `PUT/DELETE bindings` | Admin ou Superadmin |

## Administração da VPS

Tabelas: `telemetry.app_users`, `app_sessions`, `login_throttle`, `user_management_state` e `user_audit`. São incluídas no backup diário do PostgreSQL. O serviço continua `cco-telemetry`, com autenticação local do banco e sem abertura da porta 5432.

Dependência adicional do servidor: `python3-argon2` dos repositórios Ubuntu.

```sh
systemctl status cco-telemetry --no-pager
journalctl -u cco-telemetry --since today --no-pager
cco-db-status
```

Em uma instalação nova, enviar a pasta completa e executar `install.py --superadmin-email EMAIL_DO_RESPONSAVEL` depois de preparar banco e broker e instalar Nginx, Gunicorn e Argon2. O instalador inicial aplica as migrações de identificação e usuários. Em uma instalação existente, aplicar `migrate_auth.py --email EMAIL_DO_RESPONSAVEL`, instalar `auth.py` e o `service.py` atualizado, e reiniciar o serviço. A migração não altera a senha de uma conta já existente.

O hash Argon2 é custo de senha; o SHA-256 é usado apenas para o token aleatório de sessão. Os parâmetros seguem as orientações de [armazenamento de senhas da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) e a [API oficial Argon2](https://argon2-cffi.readthedocs.io/en/stable/howto.html).

## Validações

- Limites de 8 e 21 caracteres aceitos; 7 e 22 rejeitados.
- Login, cadastro, redefinição e troca da própria senha testados com HTTPS real.
- Senha antiga e sessões anteriores recusadas após redefinição; troca de papel e desativação também encerram acesso.
- Visualização não administra usuários nem equipamentos; Admin administra equipamentos, mas não usuários; Superadmin administra ambos.
- Edição simultânea rejeitada com revisão antiga; último Superadmin e própria conta protegidos contra desativação.
- Página de histórico acessada diretamente sem login permanece bloqueada.
- Fluxo visual testado no desktop e celular; contas de teste removidas ao término.
