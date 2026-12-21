// Standalone Android test. Build with NDK clang++ -O2 -std=c++17 and link
// -landroid -llog -lEGL -lGLESv2 -ldl. Put the matching APK's FFmpeg and
// libc++_shared libraries on LD_LIBRARY_PATH. No installed app is needed.
#include "../../native-src/android/jni/vega/vega_ffmpeg_video.cpp"
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>

#define CHECK(expr) do { if (!(expr)) { \
  fprintf(stderr, "Failed at %d: %s (GL %x, EGL %x)\n", __LINE__, #expr, glGetError(), eglGetError()); \
  exit(1); \
} } while (0)

struct TestFrame {
  AVFrameCompat frame{};
  std::vector<uint8_t> planes[3];
  const int bytes;

  TestFrame(int width, int height, bool tenBit) : bytes(tenBit ? 2 : 1) {
    frame.width = width;
    frame.height = height;
    frame.format = tenBit ? g_ff.yuv420p10le : g_ff.yuv420p;
    for (int i = 0; i < 3; ++i) {
      const int stride = ((i ? (width + 1) / 2 : width) * bytes + 64 + 31) & ~31;
      planes[i].resize(stride * (i ? (height + 1) / 2 : height) + 64, 0xff);
      frame.data[i] = planes[i].data();
      frame.linesize[i] = stride;
    }
  }

  // Use varying pixels for timing so uniform-color compression cannot dominate.
  void pattern() {
    uint32_t seed = 123;
    for (int i = 0; i < 3; ++i) {
      for (size_t j = 0; j < planes[i].size(); j += bytes) {
        seed = seed * 1664525u + 1013904223u;
        planes[i][j] = seed >> 24;
        if (bytes == 2) planes[i][j + 1] = (seed >> 22) & 3;
      }
    }
  }

  void fill(int y, int u, int v) {
    const int values[] = {y, u, v};
    for (int i = 0; i < 3; ++i) {
      const int width = i ? (frame.width + 1) / 2 : frame.width;
      const int height = i ? (frame.height + 1) / 2 : frame.height;
      for (int row = 0; row < height; ++row) {
        auto* dest = frame.data[i] + row * frame.linesize[i];
        if (bytes == 1) std::fill_n(dest, width, values[i]);
        else std::fill_n(reinterpret_cast<uint16_t*>(dest), width, values[i] * 4);
      }
    }
  }
};

void checkColor(RendererContext& ctx, TestFrame& sample, int matrix, bool full,
                int y, int u, int v, int r, int g, int b) {
  sample.fill(y, u, v);
  glViewport(0, 0, sample.frame.width, sample.frame.height);
  CHECK(drawFrame(&ctx, &sample.frame, matrix, full));
  CHECK(ctx.yuv.format == sample.frame.format);
  uint8_t pixel[4]{};
  glReadPixels(sample.frame.width - 1, 0, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, pixel);
  CHECK(glGetError() == GL_NO_ERROR);
  if (abs(pixel[0] - r) > 3 || abs(pixel[1] - g) > 3 || abs(pixel[2] - b) > 3) {
    fprintf(stderr, "Expected %d %d %d, got %d %d %d\n", r, g, b, pixel[0], pixel[1], pixel[2]);
    exit(1);
  }
}

double measure(RendererContext& ctx, TestFrame& sample, bool gpu) {
  GLuint saved = ctx.yuv.program;
  if (!gpu) ctx.yuv.program = 0;
  glViewport(0, 0, sample.frame.width, sample.frame.height);
  for (int i = 0; i < 8; ++i) CHECK(drawFrame(&ctx, &sample.frame, 601, false));
  glFinish();
  constexpr int count = 60;
  auto start = std::chrono::steady_clock::now();
  for (int i = 0; i < count; ++i) {
    CHECK(drawFrame(&ctx, &sample.frame, 601, false));
    glFinish();
  }
  auto elapsed = std::chrono::steady_clock::now() - start;
  CHECK(glGetError() == GL_NO_ERROR);
  if (gpu) CHECK(ctx.yuv.format == sample.frame.format && ctx.yuv.width == sample.frame.width);
  ctx.yuv.program = saved;
  return std::chrono::duration<double, std::milli>(elapsed).count() / count;
}

int main() {
  CHECK(ensureFfmpegLoaded(nullptr, nullptr));
  RendererContext ctx;
  ctx.eglDisplay = eglGetDisplay(EGL_DEFAULT_DISPLAY);
  CHECK(eglInitialize(ctx.eglDisplay, nullptr, nullptr));
  EGLint cfg[] = {EGL_SURFACE_TYPE, EGL_PBUFFER_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT,
                  EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE};
  EGLint count = 0;
  CHECK(eglChooseConfig(ctx.eglDisplay, cfg, &ctx.eglConfig, 1, &count) && count);
  EGLint attrs[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE};
  ctx.eglContext = eglCreateContext(ctx.eglDisplay, ctx.eglConfig, EGL_NO_CONTEXT, attrs);
  EGLint size[] = {EGL_WIDTH, 1920, EGL_HEIGHT, 1080, EGL_NONE};
  ctx.eglSurface = eglCreatePbufferSurface(ctx.eglDisplay, ctx.eglConfig, size);
  CHECK(eglMakeCurrent(ctx.eglDisplay, ctx.eglSurface, ctx.eglSurface, ctx.eglContext));
  CHECK(createGlProgram(&ctx) && ctx.yuv.program);
  printf("%s norm16=%d\n", glGetString(GL_RENDERER), ctx.yuv.norm16);
  for (bool ten : {false, true}) {
    TestFrame sample(65, 33, ten);
    if (ten && ctx.yuv.norm16) {
      checkColor(ctx, sample, 709, false, 63, 102, 240, 255, 0, 0);
      // Exercise the GLES 3 fallback even on devices that expose R16.
      ctx.yuv.norm16 = false;
      ctx.yuv.format = -1;
    }
    checkColor(ctx, sample, 709, false, 16, 128, 128, 0, 0, 0);
    checkColor(ctx, sample, 709, false, 235, 128, 128, 255, 255, 255);
    checkColor(ctx, sample, 709, false, 63, 102, 240, 255, 0, 0);
    checkColor(ctx, sample, 601, false, 145, 54, 34, 0, 255, 0);
    checkColor(ctx, sample, 2020, false, 74, 97, 240, 255, 0, 0);
    checkColor(ctx, sample, 601, true, 29, 255, 107, 0, 0, 255);
    // Switch from padded to tightly packed planes without changing texture size.
    for (int i = 0; i < 3; ++i) sample.frame.linesize[i] = (i ? 33 : 65) * sample.bytes;
    checkColor(ctx, sample, 709, false, 63, 102, 240, 255, 0, 0);
    sample.frame.linesize[0] *= -1;
    CHECK(!uploadYuv(ctx.yuv, &sample.frame, 709, false));
    TestFrame hd(1920, 1080, ten);
    hd.pattern();
    double old = measure(ctx, hd, false);
    double direct = measure(ctx, hd, true);
    direct += measure(ctx, hd, true);
    old += measure(ctx, hd, false);
    printf("%d-bit 1080p colors passed. RGBA %.3f ms/frame, YUV %.3f ms/frame\n",
           ten ? 10 : 8, old / 2, direct / 2);
  }
  if (ctx.swsCtx) g_ff.sws_freeContext(ctx.swsCtx);
  detachSurface(nullptr, &ctx);
}
