/* MPL-2.0: opt-in normalized IMAGE readback masking. */
#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace CloakfoxImageReadback {
namespace detail {
// Khronos format/type values keep this helper independent of GL headers.
constexpr uint32_t kRed = 0x1903, kRG = 0x8227, kRGB = 0x1907;
constexpr uint32_t kRGBA = 0x1908, kBGRA = 0x80e1;
constexpr uint32_t kUnsignedByte = 0x1401;
constexpr uint32_t k565 = 0x8363, k4444 = 0x8033, k5551 = 0x8034;

inline uint32_t Advance(uint32_t state, uint32_t pixels) noexcept {
  uint32_t multiplier = 1664525u, increment = 1013904223u;
  while (pixels) {
    if (pixels & 1u) state = state * multiplier + increment;
    increment *= multiplier + 1u;
    multiplier *= multiplier;
    pixels >>= 1;
  }
  return state;
}

inline uint32_t MaskComponent(uint32_t value, uint32_t maximum,
                              bool increase) noexcept {
  if (!value) return 0;
  return increase ? (value < maximum ? value + 1 : value)
                  : (value > 1 ? value - 1 : value);
}
}  // namespace detail

// Only normalized color IMAGE layouts are supported. Integer and float
// readbacks must retain their separate policy; this is not an exact compute path.
inline size_t BytesPerPixel(uint32_t format, uint32_t type) noexcept {
  using namespace detail;
  if (type == kUnsignedByte) {
    switch (format) {
      case kRed: return 1;
      case kRG: return 2;
      case kRGB: return 3;
      case kRGBA:
      case kBGRA: return 4;
      default: return 0;
    }
  }
  if ((format == kRGB && type == k565) ||
      (format == kRGBA && (type == k4444 || type == k5551))) {
    return 2;
  }
  return 0;
}

// Caller supplies a writable row of byteLength bytes, excluding row padding.
// Opt-in IMAGE masking changes visual color values by at most one component
// level. Preserve zeroes and alpha. Byte colors follow existing canvas masking
// for every alpha value; packed translucent pixels remain exact. Each complete
// logical pixel advances the canvas LCG once, including skipped pixels. Source
// pixel indices wrap modulo the LCG's 2^32 period; skip-ahead takes O(32) work.
inline void ApplyRow(uint8_t* data, size_t byteLength, uint32_t format,
                     uint32_t type, uint32_t seed,
                     uint32_t firstPixel) noexcept {
  using namespace detail;
  const size_t bpp = BytesPerPixel(format, type);
  if (!data || !seed || !bpp || byteLength < bpp) return;
  uint32_t state = Advance(seed, firstPixel);
  // A nonzero seed can advance to zero: only the original seed disables noise.
  for (size_t pixels = byteLength / bpp; pixels; --pixels, data += bpp) {
    state = state * 1664525u + 1013904223u;
    if (!(state & 0x40000000u)) continue;
    const bool increase = (state & 0x80000000u) != 0;
    if (type == kUnsignedByte) {
      const size_t colors = bpp == 4 ? 3 : bpp;
      for (size_t c = 0; c < colors; ++c) {
        data[c] = static_cast<uint8_t>(MaskComponent(data[c], 255, increase));
      }
      continue;
    }
    // Typed arrays use native endian words. memcpy also supports unaligned rows.
    uint16_t word;
    std::memcpy(&word, data, sizeof(word));
    const uint32_t alphaMask = type == k565 ? 0 : type == k4444 ? 15 : 1;
    if ((word & alphaMask) != alphaMask) continue;
    const unsigned shifts565[] = {11, 5, 0};
    const unsigned shifts4444[] = {12, 8, 4};
    const unsigned shifts5551[] = {11, 6, 1};
    const unsigned* shifts = type == k565 ? shifts565
                             : type == k4444 ? shifts4444 : shifts5551;
    uint32_t result = word;
    for (unsigned c = 0; c < 3; ++c) {
      const uint32_t maximum = type == k4444 ? 15 :
                               type == k565 && c == 1 ? 63 : 31;
      const uint32_t value = (word >> shifts[c]) & maximum;
      result = (result & ~(maximum << shifts[c])) |
               (MaskComponent(value, maximum, increase) << shifts[c]);
    }
    word = static_cast<uint16_t>(result);
    std::memcpy(data, &word, sizeof(word));
  }
}
}  // namespace CloakfoxImageReadback
