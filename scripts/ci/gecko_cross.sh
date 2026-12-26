#!/usr/bin/env bash
# Ubuntu x86_64 host, macOS ARM64 target. Only run on the ephemeral CI host.
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_OS" == Linux && "$BUILD_TARGET" == macos,arm64 ]]
cd firefox-src
grep -Fxq 'ac_add_options --target=aarch64-apple-darwin' mozconfig
mkdir -p "$MOZBUILD_STATE_PATH"
# Firefox 162 requires SDK 27.2 or newer. Apple retired the upstream 27.2
# URL. Pin the signed CLT 27.3 package (Apple catalog product 142-28105)
# independently and let Mozilla's unpacker verify the whole archive.
grep -Fq 'macosx64-sdk-27.2:' taskcluster/kinds/toolchain/macos-sdk.yml
sdk="$MOZBUILD_STATE_PATH/MacOSX27.3.sdk"
digest=7f35eb3f73b74a8ec729568a4df39e68d7d917da2be21c96c518308c7da9cf3cc10dc20160b00558462423a5040fcac66988b0457c05aaa101df700d45390998
env -u MOZ_AUTOMATION ./mach --no-interactive python --virtualenv build \
  taskcluster/scripts/misc/unpack-sdk.py \
  https://swcdn.apple.com/content/downloads/08/36/142-28105-A_F0FG4R1Z8A/izhlhjech0hbdntjjczgxtbxekul3hbw4l/CLTools_macOSNMOS_SDK.pkg \
  "$digest" Library/Developer/CommandLineTools/SDKs/MacOSX27.3.sdk "$sdk"
test -s "$sdk/SDKSettings.plist"
cat >> mozconfig <<OPTIONS
ac_add_options --with-macos-sdk="$sdk"
ac_add_options --enable-linker=lld
ac_add_options --disable-debug-symbols
ac_add_options --with-ccache=ccache
OPTIONS

# Use the Linux toolchain selected by this Firefox revision, including ld64.lld.
mkdir .tools-gecko
cd .tools-gecko
python3 ../mach artifact toolchain --from-build linux64-clang linux64-cbindgen \
  --cache-dir "$MOZBUILD_STATE_PATH/toolchains" --artifact-manifest gecko-clang-artifact.json
{
  echo "macOS 27.3 SDK package SHA512 $digest"
  ./clang/bin/clang --version
  ./clang/bin/ld64.lld --version
  ./cbindgen/cbindgen --version
  rustc --version
} | tee toolchain.txt
{
  echo "CC=$PWD/clang/bin/clang"
  echo "CXX=$PWD/clang/bin/clang++"
  echo "HOST_CC=$PWD/clang/bin/clang"
  echo "HOST_CXX=$PWD/clang/bin/clang++"
  echo "LIBCLANG_PATH=$PWD/clang/lib"
  echo "CBINDGEN=$PWD/cbindgen/cbindgen"
} >> "$GITHUB_ENV"
echo "$PWD/clang/bin" >> "$GITHUB_PATH"
