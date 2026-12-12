# TMX — Sistema web de chat em tempo real

Chat completo e funcional: autenticação, canais, mensagens privadas, imagens
(inclusive visualização única), mensagens agendadas pelo admin, painel
administrativo, limpeza automática às 05:00, busca, presença online e temas
claro/escuro. Frontend vanilla (sem build), backend Node 24 + Express +
Socket.io, banco SQLite (`node:sqlite`).

## Requisitos

- Node.js 24+ e npm 10+
- Nenhum serviço externo obrigatório (e-mail não é necessário: o token de
  recuperação é devolvido na resposta em ambiente local)

## Instalação e execução

```bash
cd tmx
cp .env.example .env
# edite o .env: JWT_SECRET e, se quiser, ADMIN_USERNAME/ADMIN_EMAIL/ADMIN_PASSWORD
npm install
npm start          # ou: npm run dev
```

Acesse http://localhost:3000

## Primeiro administrador

A senha **nunca** fica no código. No primeiro boot o TMX lê do `.env`:

- `ADMIN_USERNAME` (padrão `admin`)
- `ADMIN_EMAIL` (padrão `admin@tmx.local`)
- `ADMIN_PASSWORD` — se vazio, o servidor **gera uma senha forte**,
  imprime **uma única vez no console** e cria o admin com
  `must_change_password=1`. A troca é obrigatória no primeiro login.

Exemplo de saída no boot:

```
[TMX] ADMIN INICIAL CRIADO (senha gerada — aparece UMA VEZ)
[TMX] Usuário: admin  |  E-mail: admin@tmx.local
[TMX] Senha inicial: XxXxXxXxXxXxA1!
```

Para usar senha própria, defina `ADMIN_PASSWORD` no `.env` **antes** do
primeiro boot (depois disso, troque-a pela tela de troca obrigatória ou pelo
painel admin).

## Como usar

- **Visual:** tema escuro com roxo (`#7c3aed`) em todo o aplicativo, e a logo
  oficial do TMX na tela de login, na barra lateral e como ícone do app
  instalado. Para trocar a logo, substitua `server/logo-assets.json`
  (ícones 192/512 em base64 + banner) — o arquivo é texto, então entra no
  deploy normal pelo GitHub.
- **Cadastrar usuários:** tela de login → "Criar conta", ou Painel ADM →
  "Criar usuário" (o admin define nome, usuário, senha e papel).
- **Criar canais:** Painel ADM → "Criar canal" (nome, descrição, privado ou
  público). Canais padrão no seed: Geral, Avisos, Conversas. Usuário comum
  não cria canais.
- **Conversas privadas:** botão "DM" na lista de usuários ou "+ Nova
  conversa". DM entre usuários depende da configuração `allow_dm`
  (padrão: permitida); admin ↔ usuário sempre funciona.
- **Imagens:** botão 📷 no compositor — pré-visualização antes do envio,
  JPG/PNG/WEBP/GIF, máx. 5 MB. Marque "Visualização única" para a imagem
  ficar bloqueada até o toque e expirar após a primeira abertura
  (o admin pode ver novamente e excluir).
- **Agendar mensagem (só admin):** Painel ADM → "Agendar mensagem".
  Escolha canal ou destinatário, atalho rápido (5m, 10m, 15m, 30m, 1h, 2h,
  6h, 12h, 1d) ou data/hora personalizada. A página "Mensagens agendadas"
  mostra status (pendente/enviada/cancelada/falhou), tempo restante e
  permite editar, cancelar e excluir. O envio é feito pelo servidor
  (verificação a cada 30 s), sobrevive a fechar o navegador e a reiniciar
  o servidor, e nunca envia duas vezes (reserva `sending` em transação).
- **Limpeza automática:** todos os dias às **05:00 (horário de Brasília)**
  o servidor apaga **todas** as mensagens do chat (canais e DMs). Dá para
  desligar o "apagar todas" no Painel ADM e voltar a apagar só as mais
  antigas que a retenção configurada (padrão 30 dias). Configurável no
  Painel ADM (ativar/desativar, apagar todas, retenção, apagar imagens)
  e com botão "Rodar limpeza agora". Nunca apaga contas, canais,
  configurações nem mensagens agendadas pendentes.
- **Nomes cadastrados (só admin):** no Painel ADM → "Nomes cadastrados", o
  administrador cadastra nomes com cor de avatar. No compositor do chat, o
  seletor "Enviar como" (visível só para admin) permite enviar qualquer
  mensagem como um desses nomes — para todos, a mensagem aparece com aquele
  nome e cor; só os administradores veem quem enviou de verdade (e o envio
  fica registrado nos logs). O mesmo seletor existe no formulário de
  agendamento. Usuários comuns não veem a aba, o seletor nem o remetente real.
