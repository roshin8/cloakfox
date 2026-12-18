/* MPL-2.0: resolve an immutable worklet privacy key on the owning main thread. */
#pragma once
#include "CloakfoxAudioWorkletMask.hpp"
#include "CloakfoxSiteSeed.hpp"

namespace CloakfoxSiteSeed {
inline CloakfoxAudioWorklet::Mask AudioWorkletMaskForDocument(
    mozilla::dom::Document* doc) {
  using CloakfoxAudioWorklet::Mask;
  if (!mozilla::StaticPrefs::cloakfox_enabled() ||
      (doc && doc->NodePrincipal()->IsSystemPrincipal())) return Mask::Native();
  if (!doc) return Mask::Unavailable();
  const uint32_t owner = doc->NodePrincipal()->OriginAttributesRef().mUserContextId;
  const auto cfg = ExactConfig(owner);
  const auto seed = cfg.find("audio:seed");
  if (seed == cfg.end() || !seed->is_number_unsigned() ||
      seed->get<uint64_t>() > UINT32_MAX) return Mask::Unavailable();
  if (!seed->get<uint32_t>()) return Mask::Native();
  auto* settings = doc->CookieJarSettings();
  if (!settings) return Mask::Unavailable();
  if (!PolicyAllows(cfg, "audio", settings)) return Mask::Native();
  const auto secretValue = cfg.find("fingerprint:secret");
  if (secretValue == cfg.end() || !secretValue->is_string())
    return Mask::Unavailable();
  const auto secret = secretValue->get<std::string>();
  if (!ValidSecret(secret)) return Mask::Unavailable();
  nsAutoString partition;
  if (NS_FAILED(settings->GetPartitionKey(partition))) return Mask::Unavailable();
  auto message = Message("audio:seed", seed->get<uint32_t>(),
      std::string(NS_ConvertUTF16toUTF8(partition).get()));
  if (message.empty()) return Mask::Unavailable();
  message += "\nworklet-mask-v2\nowner:" + std::to_string(owner);
  message = ScopedMessage(message, settings);
  if (message.empty()) return Mask::Unavailable();
  mozilla::HMAC hmac;
  if (NS_FAILED(hmac.Begin(SEC_OID_SHA256,
          mozilla::Span(reinterpret_cast<const uint8_t*>(secret.data()), secret.size()))) ||
      NS_FAILED(hmac.Update(reinterpret_cast<const uint8_t*>(message.data()), message.size())))
    return Mask::Unavailable();
  nsTArray<uint8_t> digest;
  if (NS_FAILED(hmac.End(digest)) || digest.Length() != 32)
    return Mask::Unavailable();
  std::array<uint64_t, 2> key{};
  for (size_t i = 0; i < 16; ++i)
    key[i / 8] = (key[i / 8] << 8) | uint64_t(digest[i]);
  return Mask::Protected(key);
}
}  // namespace CloakfoxSiteSeed
