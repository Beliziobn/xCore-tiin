# SIGRE Quêssua — Aplicativo Android Autónomo (`.apk`) • Sigre Tech

Aplicativo nativo Android (Kotlin + AndroidX `WebViewAssetLoader`) **100% autónomo** — todo o sistema compilado (`dist/`), incluindo os ícones Material Symbols offline, fica embutido dentro de `app/src/main/assets/www/`.

## O que foi corrigido para evitar alertas do Google Play Protect
1. **Zero dependência de `file://` ou URL remota no arranque:** o código é servido via `https://appassets.androidplatform.net/index.html` com `WebViewAssetLoader` oficial da Google.
2. **Permissões mínimas estritas:** apenas `INTERNET` e `ACCESS_NETWORK_STATE` (removidas permissões perigosas de câmara/armazenamento; seleção de ficheiros usa o seletor nativo do Android).
3. **WebView endurecida:** `allowFileAccess = false`, `allowFileAccessFromFileURLs = false`, `allowUniversalAccessFromFileURLs = false`, `javaScriptCanOpenWindowsAutomatically = false`, `usesCleartextTraffic = false`.
4. **Sem backup indevido:** `android:allowBackup="false"` e `data_extraction_rules.xml` explícito para Android 12+.
5. **Bytecode limpo (sem ofuscação agressiva):** `isMinifyEnabled = false` no release, evitando heurísticas de falso positivo.
6. **Ícones oficiais em todas as densidades:** `mipmap-mdpi`, `hdpi`, `xhdpi`, `xxhdpi`, `xxxhdpi` e adaptive icons com a chama coral (`#E05A4F`).

## Assinatura oficial (recomendado contra avisos de "app desconhecida")
Gere **uma única vez** a keystore permanente da **Sigre Tech**:

```bash
keytool -genkeypair -v -keystore sigre-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias sigre-tech
```

Guarde o ficheiro `sigre-release.jks` em local seguro e configure os Secrets no GitHub Actions:
- `SIGRE_KEYSTORE_BASE64` (`base64 -w0 sigre-release.jks`)
- `SIGRE_KEYSTORE_PASSWORD`
- `SIGRE_KEY_ALIAS` (`sigre-tech`)
- `SIGRE_KEY_PASSWORD`

> **Regra crítica de atualizações:** Nunca altere o `applicationId` (`com.sigre.quessua`) nem substitua a keystore `sigre-release.jks` em versões futuras. Manter a mesma assinatura (v1 + v2/v3) garante que o Android atualiza a aplicação instalada sem exigir desinstalação nem perda de sessão local.

## Compilar localmente
```bash
cd apps/android-apk
./build-apk.sh release
```
(O script executa `npm run native:sync` automaticamente antes de compilar.)

