# Espaço Carlinho's — agenda online

Agenda pública e painel administrativo para um salão, com um evento por data, em português. HTML, CSS e JavaScript vanilla, sem dependências externas de frontend. Banco PostgreSQL e autenticação Supabase.

## Funcionalidades
- Calendário mensal, disponibilidade atualizada ao abrir, ao voltar para a aba e a cada minuto.
- Pedido de reserva com nome, WhatsApp, categoria e observações; pedido pendente bloqueia a data até decisão administrativa.
- Painel: filtra por mês/status, aprova/recusa, cancela, edita e cadastra reservas/bloqueios; registra total e sinal, link para conversa WhatsApp com o cliente, imprime agenda pública.
- Restrição de uma reserva ativa por data no banco (inclui pendência, confirmada e bloqueio).
- O acesso anônimo só consegue ler `event_date`, `status` e criar pedidos pendentes; nomes, números, valores e observações não são públicos, e autenticação sem inclusão na tabela `admin_users` não concede acesso.

## Banco e autenticação
`schema.sql` é a migração inicial. Executar apenas em um projeto novo que ainda não tem as tabelas. Não executar novamente se a migração já estiver aplicada. `config.js` contém somente a URL e a chave publicável, que são adequadas para frontend em conjunto com RLS. **Nunca** colocar `service_role`, token secreto, senha ou dados pessoais no GitHub.

No Supabase Studio, Authentication → Users → Add user, crie a conta administrativa usando o e-mail confirmado do proprietário e uma senha definida por ele. Depois, como proprietário do banco, inclua o UUID desse usuário na lista de administradores:

```sql
insert into public.admin_users(user_id)
select id from auth.users where id = 'UUID_DO_USUARIO'::uuid;
```

Não há cadastro público de administradores. O painel usa login com senha e verifica o UUID na lista do banco. Para organização do salão, desative a inscrição pública de novos usuários em Authentication → Providers → Email se não for necessária. Não modifique o schema auth diretamente. Configure o e-mail de recuperação e procedimentos de redefinição de senha no Supabase Studio.

## Hospedagem gratuita
O projeto está preparado para Cloudflare Workers com Static Assets. O arquivo `wrangler.jsonc` aponta para o diretório raiz e `.assetsignore` limita a publicação aos arquivos de frontend e cabeçalhos HTTP. Em Workers Builds, selecione a branch `main`, sem comando de build, e use `npx wrangler deploy` como comando de implantação. A URL `workers.dev` dispensa compra de domínio. Permaneça no plano gratuito; não contrate serviços adicionais. O GitHub é o repositório e o Supabase mantém as reservas.

## Verificação local
Sirva o diretório com `python3 -m http.server 8080` e acesse `http://localhost:8080`. Com URL/chave vazias em `config.js`, a interface funciona em demonstração local e exibe o aviso de que não há dados compartilhados. Com configuração preenchida, consulta o Supabase. Não use dados reais na demonstração.

## Antes de divulgar
- Configure a conta de administrador, desative inscrições desnecessárias, publique e faça um teste ponta a ponta com uma data fictícia, depois cancele a reserva.
- A data pendente segura a reserva até validação manual. Revise pedidos com frequência; não há captcha/antispam, SMS ou confirmação automática na versão inicial. Avalie proteção adicional contra abuso antes de divulgar amplamente.
- Defina o prazo de retenção e aviso de privacidade do salão; não envie observações sensíveis e não exporte dados para locais públicos.
- O plano gratuito possui limites e pode pausar projetos inativos. Acompanhe o uso e não ative upgrades pagos sem autorização.
