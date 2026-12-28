#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

BUILD_TYPE="${1:-debug}"

if ! command -v java >/dev/null 2>&1; then
  echo "Erro: Java 17 (JDK) não encontrado. Instale o JDK 17 antes de compilar o APK."
  exit 1
fi

if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  echo "Erro: ANDROID_HOME ou ANDROID_SDK_ROOT não está definido."
  exit 1
fi

if [[ ! -x "./gradlew" ]]; then
  if command -v gradle >/dev/null 2>&1; then
    echo "A gerar Gradle Wrapper..."
    gradle wrapper --gradle-version 8.7
  else
    echo "Erro: ./gradlew não existe e o Gradle não está instalado."
    exit 1
  fi
fi

if [[ "$BUILD_TYPE" == "release" ]]; then
  ./gradlew assembleRelease
  echo "APK release gerado em: $SCRIPT_DIR/app/build/outputs/apk/release/"
else
  ./gradlew assembleDebug
  echo "APK debug gerado em: $SCRIPT_DIR/app/build/outputs/apk/debug/app-debug.apk"
fi
