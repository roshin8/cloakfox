/* MPL-2.0: protocol shared by the native and privileged actor site seeds. */
#pragma once
#include <cstdint>
#include <array>
#include <optional>
#include <string>

namespace CloakfoxSiteSeed {
inline std::string CanonicalSiteKey(std::string key) {
  // CookieJarSettings has already performed PSL, IP and opaque-origin handling.
  // Never derive a fallback from a frame or worker's own tracker origin.
  if (key.size() == 44 && key.substr(36) == ".mozilla" &&
      key.substr(0, 36).find_first_not_of("0123456789abcdefABCDEF-") == std::string::npos) return key;
  if (key.size() < 5 || key.front() != '(' || key.back() != ')') return "";
  if (key.size() > 3 && key.substr(key.size() - 3) == ",f)") key.erase(key.size() - 3, 2);
  const auto comma = key.find(',');
  if (comma == std::string::npos || comma < 2 || comma + 2 >= key.size()) return "";
  const auto scheme = key.substr(1, comma - 1);
  if (scheme[0] < 'a' || scheme[0] > 'z' ||
      scheme.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789+.-") != std::string::npos) return "";
  const auto host = key.substr(comma + 1, key.size() - comma - 2);
  if (host.find_first_of("(), \t\r\n\v\f") != std::string::npos) return "";
  return key;
}
inline std::string Message(const std::string& vector, uint32_t baseSeed,
                           const std::string& partitionKey) {
  const auto site = CanonicalSiteKey(partitionKey);
  if (!baseSeed || site.empty() || vector.empty() ||
      vector.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:_-") != std::string::npos) return "";
  return "cloakfox-site-v1\n" + vector + "\n" + std::to_string(baseSeed) + "\n" + site;
}
// Normal message bytes are unchanged. Private UUID roots are parent-owned,
// live only for the private session, and never exposed as a website property.
inline std::string ScopeMessage(const std::string& message,
                                 const std::string& privateKey) {
  if (message.empty() || privateKey.empty()) return message;
  if (privateKey.size() != 38 || privateKey.front() != '{' || privateKey.back() != '}') return "";
  for (size_t i = 1; i < 37; ++i) {
    const bool dash = i == 9 || i == 14 || i == 19 || i == 24;
    const char c = privateKey[i];
    const bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
    if (dash ? c != '-' : !hex) return "";
  }
  return message + "\nprivate-v1\n" + privateKey;
}
inline bool ValidSecret(const std::string& secret) {
  return secret.size() == 44 && secret.back() == '=' &&
    secret.substr(0, 43).find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/") == std::string::npos;
}
inline uint32_t SeedFromDigest(const uint8_t* digest) {
  const auto seed = (uint32_t(digest[0]) << 24) | (uint32_t(digest[1]) << 16) |
                    (uint32_t(digest[2]) << 8) | uint32_t(digest[3]);
  return seed ? seed : 1;
}
// Owner tokens are internal surface policy identifiers, not page-visible seeds.
// A disabled extraction seed still needs an unambiguous scope identity.
inline std::string CanvasOwnerMessage(uint32_t baseSeed,
                                      const std::string& partitionKey) {
  const auto site = CanonicalSiteKey(partitionKey);
  return site.empty() ? std::string() : "cloakfox-canvas-owner-v1\n" +
      std::to_string(baseSeed) + "\n" + site;
}
inline std::optional<std::array<uint64_t, 2>> CanvasOwnerFromDigest(
    const uint8_t* digest, size_t length) {
  if (!digest || length != 32) return std::nullopt;
  std::array<uint64_t, 2> owner{};
  for (size_t i = 0; i < 16; ++i) owner[i / 8] =
      (owner[i / 8] << 8) | uint64_t(digest[i]);
  if (!owner[0] && !owner[1]) return std::nullopt;
  return owner;
}
} // namespace CloakfoxSiteSeed
