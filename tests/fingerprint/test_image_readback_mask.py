"""Compile the production image readback mask and exercise its pixel contracts."""
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

SOURCE = r'''
#include "CloakfoxImageReadback.hpp"
#include <array>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <vector>
using namespace CloakfoxImageReadback;
constexpr uint32_t RED = 0x1903, RG = 0x8227, RGB = 0x1907;
constexpr uint32_t RGBA = 0x1908, BGRA = 0x80e1, UBYTE = 0x1401;
constexpr uint32_t RGB565 = 0x8363, RGBA4444 = 0x8033, RGBA5551 = 0x8034;

void ByteFormats() {
  for (const auto format : {RED, RG, RGB, RGBA, BGRA}) {
    const size_t colors = format == RED ? 1 : format == RG ? 2 : 3;
    const size_t bpp = colors + (format == RGBA || format == BGRA);
    assert(BytesPerPixel(format, UBYTE) == bpp);
    std::vector<uint8_t> raw(8 * bpp, 100);
    if (bpp == 4) for (size_t i = 3; i < raw.size(); i += bpp) raw[i] = 255;
    auto data = raw, repeat = raw;
    ApplyRow(data.data(), data.size(), format, UBYTE, 1, 0);
    ApplyRow(repeat.data(), repeat.size(), format, UBYTE, 1, 0);
    assert(data == repeat && data != raw);
    // Independent fixture: seed 1 changes only pixels 1, 5 (down), 6 (up).
    const uint8_t expected[] = {100, 99, 100, 100, 100, 99, 101, 100};
    for (size_t p = 0; p < 8; ++p) {
      for (size_t c = 0; c < colors; ++c) assert(data[p*bpp+c] == expected[p]);
      if (bpp == 4) assert(data[p*bpp+3] == 255);
    }
    for (uint32_t first : {1u, 6u}) {
      // Exercise every component level and each alpha byte, not just midrange.
      for (unsigned value = 0; value <= 255; ++value) {
        std::array<uint8_t, 6> pixel = {77, 0, 1, 255, 255, 88};
        for (size_t c = 0; c < colors; ++c) pixel[c+1] = uint8_t(value);
        if (bpp == 4) pixel[4] = 255;
        const auto original = pixel;
        ApplyRow(pixel.data()+1, bpp, format, UBYTE, 1, first);
        assert(pixel[0] == 77 && pixel[bpp+1] == original[bpp+1]);
        for (size_t c = 0; c < colors; ++c) {
          const unsigned actual = pixel[c+1];
          const unsigned want = value == 0 ? 0 : first == 1 ?
              (value == 1 ? 1 : value-1) : (value == 255 ? 255 : value+1);
          assert(actual == want);
        }
        if (bpp == 4) {
          assert(pixel[4] == 255);
          for (unsigned alpha = 0; alpha < 255; ++alpha) {
            pixel = original; pixel[4] = uint8_t(alpha);
            ApplyRow(pixel.data()+1, bpp, format, UBYTE, 1, first);
            assert(pixel[4] == alpha);
            for (size_t c = 0; c < colors; ++c) {
              const unsigned want = value == 0 ? 0 : first == 1 ?
                  (value == 1 ? 1 : value-1) : (value == 255 ? 255 : value+1);
              assert(pixel[c+1] == want);
            }
          }
        }
      }
    }
    // Skipped clear/translucent pixels still consume one RNG step.
    auto mixed = raw;
    for (size_t c = 0; c < colors; ++c) mixed[c] = 0;
    if (bpp == 4) mixed[3] = 12;
    const auto first = mixed;
    ApplyRow(mixed.data(), mixed.size(), format, UBYTE, 1, 0);
    for (size_t c = 0; c < bpp; ++c) assert(mixed[c] == first[c]);
    for (size_t c = 0; c < colors; ++c) assert(mixed[bpp+c] == 99);
    // The final incomplete pixel and adjacent sentinel must remain exact.
    std::vector<uint8_t> padded(bpp*2, 100);
    if (bpp == 4) padded[3] = 255;
    const auto before = padded;
    ApplyRow(padded.data(), bpp*2-1, format, UBYTE, 1, 6);
    for (size_t i = bpp; i < padded.size(); ++i) assert(padded[i] == before[i]);
  }
}

void PackedFormats() {
  for (const auto type : {RGB565, RGBA4444, RGBA5551}) {
    const auto format = type == RGB565 ? RGB : RGBA;
    assert(BytesPerPixel(format, type) == 2);
    const unsigned alphaMask = type == RGB565 ? 0 : type == RGBA4444 ? 15 : 1;
    const std::array<unsigned, 3> shifts = type == RGB565 ?
        std::array<unsigned,3>{11,5,0} : type == RGBA4444 ?
        std::array<unsigned,3>{12,8,4} : std::array<unsigned,3>{11,6,1};
    const std::array<unsigned, 3> maxima = type == RGB565 ?
        std::array<unsigned,3>{31,63,31} : type == RGBA4444 ?
        std::array<unsigned,3>{15,15,15} : std::array<unsigned,3>{31,31,31};
    for (uint32_t first : {1u, 6u}) for (unsigned value = 0; value <= 65535; ++value) {
      // Intentionally unaligned words, native endianness, and odd trailing byte.
      std::array<uint8_t, 5> bytes = {77,0,0,88,99};
      const auto word = uint16_t(value);
      std::memcpy(bytes.data()+1, &word, sizeof(word));
      ApplyRow(bytes.data()+1, 3, format, type, 1, first);
      assert(bytes[0] == 77 && bytes[3] == 88 && bytes[4] == 99);
      uint16_t actual;
      std::memcpy(&actual, bytes.data()+1, sizeof(actual));
      assert((actual & alphaMask) == (word & alphaMask));
      if ((word & alphaMask) != alphaMask) { assert(actual == word); continue; }
      for (size_t c = 0; c < 3; ++c) {
        const unsigned before = (word >> shifts[c]) & maxima[c];
        const unsigned after = (actual >> shifts[c]) & maxima[c];
        const unsigned want = before == 0 ? 0 : first == 1 ?
            (before == 1 ? 1 : before-1) : (before == maxima[c] ? before : before+1);
        assert(after == want);
      }
    }
  }
}

void SkipAhead() {
  std::vector<uint8_t> whole(4096*4, 100);
  for (size_t i = 3; i < whole.size(); i += 4) whole[i] = 255;
  ApplyRow(whole.data(), whole.size(), RGBA, UBYTE, 1, 0);
  for (uint32_t first : {0u,1u,6u,15u,128u,1023u,4000u}) {
    std::vector<uint8_t> part(17*4, 100);
    for (size_t i = 3; i < part.size(); i += 4) part[i] = 255;
    ApplyRow(part.data(), part.size(), RGBA, UBYTE, 1, first);
    assert(std::memcmp(part.data(), whole.data()+first*4, part.size()) == 0);
  }
  uint8_t pixel = 100;
  ApplyRow(&pixel, 1, RED, UBYTE, 1, 0x80000006u);
  assert(pixel == 99);
  pixel = 100;
  ApplyRow(&pixel, 1, RED, UBYTE, 0x12345678u, 0xfffffffeu);
  assert(pixel == 101);
  // Advancing this nonzero seed once gives zero: zero is valid internal state.
  uint8_t pixels[] = {100,100};
  ApplyRow(pixels, 2, RED, UBYTE, 0x25d60fe5u, 1);
  assert(pixels[0] == 100 && pixels[1] == 99);
}

void NoOps() {
  const std::array<uint8_t, 8> raw = {0,1,127,255,30,40,50,255};
  for (const auto format : {RED,RG,RGB,RGBA,BGRA,0x8d94u,0x8228u,0x8d98u,0x1906u,0u}) {
    for (const auto type : {UBYTE,RGB565,RGBA4444,RGBA5551,0x1400u,0x1403u,0x1406u,0x140bu,0x8035u,0x8367u,0u}) {
      size_t expected = 0;
      if (type == UBYTE) {
        if (format == RED) expected = 1;
        else if (format == RG) expected = 2;
        else if (format == RGB) expected = 3;
        else if (format == RGBA || format == BGRA) expected = 4;
      } else if ((format == RGB && type == RGB565) ||
                 (format == RGBA && (type == RGBA4444 || type == RGBA5551))) {
        expected = 2;
      }
      assert(BytesPerPixel(format, type) == expected);
      if (expected) continue;
      auto data = raw;
      ApplyRow(data.data(), data.size(), format, type, 1, 6);
      assert(data == raw);
    }
  }
  assert(BytesPerPixel(0x8d99, UBYTE) == 0); // RGBA_INTEGER
  assert(BytesPerPixel(RGBA, 0x1406) == 0); // FLOAT
  assert(BytesPerPixel(RGBA, RGB565) == 0);
  assert(BytesPerPixel(RGB, RGBA4444) == 0);
  auto data = raw;
  ApplyRow(data.data(), data.size(), RGBA, UBYTE, 0, 6);
  assert(data == raw);
  ApplyRow(data.data(), 0, RGBA, UBYTE, 1, 6);
  assert(data == raw);
  ApplyRow(nullptr, 16, RGBA, UBYTE, 1, 6);
}

int main() { ByteFormats(); PackedFormats(); SkipAhead(); NoOps(); }
'''


class ImageReadbackMask(unittest.TestCase):
    def test_native_pixel_contracts(self):
        with tempfile.TemporaryDirectory(prefix="image-readback-mask-") as tmp:
            path = Path(tmp)
            source = path / "test.cpp"
            source.write_text(SOURCE)
            binary = path / "test"
            build = subprocess.run(
                ["clang++", "-std=c++17", "-O2", "-Wall", "-Wextra", "-Werror",
                 "-fsanitize=address,undefined", "-I", str(ROOT / "additions/cloakcfg"),
                 str(source), "-o", str(binary)], capture_output=True, text=True,
            )
            self.assertEqual(build.returncode, 0, build.stderr)
            run = subprocess.run([str(binary)], capture_output=True, text=True, timeout=10)
            self.assertEqual(run.returncode, 0, run.stderr)


if __name__ == "__main__":
    unittest.main()
