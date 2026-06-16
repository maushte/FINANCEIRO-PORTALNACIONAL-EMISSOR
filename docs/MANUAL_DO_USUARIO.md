# Manual do Usuário — Emissor de NFS-e em Lote

Este manual é para **quem vai usar** a ferramenta no dia a dia (não exige
conhecimento técnico). Se você é desenvolvedor ou agente de IA, veja o
[Mapa do Projeto](MAPA_DO_PROJETO.md) e o
[Guia de Manutenção](MANUTENCAO_PARA_IA.md).

---

## 1. O que esta ferramenta faz

Ela **emite notas fiscais de serviço (NFS-e) em lote** no Portal Nacional, a
partir de uma planilha. Em vez de emitir uma a uma, no site, você preenche uma
planilha com todas as notas do mês e o robô emite todas para você.

> **Importante:** esta versão **apenas emite** a nota. Ela **não baixa** o PDF
> (DANFSe) nem o XML — o download foi desabilitado por causa de um captcha que a
> Receita Federal passou a exigir. Ao final, você recebe o **número** e a **chave
> de acesso** de cada nota, e um **relatório em Excel** com o status de todas.

---

## 2. Primeira vez no computador

1. **Dê um duplo clique no arquivo `INICIAR.bat`.**
2. Na primeira vez, uma janela preta vai aparecer e instalar tudo o que é
   necessário automaticamente (pode demorar alguns minutos e pedir confirmações
   do Windows — aceite). **Não feche essa janela** enquanto estiver usando o
   sistema; ela é o "motor".
3. Quando estiver pronto, o navegador abre sozinho na tela do sistema
   (`http://localhost:3000`). Se não abrir, digite esse endereço no seu navegador.

> Nas próximas vezes é só dar duplo clique no `INICIAR.bat` de novo — ele já
> reconhece que está tudo instalado e abre direto.

---

## 3. Entendendo os dois modos de segurança

A ferramenta tem uma **trava dupla** para você não emitir nota sem querer:

- **Modo Simulação** (padrão de fábrica): o robô faz **tudo**, menos o clique
  final. Serve para testar a planilha sem gerar nota de verdade. A tela mostra
  um selo **"MODO SIMULAÇÃO"**.
- **Modo Produção**: aí sim emite a nota de verdade.

**Recomendação:** rode primeiro em **simulação** com poucas linhas para conferir
se está tudo certo. Só depois passe para produção.

