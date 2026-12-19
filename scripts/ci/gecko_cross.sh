#!/usr/bin/env bash
# Ubuntu x86_64 host, macOS ARM64 target. Only run on the ephemeral CI host.
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_OS" == Linux && "$BUILD_TARGET" == macos,arm64 ]]
cd firefox-src
grep -Fxq 'ac_add_options --target=aarch64-apple-darwin' mozconfig
mkdir -p "$MOZBUILD_STATE_PATH"
# Firefox 159 taskcluster/kinds/toolchain/macos-sdk.yml, also used by Camoufox.
# Mozilla's unpacker verifies the SHA512 before extracting Apple's SDK.
sdk="$MOZBUILD_STATE_PATH/MacOSX26.5.sdk"
digest=5db8b5a06a489a7d3ec587ebb7e01be55163128029923fc24edcad47faecd67830193c0d91e2643ee0e92f2ccca37adf20e4c42cf8de5784666f8663638b5cc5
grep -Fq "$digest" taskcluster/kinds/toolchain/macos-sdk.yml
env -u MOZ_AUTOMATION ./mach --no-interactive python --virtualenv build \
  taskcluster/scripts/misc/unpack-sdk.py \
  https://swcdn.apple.com/content/downloads/09/08/047-91568-A_Y1CFZWQCD4/4xekpyz43i26dbp4enxfro8eb1q7wiujh5/CLTools_macOSNMOS_SDK.pkg \
  "$digest" Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk "$sdk"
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
  echo "macOS 26.5 SDK package SHA512 $digest"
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
