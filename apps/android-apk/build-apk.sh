#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
BUILD_TYPE="${1:-release}"

if ! command -v node >/dev/null 2>&1; then
  echo "Erro: Node.js não encontrado."
  exit 1
fi

if ! command -v java >/dev/null 2>&1; then
  echo "Erro: Java 17 (JDK) não encontrado. Instale o JDK 17 antes de compilar o APK."
  exit 1
fi

if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  echo "Erro: ANDROID_HOME ou ANDROID_SDK_ROOT não está definido."
  exit 1
fi

echo "=== [1/2] A empacotar o aplicativo autónomo (dist -> assets/www) ==="
cd "$ROOT_DIR"
npm run native:sync

cd "$SCRIPT_DIR"
if [[ ! -x "./gradlew" ]]; then
  if command -v gradle >/dev/null 2>&1; then
    gradle wrapper --gradle-version 8.7
  else
    echo "Erro: ./gradlew não existe e o Gradle não está instalado."
    exit 1
  fi
fi

echo "=== [2/2] A compilar APK Android ($BUILD_TYPE) — Sigre Tech ==="
if [[ "$BUILD_TYPE" == "release" ]]; then
  if [[ -z "${SIGRE_KEYSTORE_PATH:-}" ]]; then
    echo "Aviso: SIGRE_KEYSTORE_PATH não definido. Para evitar avisos do Google Play Protect,"
    echo "assine o APK com a keystore oficial permanente da Sigre Tech."
  fi
  ./gradlew assembleRelease --no-daemon
  ls -lh app/build/outputs/apk/release/
else
  ./gradlew assembleDebug --no-daemon
  ls -lh app/build/outputs/apk/debug/
fi
