# SIGRE Quêssua — Aplicativo Android (`.apk`)

Projeto nativo Android (Kotlin + AndroidX WebView) configurado para abrir diretamente:

```
https://sigredmedoquessua.com/?platform=apk
```

Ao abrir neste modo, a aplicação web ativa automaticamente o **Modo App Nativo Android**:
- Sem `PublicLandingPage`, sem `Navbar` web, sem `CloudFooter` e sem `CookieConsentBanner`.
- Arranque com ecrã branco (`#FFFFFF`) e chama coral (`BrandFlameIcon`, `#E05A4F`).
- Login nativo, `MobileAppShell`, barra superior minimalista e navegação inferior MD3.

## Recursos incluídos
- Ponte JavaScript `window.AndroidInterface` (`getPlatform()`, `getAppVersion()`, `isNativeShell()`, `showToast()`, `openExternalUrl()`, `reloadApp()`).
- User-Agent identificado (`SIGREAndroidAPK/1.0.0`).
- Cookies persistentes e `DOMStorage` ativos para manter sessão.
- Suporte a upload de ficheiros e câmara (`FileProvider`).
- Transferências integradas no `DownloadManager` do Android.
- Navegação de retrocesso (`Back`) integrada no histórico da WebView.
- Ecrã nativo offline em Português com botão **Tentar novamente**.
- HTTPS obrigatório (`network_security_config.xml`).

## Como compilar o `.apk`

### Opção 1 — GitHub Actions (recomendado, sem instalar nada no computador)
No repositório GitHub, aceda a **Actions → Build Native Apps (APK & EXE) → Run workflow** e descarregue o artefacto `SIGRE-Quessua-Android-APK`.

### Opção 2 — Localmente com Android Studio / SDK
Requisitos: JDK 17 e Android SDK 35 (`ANDROID_HOME` definido).

```bash
cd apps/android-apk
./build-apk.sh debug
# ou, com keystore configurada:
./build-apk.sh release
```

O ficheiro gerado fica em:
- Debug: `apps/android-apk/app/build/outputs/apk/debug/app-debug.apk`
- Release: `apps/android-apk/app/build/outputs/apk/release/`
