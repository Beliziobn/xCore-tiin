# SIGRE Quêssua — Aplicativo Windows Autónomo (`.exe`) • Sigre Tech

Aplicativo desktop Electron **100% autónomo** — todo o sistema compilado (`dist/`), incluindo os ícones Material Symbols offline, fica embutido em `app/` e servido internamente via protocolo privilegiado `sigre-app://app/` (sem abrir portas locais e sem depender da internet para arrancar).

## O que foi corrigido para evitar falsos positivos do Microsoft Defender / SmartScreen
1. **Sem auto-extração temporária (`portable` removido do build padrão):** instaladores portáteis SFX que extraem ficheiros em `%TEMP%` são o principal gatilho de falsos positivos (`Wacatac`). O build oficial gera um **instalador NSIS padrão por utilizador** (`SIGRE-Quessua-Setup-2.4.0.exe`).
2. **Sem pedido desnecessário de Administrador:** `requestedExecutionLevel: "asInvoker"`, `perMachine: false`, `allowElevation: false`.
3. **Metadados PE completos da Sigre Tech:** `productName`, `publisherName: "Sigre Tech"`, `copyright`, `legalTrademarks` e **ícone Windows `.ico` multi-resolução real** (16/32/48/64/128/256 px — o ficheiro antigo era um PNG renomeado).
4. **Protocolo interno em memória (`sigre-app://`):** zero portas TCP abertas (sem alertas de Firewall do Windows).
5. **Isolamento Electron completo:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, validação de origem em todos os IPCs e bloqueio de permissões de hardware não usadas.

## Assinatura digital Authenticode (opcional para reputação imediata no SmartScreen)
Um executável novo e sem certificado EV/OV pode mostrar "O Windows protegeu o seu PC" até ganhar reputação na Microsoft. Para eliminar o aviso imediatamente, configure os Secrets no GitHub Actions com um certificado de assinatura de código da **Sigre Tech**:
- `WIN_CSC_LINK` (ficheiro `.pfx` em base64 ou caminho local)
- `WIN_CSC_KEY_PASSWORD`

Também é possível enviar o `.exe` compilado gratuitamente para revisão de falso positivo em `https://www.microsoft.com/en-us/wdsi/filesubmission` (Microsoft Security Intelligence).

## Compilar localmente no Windows
Execute `build-windows.bat` ou:
```bash
npm run native:sync
cd apps/windows-exe
npm install
npm run dist
```
O instalador oficial será gerado em `apps/windows-exe/dist/SIGRE-Quessua-Setup-2.4.0.exe`.