- **Fotos e vídeos (download só para admin):** o chat aceita fotos
  (JPG/PNG/WEBP/GIF, até 5 MB) e vídeos (MP4/WEBM/MOV, até 120 MB), com
  pré-visualização e reprodução na conversa, inclusive visualização única.
  Cada mídia tem um botão "Baixar" visível só para administradores, e o
  Painel ADM → "Fotos e vídeos" lista todas as mídias enviadas com download.
  Cada download fica registrado nos logs. No Railway com 1 volume, monte-o
  em `/app/data` e defina `UPLOADS_DIR=/app/data/uploads`.
- **Busca:** campo no topo da barra lateral — usuários, mensagens e canais,
  respeitando o acesso de cada usuário.
- **Reações:** cada mensagem tem um botão 😊 para reagir com ❤️ 👍 😂 😮 😢 🙏 🔥 👏.
  A reação mostra o nome de quem reagiu; tocar no mesmo emoji 2x tira a reação.
  O administrador pode reagir como um nome cadastrado (o nome escolhido no
  seletor "Enviar como" vale para a reação), e pode reagir com vários nomes.
  Em DM, o nome de quem reagiu é mascarado para o usuário comum.
- **Mensagem de voz:** botão 🎤 no compositor grava áudio com o microfone
  (até 10 MB, WEBM/MP4/MP3/OGG/M4A/WAV/AAC) e envia com player na mensagem.
- **Enviar arquivo:** botão 📎 no compositor envia documento/arquivo
  (PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, CSV, RTF, ODT/ODS/ODP,
  ZIP/RAR/7Z, EPUB, até 50 MB). Na conversa aparece um cartão com ícone,
  nome original, tamanho e botão "Baixar" para todos da conversa (o
  download sai com o nome original). Executável e HTML/SVG/JS são
  recusados por segurança. Arquivo não é visualização única.
- **Editar mensagem:** o autor edita a própria mensagem e o admin edita qualquer
  uma (botão ✏️ na mensagem); a mensagem editada mostra "editada" e a mudança
  chega ao vivo para quem está vendo a conversa.
- **Som de mensagem nova:** quando chega mensagem de outra pessoa numa conversa
  que você não está vendo, toca um som curto no aparelho. Liga/desliga em
  "Meu perfil" → "Som de mensagem nova".
- **Agendada recorrente:** ao agendar, o admin pode escolher "Repetir todo dia"
  ou "Repetir toda semana" — depois de enviar, a próxima ocorrência é agendada
  sozinha no mesmo horário. Cancelar a próxima pendente para a repetição.
- **Tema:** botão "🌙/☀️ Tema" — a preferência é salva por usuário.

## Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | 3000 | Porta do servidor |
| `JWT_SECRET` | — | **Troque em produção.** Chave do JWT (cookie httpOnly, 7 dias) |
| `ADMIN_USERNAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | admin / admin@tmx.local / (gerada) | Admin inicial |
| `CORS_ORIGIN` | `http://localhost:3000` | Origem permitida |
| `UPLOAD_MAX_MB` | 5 | Tamanho máximo de imagem |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | — | Google Fotos (opcional, veja abaixo) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | — | Notificações push do aplicativo (opcional, veja abaixo) |

## Aplicativo (PWA) e notificações

O TMX é um **aplicativo web instalável (PWA)**: abre em tela cheia, sem a
barra do navegador, e avisa quando chega mensagem — mesmo com o app fechado.
O **login é o mesmo do site** (usuário e senha), nada muda para entrar.

### Como instalar no celular

