# SIGRE Quêssua — Aplicativo Windows (`.exe`)

Projeto Electron configurado para abrir diretamente:

```
https://sigredmedoquessua.com/?platform=exe
```

Ao abrir neste modo, a aplicação web ativa automaticamente o **Modo App Nativo Desktop**:
- Sem `PublicLandingPage`, sem `Navbar` web, sem `CloudFooter` e sem `CookieConsentBanner`.
- Ecrã de arranque branco (`#FFFFFF`) com a chama coral (`BrandFlameIcon`, `#E05A4F`).
- Login nativo e `DesktopAppShell` completo com navegação lateral.

## Recursos incluídos
- Instância única (`requestSingleInstanceLock`).
- Sessão persistente em `persist:sigre-desktop` (mantém login entre sessões).
- Ponte segura `window.sigreDesktop` (`platform`, `isNativeShell`, `getInfo()`, `reload()`, `print()`, `openExternal()`).
- Impressão A4 nativa (`Ctrl+P`).
- Suporte a popups OAuth (Google) e abertura de links externos no navegador padrão.
- Atalhos: `F5` / `Ctrl+R` (recarregar), `F11` (ecrã inteiro), `Ctrl+P` (imprimir).
- Ecrã offline nativo em Português (`offline.html`).
- Empacotamento com `electron-builder`:
  - Instalador: `SIGRE-Quessua-Setup.exe`
  - Portável: `SIGRE-Quessua-Portable.exe`

## Como compilar o `.exe`

### Opção 1 — GitHub Actions (recomendado)
No repositório GitHub, aceda a **Actions → Build Native Apps (APK & EXE) → Run workflow** e descarregue o artefacto `SIGRE-Quessua-Windows-EXE`.

### Opção 2 — Localmente no Windows
Requisitos: Node.js 20 LTS.

Execute `build-windows.bat` ou:

```bash
cd apps/windows-exe
npm install
npm run dist
```

Os executáveis serão gerados em `apps/windows-exe/dist/`.
