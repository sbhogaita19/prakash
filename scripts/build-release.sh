#!/bin/bash
# Builds the signed personal release APK. Run it yourself in Terminal: it asks for the key
# password (hidden) and never stores it. The password is passed to Gradle through the
# environment for this one command only.
set -e
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-$HOME/Desktop/Prakash/tools/jdk-21/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PRAKASH_KEYSTORE="${PRAKASH_KEYSTORE:-$HOME/Desktop/Prakash/keys/prakash-mobile.jks}"
[ -f "$PRAKASH_KEYSTORE" ] || { echo "Key not found: $PRAKASH_KEYSTORE"; exit 1; }
read -rs -p "Key password: " PRAKASH_KEYSTORE_PASSWORD; echo
export PRAKASH_KEYSTORE_PASSWORD
npm run sync
(cd android && ./gradlew assembleRelease)
APK=android/app/build/outputs/apk/release/app-release.apk
node scripts/check-manifest.mjs "$APK"   # fails the build if anything beyond READ_STEPS + the five app permissions is present
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "$APK" | grep -E "Signer #1 certificate (DN|SHA-256)"
echo "Built: $APK"