- **Android (Chrome):** abra o TMX no Chrome, toque no botão
  **📲 Instalar aplicativo** na barra lateral (ou no menu ⋮ → "Instalar
  aplicativo" / "Adicionar à tela inicial").
- **iPhone (Safari):** abra o TMX no Safari, toque em **Compartilhar**
  (quadrado com seta) → **Adicionar à Tela de Início** → **Adicionar**.
  (No iPhone as notificações push funcionam a partir do iOS 16.4, e só
  depois de instalar o app na tela inicial.)

### Notificações push — configuração no servidor

1. Gere as chaves VAPID (uma vez só):
   ```bash
   npx web-push generate-vapid-keys
   ```
2. No Railway, em **Variables** do serviço TMX, adicione:
   - `VAPID_PUBLIC_KEY` = a chave pública gerada
   - `VAPID_PRIVATE_KEY` = a chave privada gerada
   - `VAPID_SUBJECT` = `mailto:admin@tmx.local` (ou seu e-mail)
3. Aguarde o redeploy. Sem essas variáveis o push fica desativado e o
   TMX continua funcionando normalmente (só não notifica com o app fechado).

### Notificações push no APK — Firebase/FCM

O WebView do Android não tem Push API, então o Web Push acima **não
funciona dentro do APK**. Para notificar no aplicativo, o TMX usa o
Firebase Cloud Messaging (FCM) — o APK já vem com o plugin e registra o
token do aparelho sozinho ao entrar (`POST /api/push/fcm-token`).

1. No Firebase (console.firebase.google.com), no projeto do app, vá em
   **Configurações do projeto → Contas de serviço → Gerar nova chave
   privada** e baixe o JSON da conta de serviço.
2. No Railway, em **Variables** do serviço TMX, adicione:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = o JSON inteiro da conta de
     serviço (cole numa linha só). Alternativa: coloque o arquivo JSON
     no volume e use `FIREBASE_SERVICE_ACCOUNT_PATH=/app/data/firebase-service-account.json`.
3. Aguarde o redeploy. Sem essa variável o servidor continua funcionando
   normalmente com o Web Push — o FCM só é ignorado (log no boot).
   Quem estiver no APK sem o FCM configurado não recebe notificação;
   quem estiver no navegador/PWA continua recebendo pelo Web Push.

### Como funcionam as notificações

- Ao abrir o app no celular pela primeira vez, o navegador pede permissão
  para enviar notificações — toque em **Permitir**.
- O TMX avisa quando chega mensagem nova em canal ou DM, e quando alguém
  menciona você com `@seu-usuario` (a menção avisa mesmo que você esteja
  online em outra conversa).
- Quem já está com a conversa aberta não recebe notificação dela, e o
  remetente nunca recebe notificação da própria mensagem.
- Mídia de **visualização única** nunca tem o conteúdo vazado na
  notificação — o aviso mostra apenas "Nova mídia".
- Para ligar/desligar: **Meu perfil → "Receber notificações de novas
  mensagens"**. Desligar cancela a inscrição deste aparelho.
- Tocando na notificação, o TMX abre na conversa certa.

Endpoints: `GET /api/push/vapid-key`, `GET /api/push/status`,
`POST /api/push/subscribe`, `POST /api/push/unsubscribe`,
`POST /api/push/fcm-token`, `POST /api/push/fcm-token/remove`.

## Estrutura de pastas

```
tmx/
  package.json  .env.example  .gitignore  Dockerfile  docker-compose.yml  README.md
  server/
    index.js        # entry: express + http + socket.io + cron
    db.js           # node:sqlite, schema, seed (canais + admin)
    auth.js         # bcrypt, JWT httpOnly, requireAuth/requireAdmin, socketAuth
    socket.js       # presença, salas por canal/DM, broadcast
    scheduler.js    # agendadas (30s) + limpeza diária 05:00
    utils.js        # escape XSS, validação, publicUser/publicMessage
    google-photos.js # Google Photos Picker API (OAuth, sessões, download)
    push.js         # notificações push (Web Push/VAPID)
    routes/ auth.js users.js channels.js messages.js dms.js
            admin.js scheduled.js search.js uploads.js google-photos.js push.js
  public/
    index.html  css/style.css  js/app.js  js/admin.js
    manifest.webmanifest  sw.js  icons/icon-192.png  icons/icon-512.png
  uploads/  # imagens enviadas (gitignore)
  data/     # tmx.db em runtime (gitignore)
```

## Google Fotos — enviar foto direto do Google Fotos no chat

O botão **🖼️ Google Fotos** no compositor usa a Google Photos Picker API
oficial: o usuário escolhe as fotos na própria interface do Google, e o
TMX baixa as escolhidas e envia como mensagem normal (valendo visualização
única e "Enviar como" de admin). Sem as credenciais abaixo, o botão avisa
que a integração não está configurada.

### 1. No Google Cloud (console.cloud.google.com)

1. Crie um projeto (ou use um existente).
2. Em **APIs e serviços → Biblioteca**, ative a **Google Photos Picker API**.
3. Em **APIs e serviços → Tela de consentimento OAuth**: tipo **Externo**,
   preencha nome do app e e-mail, e em **Acesso a dados** adicione o escopo
   `https://www.googleapis.com/auth/photospicker.mediaitems.readonly`.
   Enquanto a tela estiver em **Teste**, o acesso do Google expira em 7
   dias; para uso contínuo, publique o app (**Publicar app**).
4. Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente
   OAuth**, tipo **Aplicativo da Web**, e em **URIs de redirecionamento
   autorizados** adicione exatamente:
   `https://SEU-DOMINIO/api/google-photos/callback`
   (no Railway, o domínio é o `*.up.railway.app` do projeto; em local,
   `http://localhost:3000/api/google-photos/callback`).
5. Copie o **ID do cliente** e o **Segredo do cliente**.

### 2. No Railway (ou no .env local)

Defina as variáveis e faça o redeploy:

```bash
GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxxx
GOOGLE_REDIRECT_URI=https://SEU-DOMINIO/api/google-photos/callback
```

### 3. Como usar

No chat, toque em **Google Fotos** → na primeira vez, autorize o Google
em nova aba → escolha as fotos na interface do Google e toque em
**Concluir** → as fotos aparecem na pré-visualização → **Enviar**. Cada
usuário conecta a própria conta do Google; os tokens ficam no banco do
TMX e nunca são expostos. Para desconectar, o usuário pode revogar o
acesso na conta Google dele.

## Principais endpoints

- `GET /api/health` — saúde do servidor
- `POST /api/auth/register|login|logout`, `GET /api/auth/me`,
  `POST /api/auth/forgot|reset|change-password`
- `GET/PUT /api/users`, `GET /api/channels`, `POST /api/channels` (admin)
- `GET/POST/DELETE /api/messages`, `POST /api/messages/:id/view-once`
- Google Fotos: `GET /api/google-photos/status`, `GET /api/google-photos/auth-url`, `GET /api/google-photos/callback`, `POST /api/google-photos/session`, `GET /api/google-photos/session/:id`, `POST /api/google-photos/import`
- `GET/POST /api/dms`, `GET /api/search?q=`, `POST /api/uploads/image|avatar`
- `GET /api/admin/dashboard|users|settings|logs`, `POST /api/admin/cleanup/run`
- `GET/POST/PUT /api/admin/scheduled`, `POST /api/admin/scheduled/:id/cancel`

Socket.io: eventos `message`, `message_deleted`, `presence`, `typing`,
`unread`; salas `channel:<id>`, `dm:<id>`, `user:<id>`.

## Segurança

Helmet, CORS restrito, rate limiting (login: 5 tent./15 min; geral: 600/15 min),
senhas com bcrypt, JWT em cookie httpOnly, queries parametrizadas
(SQLite), escape de HTML no frontend, validação de upload (tipo e tamanho),
verificação de permissão **sempre no backend** (admin, acesso a canal/DM,
exclusão, agendamento).

## Deploy com Docker / HTTPS

### Opção A — VPS com script automático (recomendado)

Num VPS Ubuntu/Debian, com o DNS do domínio já apontando para o IP do
servidor (registro A):

```bash
git clone https://github.com/SEU-USUARIO/tmx.git
cd tmx
chmod +x scripts/deploy-vps.sh scripts/backup.sh
sudo ./scripts/deploy-vps.sh
```

O script instala Docker e Caddy, pergunta o domínio e a senha do admin
(sem mostrar na tela), gera um `JWT_SECRET` aleatório, cria o `.env`
com `CORS_ORIGIN=https://SEU-DOMINIO`, sobe o TMX com
`docker compose up --build -d` e configura o Caddy com HTTPS automático
a partir do `Caddyfile` da raiz do projeto.

Depois acesse `https://SEU-DOMINIO` e entre com o usuário admin.

### Opção B — Manual / Railway / Render

```bash
docker compose up --build -d
```

O banco (`./data`) e os uploads (`./uploads`) são volumes persistentes.
Em produção, coloque o TMX atrás de um reverse proxy (Nginx/Caddy) com
HTTPS e certificado, defina `JWT_SECRET` e `ADMIN_PASSWORD` fortes via
variáveis de ambiente e mantenha o `NODE_ENV=production` (o cookie passa
a ser `Secure`). No Railway/Render, configure as mesmas variáveis e
adicione volumes persistentes em `/app/data` e `/app/uploads`. Se o plano
só permitir 1 volume, monte-o em `/app/data` e defina a variável
`UPLOADS_DIR=/app/data/uploads` — o banco e as imagens passam a viver
no mesmo volume e nada se perde no redeploy.

### Backup

```bash
./scripts/backup.sh   # cria backups/tmx-backup-AAAA-MM-DD-HHMMSS.tar.gz
```

O script mantém os 7 backups mais recentes. Para restaurar: pare o
TMX, extraia o `.tar.gz` na pasta do projeto e suba de novo.
Guarde uma cópia do backup fora do servidor.