Para trocar de modo, é preciso editar o arquivo de configuração `.env`
(veja a [seção 8](#8-configurações-arquivo-env)).

---

## 4. Preenchendo a planilha

1. Na tela do sistema, clique em **Baixar planilha modelo**. (Há também um exemplo
   pronto em `exemplos/modelo-planilha.xlsx`.)
2. Abra no Excel. Cada **linha é uma nota**. Preencha as colunas:

| Coluna | O que colocar |
|---|---|
| **PERFIL** | Nome do perfil do escritório (ex.: `Matriz`, `Filial Centro`). Use o **mesmo PERFIL** para todas as notas do mesmo CNPJ. |
| **CLIENTE** | Nome do cliente (só para você se organizar; não vai na nota). |
| **CNPJ** | CNPJ usado para **entrar no portal** (o login). |
| **SENHA** | Senha desse CNPJ no portal. |
| **REGIME** | `SN` (Simples Nacional) ou `LP` (Lucro Presumido). |
| **ALIQUOTA_SN** | Só para Simples. Ex.: `6,00`. Pode deixar em branco (usa 6,00). |
| **TOMADOR** | CPF ou CNPJ de **quem recebe** a nota (o cliente final). |
| **MUNICIPIO** | Cidade da prestação. Ex.: `São Luís/MA`. |
| **ITEM_CTN** | Código do serviço (Tributação Nacional). Ex.: `170601`. |
| **DESCRICAO** | Texto que descreve o serviço na nota. |
| **VALOR** | Valor em reais, com vírgula. Ex.: `1.500,00`. |
| **RETENCAO_ISSQN** | `Sim` ou `Não`. |
| **DATA_COMPETENCIA** | Data `dd/mm/aaaa`. Em branco = data de hoje. |

### Dicas importantes

- **Várias notas no mesmo CNPJ:** repita `PERFIL` + `CNPJ` + `SENHA` em quantas
  linhas quiser e mude só o `TOMADOR` / `VALOR`. O robô entra **uma vez** naquele
  CNPJ e emite todas.
- **Vários CNPJs (matriz + filiais):** use um `PERFIL` diferente para cada CNPJ,
  no **mesmo arquivo**. Pode misturar à vontade.
- **A coluna ITEM_CTN deve estar formatada como **texto** no Excel** se o código
  começar com zero (ex.: `010500`), para não perder o zero da frente.

---

## 5. Importando e acompanhando

1. Salve a planilha.
2. Na tela do sistema, dê um nome ao lote (opcional) e **selecione/importe** o
   arquivo.
3. Se houver erro de preenchimento, o sistema mostra **a linha, a coluna e o
   problema**. Corrija e reenvie. **Enquanto houver erro, nada é importado.**
4. Importou com sucesso? O lote aparece na lista e o robô começa a trabalhar.
   A tela atualiza **sozinha** mostrando o andamento de cada nota.

---

## 6. Vendo os resultados

- Cada nota mostra o status: **Na fila → Processando → Emitida** (ou **Erro**).
- Notas emitidas exibem o **número** e a **chave de acesso**.
- Clique em **Resultados** (ou **Baixar resultados (.xlsx)** dentro do lote) para
  baixar uma **planilha Excel** com tudo: status de cada nota, número, chave e,
  para as que falharam, o **motivo do erro** detalhado.
- Ao terminar o lote, um **relatório resumido** também aparece na janela preta do
  "motor": duração total, quantas foram emitidas e quantas deram erro.

### E se uma nota der erro?

Erros acontecem (portal lento, dado errado, instabilidade). O sistema **tenta
de novo automaticamente** algumas vezes. Se mesmo assim falhar, a nota fica como
**Erro** e você pode clicar em **Retentar** para recolocá-la na fila depois de
corrigir o que for preciso.

---

## 7. Encerrando

- Para **fechar** o sistema, feche a janela preta do "motor" (ou pressione
  `Ctrl + C` nela).
- Seus dados ficam salvos localmente. Da próxima vez, é só abrir o `INICIAR.bat`
  de novo — o histórico continua lá.

---

## 8. Configurações (arquivo `.env`)

O arquivo `.env` (na pasta do projeto) controla o comportamento. Abra com o
Bloco de Notas. As opções principais:

```
MODO=simulacao        # simulacao (não emite) ou producao (emite de verdade)
EMISSOR=simulado      # simulado (não abre o portal) ou portal (abre o portal real)
CONCORRENCIA=2        # quantas notas em paralelo
PORTA=3000            # endereço: http://localhost:3000
MOSTRAR_BROWSER=false # true mostra o navegador do robô (útil para acompanhar)
NIVEL_LOG=info        # detalhamento do log
```

> **Para emitir de verdade:** mude **as duas** linhas para `MODO=producao` e
> `EMISSOR=portal`. Salve o arquivo e reinicie o `INICIAR.bat`.

---

## 9. Problemas comuns

| Situação | O que fazer |
|---|---|
| A janela preta fecha sozinha com erro | Reabra o `INICIAR.bat`. Se persistir, veja a mensagem; geralmente é Node.js a instalar — rode de novo. |
| O navegador não abriu | Abra manualmente `http://localhost:3000`. |
| "CNPJ inválido" na importação | Confira os dígitos do CNPJ na planilha. |
| Muitas notas com erro de uma vez | O portal pode estar lento/instável. Reduza `CONCORRENCIA` no `.env` (ex.: para `1`) e tente mais tarde. |
| O robô "trava" em uma etapa | O portal pode ter mudado. É um caso de **manutenção técnica** — veja o [Guia de Manutenção](MANUTENCAO_PARA_IA.md). |
| Esqueci de tirar do modo simulação | As notas aparecem como "Simulada". Ajuste o `.env` e importe novamente. |

---

Boa emissão! Em caso de dúvidas técnicas ou para contribuir, consulte o
repositório no GitHub.
