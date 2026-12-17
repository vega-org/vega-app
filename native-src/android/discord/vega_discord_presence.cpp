// Discord Rich Presence bridge for Vega (Android, direct RPC mode).
// Talks to the Discord app installed on the device; no OAuth or Connect() call.
#define DISCORDPP_IMPLEMENTATION
#include <discordpp.h>

#include <android/log.h>
#include <jni.h>

#include <memory>
#include <mutex>
#include <string>
#include <utility>

namespace {
constexpr const char *kTag = "VegaDiscord";
std::mutex gMutex;
std::shared_ptr<discordpp::Client> gClient;

std::string toString(JNIEnv *env, jstring value) {
  if (value == nullptr) return {};
  const char *chars = env->GetStringUTFChars(value, nullptr);
  std::string out = chars ? chars : "";
  if (chars) env->ReleaseStringUTFChars(value, chars);
  return out;
}

std::shared_ptr<discordpp::Client> client(jlong applicationId) {
  if (!gClient) {
    gClient = std::make_shared<discordpp::Client>();
    gClient->AddLogCallback(
        [](std::string message, discordpp::LoggingSeverity severity) {
          const int prio = severity >= discordpp::LoggingSeverity::Error
                               ? ANDROID_LOG_ERROR
                               : ANDROID_LOG_WARN;
          __android_log_print(prio, kTag, "SDK: %s", message.c_str());
        },
        discordpp::LoggingSeverity::Warning);
    gClient->SetApplicationId(static_cast<uint64_t>(applicationId));
  }
  return gClient;
}
}  // namespace

#define VEGA_JNI(name) Java_com_vega_DiscordPresenceModule_##name

extern "C" JNIEXPORT void JNICALL VEGA_JNI(nativeSetActivity)(
    JNIEnv *env, jclass, jlong applicationId, jstring details, jstring state,
    jstring largeImage, jstring largeText, jstring smallImage,
    jstring smallText, jstring buttonLabel, jstring buttonUrl,
    jlong startSeconds, jlong endSeconds) {
  std::lock_guard<std::mutex> lock(gMutex);
  auto c = client(applicationId);

  discordpp::Activity activity;
  activity.SetName("Vega");
  activity.SetType(discordpp::ActivityTypes::Watching);

  const auto detailsText = toString(env, details);
  const auto stateText = toString(env, state);
  if (detailsText.size() >= 2) activity.SetDetails(detailsText);
  if (stateText.size() >= 2) activity.SetState(stateText);

  const auto lImage = toString(env, largeImage);
  const auto lText = toString(env, largeText);
  const auto sImage = toString(env, smallImage);
  const auto sText = toString(env, smallText);
  const bool hasLarge = !lImage.empty() && lImage.size() <= 300;
  const bool hasSmall = !sImage.empty() && sImage.size() <= 300;
  if (hasLarge || hasSmall) {
    discordpp::ActivityAssets assets;
    if (hasLarge) {
      assets.SetLargeImage(lImage);
      if (lText.size() >= 2) assets.SetLargeText(lText);
    }
    if (hasSmall) {
      assets.SetSmallImage(sImage);
      if (sText.size() >= 2) assets.SetSmallText(sText);
    }
    activity.SetAssets(assets);
  }

  const auto bLabel = toString(env, buttonLabel);
  const auto bUrl = toString(env, buttonUrl);
  if (!bLabel.empty() && bLabel.size() <= 32 && !bUrl.empty() &&
      bUrl.size() <= 512 &&
      (bUrl.rfind("https://", 0) == 0 || bUrl.rfind("http://", 0) == 0)) {
    discordpp::ActivityButton button;
    button.SetLabel(bLabel);
    button.SetUrl(bUrl);
    activity.AddButton(std::move(button));
  }

  auto toMillis = [](jlong value) -> uint64_t {
    if (value <= 0) return 0ULL;
    const uint64_t raw = static_cast<uint64_t>(value);
    return value < 100000000000LL ? raw * 1000ULL : raw;
  };
  if (startSeconds > 0 || endSeconds > 0) {
    discordpp::ActivityTimestamps timestamps;
    if (startSeconds > 0) timestamps.SetStart(toMillis(startSeconds));
    if (endSeconds > 0) timestamps.SetEnd(toMillis(endSeconds));
    activity.SetTimestamps(timestamps);
  }

  __android_log_print(
      ANDROID_LOG_INFO, kTag,
      "Sending RPC details='%s' state='%s' largeImage='%s' smallImage='%s' button='%s'",
      detailsText.c_str(), stateText.c_str(), lImage.c_str(), sImage.c_str(),
      bLabel.c_str());

  c->UpdateRichPresence(std::move(activity), [](const discordpp::ClientResult &result) {
    if (result.Successful()) {
      __android_log_print(ANDROID_LOG_INFO, kTag, "Rich Presence updated");
    } else {
      __android_log_print(ANDROID_LOG_WARN, kTag, "Rich Presence failed: %s",
                          result.Error().c_str());
    }
  });
}

extern "C" JNIEXPORT void JNICALL VEGA_JNI(nativeClearActivity)(JNIEnv *, jclass) {
  std::lock_guard<std::mutex> lock(gMutex);
  if (gClient) gClient->ClearRichPresence();
}

extern "C" JNIEXPORT void JNICALL VEGA_JNI(nativeRunCallbacks)(JNIEnv *, jclass) {
  discordpp::RunCallbacks();
}
