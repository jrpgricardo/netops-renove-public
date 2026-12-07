# Roteiro operador — cadastro manual do alias RO e destino tenant · Fase B

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: SC-134-R (pré-T1250)  
**VM**: somente `lab-a` (`10.0.2.82`)  
**Proibido**: colar usuário/senha no chat/git/evidência; apply nftables / `DEVICE_INSTALLATION_ALLOWLIST`;
conectar/validar RB5009; AWX; escrita no equipamento.

Pré-condições: stack Compose local saudável; migração `0046_routeros_https_basic.sql`
aplicada; catálogo RouterOS com `https_basic` e porta `443`; usuário REST **somente leitura** já
criado **offline** no equipamento (grupo mínimo `read`+`rest-api`, sem `write` — D-B-03 **A**); operador com
`credential.create` e `destination.manage` (`admin_plataforma`; engenheiro cria credencial mas
**não** gerencia destino).

---

## Telas

| O quê | URL nesta instalação |
|-------|----------------------|
| Login | http://127.0.0.1:3000/login |
| Credenciais (lista + formulário) | http://127.0.0.1:3000/credenciais |
| Destinos autorizados (lista + host) | http://127.0.0.1:3000/destinos |
| Auditoria | http://127.0.0.1:3000/auditoria |

Navegação: links **Credenciais** e **Destinos** no shell org (RBAC).

---

## Passos — credencial RO

1. Abrir login nesta VM; autenticar no org/ambiente **lab** ativo.
2. Conferir **offline** no box: grupo do usuário REST **sem** `write`. Se houver write → **A3**, não cadastrar.
3. Abrir `/credenciais` → formulário **Cadastrar credencial**:
   - **Apelido**: nome lógico RO exclusivo (ex. o alias planejado para o lab); 2–64;
     alfanumérico/espaços/`._-`. **Não** reutilizar alias de escrita (D-B-02 **A**).
   - **Tipo de autenticação**: *Usuário e senha por HTTPS (Basic Auth) — RouterOS REST*
     (`https_basic`).
   - **Usuário** e **senha**: informar **uma vez** cada campo; senha tipo password; confirmar; não copiar para
     clipboard compartilhado/chat.
4. Enviar **Cadastrar no cofre**. Sucesso: mensagem com o apelido; campos de segredo limpos;
   linha na tabela com versão `v1`. Os valores **não** reaparecem.
5. Opcional: `/auditoria?action=credential.create` — evento sem eco de credencial.

## Passos — destino tenant (host exato)

1. Abrir `/destinos` (perfil `admin_plataforma`).
2. Em **Autorizar host**, informar o **host/IP de gerência exato** do equipamento (kind=`host`).
   Sem curinga nesta tela.
3. Enviar **Autorizar no ambiente**. A linha aparece na tabela do escopo ativo.
4. Isto **não** aplica allowlist de instalação nem nftables — só a camada tenant (ADR-0020).

## Abortar se

| Condição | Ação |
|----------|------|
| Usuário/grupo permite write no box | Parar (A3); corrigir offline (D-B-03) |
| Pedido para colar usuário/senha em chat/git | Parar (A6) |
| Alias compartilhado com futura escrita | Parar; criar alias RO separado (D-B-02 **A**) |
| Perfil sem `credential.create` / `destination.manage` | Parar; usar Admin (e Engenheiro só para credencial) |

## Depois deste roteiro

Avisar a sessão: “alias RO e destino tenant cadastrados nesta instalação” — **sem** valores de
credencial e **sem** colar o host em chat se a política local exigir.  
Só então autorizar D-7-11 (allowlist/firewall) e T1250/T1251
(`docs/runbooks/fase-b-validacao-leitura-t1250-t1251.md`).
