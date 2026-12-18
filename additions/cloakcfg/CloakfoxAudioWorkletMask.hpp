/* MPL-2.0: bounded worklet input-copy protection; no graph-thread allocation.
 * SipHash-2-4 rounds follow the CC0 reference by Jean-Philippe Aumasson and
 * Daniel J. Bernstein: https://github.com/veorq/SipHash
 * Reference/test-vector revision: 32d067603b93b47828700880649198e0bfbbcffa.
 */
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <limits>

namespace CloakfoxAudioWorklet {
class SipHash24 {
 public:
  explicit SipHash24(const std::array<uint64_t, 2>& key)
      : v0(key[0] ^ UINT64_C(0x736f6d6570736575)),
        v1(key[1] ^ UINT64_C(0x646f72616e646f6d)),
        v2(key[0] ^ UINT64_C(0x6c7967656e657261)),
        v3(key[1] ^ UINT64_C(0x7465646279746573)) {}
  void WriteByte(uint8_t byte) {
    tail |= uint64_t(byte) << (8 * tailLength);
    ++length;
    if (++tailLength == 8) {
      Compress(tail);
      tail = 0;
      tailLength = 0;
    }
  }
  void WriteWord(uint64_t word) {
    if (!tailLength) {
      Compress(word);
      length += 8;
    } else {
      for (unsigned i = 0; i < 8; ++i) WriteByte(uint8_t(word >> (8 * i)));
    }
  }
  uint64_t Finish() {
    Compress(tail | ((length & 255) << 56));
    v2 ^= 255;
    for (unsigned i = 0; i < 4; ++i) Round();
    return v0 ^ v1 ^ v2 ^ v3;
  }
 private:
  static uint64_t Rotate(uint64_t x, unsigned n) {
    return (x << n) | (x >> (64 - n));
  }
  void Round() {
    v0 += v1; v1 = Rotate(v1, 13); v1 ^= v0; v0 = Rotate(v0, 32);
    v2 += v3; v3 = Rotate(v3, 16); v3 ^= v2;
    v0 += v3; v3 = Rotate(v3, 21); v3 ^= v0;
    v2 += v1; v1 = Rotate(v1, 17); v1 ^= v2; v2 = Rotate(v2, 32);
  }
  void Compress(uint64_t word) {
    v3 ^= word; Round(); Round(); v0 ^= word;
  }
  uint64_t v0, v1, v2, v3;
  uint64_t tail = 0, length = 0;
  unsigned tailLength = 0;
};

class Mask {
 public:
  static Mask Native() { return Mask(Mode::Native, {}); }
  static Mask Unavailable() { return Mask(Mode::Unavailable, {}); }
  static Mask Protected(std::array<uint64_t, 2> key) {
    return Mask(Mode::Protected, key);
  }
  bool RequiresProtection() const { return mode != Mode::Native; }

  void Protect(float* data, size_t count, uint64_t frame,
               uint64_t port, uint64_t channel) const {
    if (!data || !count || mode == Mode::Native) return;
    if (mode == Mode::Unavailable) {
      std::fill_n(data, count, 0.0f);
      return;
    }
    // Hash all original samples before mutating any. Metadata fields are
    // separate words, so different frame/port/channel tuples cannot XOR-cancel.
    SipHash24 input(key);
    input.WriteWord(UINT64_C(0x617564696f2d7632));
    input.WriteWord(frame); input.WriteWord(port); input.WriteWord(channel);
    input.WriteWord(count);
    size_t i = 0;
    for (; i + 1 < count; i += 2) {
      uint32_t a, b;
      std::memcpy(&a, data + i, sizeof(a));
      std::memcpy(&b, data + i + 1, sizeof(b));
      input.WriteWord(uint64_t(a) | (uint64_t(b) << 32));
    }
    if (i < count) {
      uint32_t bits; std::memcpy(&bits, data + i, sizeof(bits));
      for (unsigned byte = 0; byte < 4; ++byte)
        input.WriteByte(uint8_t(bits >> (8 * byte)));
    }
    const uint64_t block = input.Finish();
    for (i = 0; i < count; ++i) {
      const float sample = data[i];
      if (!std::isfinite(sample) ||
          std::abs(sample) < std::numeric_limits<float>::min()) continue;
      // A keyed PRF per sample; do not expose an LCG seeded by a truncated hash.
      SipHash24 output(key);
      output.WriteWord(UINT64_C(0x73616d706c652d32));
      output.WriteWord(block); output.WriteWord(i);
      const double uniform = double(output.Finish() >> 11) * 0x1.0p-53;
      const double factor = 1.0 - (0.1 + 0.9 * uniform) * 1e-6;
      const float transformed = float(double(sample) * factor);
      if (std::abs(transformed) >= std::numeric_limits<float>::min())
        data[i] = transformed;
    }
  }
 private:
  enum class Mode { Native, Protected, Unavailable };
  Mask(Mode mode, std::array<uint64_t, 2> key) : mode(mode), key(key) {}
  const Mode mode;
  const std::array<uint64_t, 2> key;
};
}  // namespace CloakfoxAudioWorklet
