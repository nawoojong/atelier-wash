import { MODE_SHADER_CONFIGS } from '../data/pigments';
import { ModeShaderConfig, WatercolorModeId, WatercolorSettings } from '../types/studio';
import { PaletteGamutModel } from './colorScience';

export interface WebGLPassParams {
  sourceKey: string;
  width: number;
  height: number;
  brushScaleRatio: number;
  settings: WatercolorSettings;
  modeOverride?: Partial<ModeShaderConfig>;
}

function resolveModeConfig(params: WebGLPassParams): ModeShaderConfig {
  const base =
    MODE_SHADER_CONFIGS.find((m) => m.id === params.settings.stylePresetId) ??
    MODE_SHADER_CONFIGS[0];
  return params.modeOverride ? { ...base, ...params.modeOverride } : base;
}

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Pass 1A: Sobel Structure Tensor -> Tangent Angle & Coherence (encoded in RGBA8)
const PASS1A_TENSOR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
out vec4 fragColor;

vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

float lumaLinear(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  float jxx = 0.0;
  float jxy = 0.0;
  float jyy = 0.0;

  // 3x3 smoothed Sobel structure tensor in Linear space
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 p = vUv + vec2(float(dx), float(dy)) * uTexel;
      float tl = lumaLinear(toLinear(texture(uSource, p + vec2(-uTexel.x, -uTexel.y)).rgb));
      float tc = lumaLinear(toLinear(texture(uSource, p + vec2(0.0, -uTexel.y)).rgb));
      float tr = lumaLinear(toLinear(texture(uSource, p + vec2(uTexel.x, -uTexel.y)).rgb));
      float ml = lumaLinear(toLinear(texture(uSource, p + vec2(-uTexel.x, 0.0)).rgb));
      float mr = lumaLinear(toLinear(texture(uSource, p + vec2(uTexel.x, 0.0)).rgb));
      float bl = lumaLinear(toLinear(texture(uSource, p + vec2(-uTexel.x, uTexel.y)).rgb));
      float bc = lumaLinear(toLinear(texture(uSource, p + vec2(0.0, uTexel.y)).rgb));
      float br = lumaLinear(toLinear(texture(uSource, p + vec2(uTexel.x, uTexel.y)).rgb));

      float gx = (-tl - 2.0 * ml - bl + tr + 2.0 * mr + br) * 0.25;
      float gy = (-tl - 2.0 * tc - tr + bl + 2.0 * bc + br) * 0.25;

      float w = (dx == 0 && dy == 0) ? 0.25 : 0.09375;
      jxx += gx * gx * w;
      jxy += gx * gy * w;
      jyy += gy * gy * w;
    }
  }

  // Minor eigenvector tangent direction: theta = 0.5 * atan(2*Jxy, Jxx - Jyy) + pi/2
  float angle = 0.5 * atan(2.0 * jxy, jxx - jyy) + 1.5707963;
  vec2 tangent = vec2(cos(angle), sin(angle));

  float trace = jxx + jyy;
  float det = jxx * jyy - jxy * jxy;
  float disc = sqrt(max(0.0, trace * trace * 0.25 - det));
  float l1 = trace * 0.5 + disc;
  float l2 = trace * 0.5 - disc;
  float coherence = (l1 + l2) > 1e-6 ? clamp((l1 - l2) / (l1 + l2 + 1e-6), 0.0, 1.0) : 0.0;

  // Store linear luminance in .a for downstream passes
  float origLum = lumaLinear(toLinear(texture(uSource, vUv).rgb));
  fragColor = vec4(tangent * 0.5 + 0.5, coherence, clamp(origLum, 0.0, 1.0));
}
`;

// Pass 1B: Oriented Anisotropic Kuwahara + Tangent Color-Shape Simplification (Linear Space)
const PASS1B_STROKE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uTensor;
uniform vec2 uTexel;
uniform float uEffectiveRadius;
uniform float uEdgeThreshold;
uniform float uAnisotropy;
out vec4 fragColor;

vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSRGB(vec3 linear) {
  return pow(max(linear, vec3(0.0)), vec3(1.0 / 2.2));
}

float lumaLinear(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec3 centerLin = toLinear(texture(uSource, vUv).rgb);
  vec4 tData = texture(uTensor, vUv);
  vec2 tangent = normalize(tData.rg * 2.0 - 1.0 + vec2(1e-4));
  vec2 normal = vec2(-tangent.y, tangent.x);
  float coh = tData.b;

  float r = clamp(uEffectiveRadius, 1.2, 11.0);
  // Elliptical kernel stretched along brush tangent
  float majorScale = 1.0 + uAnisotropy * (0.45 + 0.85 * coh);
  float minorScale = max(0.45, 1.0 - uAnisotropy * 0.42 * coh);

  // 1) Oriented 4-sector minimum-variance Kuwahara (clean painterly flat washes)
  vec3 bestColor = centerLin;
  float bestVar = 1e9;

  for (int q = 0; q < 4; q++) {
    float sx = (q == 0 || q == 2) ? -1.0 : 1.0;
    float sy = (q < 2) ? -1.0 : 1.0;

    vec3 sumC = vec3(0.0);
    float sumL = 0.0;
    float sumL2 = 0.0;
    float count = 0.0;

    for (int i = 0; i <= 2; i++) {
      for (int j = 0; j <= 2; j++) {
        float u = (float(i) / 2.0) * sx * r * 0.55 * majorScale;
        float v = (float(j) / 2.0) * sy * r * 0.55 * minorScale;
        vec2 offset = (tangent * u + normal * v) * uTexel;
        vec2 sUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));
        vec3 sLin = toLinear(texture(uSource, sUv).rgb);
        float l = lumaLinear(sLin);
        sumC += sLin;
        sumL += l;
        sumL2 += l * l;
        count += 1.0;
      }
    }

    vec3 meanC = sumC / count;
    float meanL = sumL / count;
    float variance = max(0.0, sumL2 / count - meanL * meanL);
    if (variance < bestVar) {
      bestVar = variance;
      bestColor = meanC;
    }
  }

  // 2) Edge-gated elliptical bilateral wash smoothing along tangent
  vec3 smoothSum = centerLin;
  float weightSum = 1.0;
  float rangeSigma2 = max(0.002, uEdgeThreshold * uEdgeThreshold * 2.0);
  float stepR = r * 0.28;

  for (int iy = -2; iy <= 2; iy++) {
    for (int ix = -3; ix <= 3; ix++) {
      if (ix == 0 && iy == 0) continue;
      float u = float(ix) * stepR * majorScale;
      float v = float(iy) * stepR * minorScale;
      vec2 offset = (tangent * u + normal * v) * uTexel;
      vec2 sUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));
      vec3 sLin = toLinear(texture(uSource, sUv).rgb);

      vec3 dc = sLin - centerLin;
      float colorDist2 = dot(dc, dc);
      float spatialW = exp(-float(ix * ix + iy * iy) / 10.0);
      float rangeW = exp(-colorDist2 / rangeSigma2);
      float w = spatialW * rangeW;

      smoothSum += sLin * w;
      weightSum += w;
    }
  }

  vec3 bilateralLin = smoothSum / max(weightSum, 1e-4);

  // Combine directional bilateral wash with crisp Kuwahara brush planes
  float kuwaharaBlend = clamp(0.32 + (1.0 - uEdgeThreshold * 2.2) * 0.25, 0.22, 0.56);
  vec3 washLin = mix(bilateralLin, bestColor, kuwaharaBlend);

  fragColor = vec4(toSRGB(clamp(washLin, 0.0, 1.0)), 1.0);
}
`;

// Pass 2: fBm Domain Warping + Wet-Edge Synthesis + Highlight Margin (Linear Space)
const PASS2_WARP_WETEDGE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uWash;
uniform sampler2D uTensor;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uWarpDispPx;
uniform float uWarpNoiseScale;
uniform float uWetEdgeStrength;
uniform float uHighlightClip;
uniform float uWashTransparency;
out vec4 fragColor;

vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSRGB(vec3 linear) {
  return pow(max(linear, vec3(0.0)), vec3(1.0 / 2.2));
}

float lumaLinear(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm3(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += amp * valueNoise(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspectUv = vUv * (uResolution / min(uResolution.x, uResolution.y));
  float noiseScale = max(10.0, uWarpNoiseScale * 0.35);

  float nx = fbm3(aspectUv * noiseScale + vec2(1.7, 9.2));
  float ny = fbm3(aspectUv * noiseScale + vec2(8.3, 2.8));
  vec2 disp = (vec2(nx, ny) * 2.0 - 1.0) * (uWarpDispPx * uTexel);

  vec2 warpedUV = clamp(vUv + disp, vec2(0.001), vec2(0.999));
  vec3 colorWash = toLinear(texture(uWash, warpedUV).rgb);

  // Gaussian-like blur sigma ~2.0px for authentic drying edge pigment pooling
  vec3 blurWash = vec3(0.0);
  float bWeight = 0.0;
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      float w = exp(-float(dx * dx + dy * dy) / 4.0);
      vec2 sUv = clamp(warpedUV + vec2(float(dx), float(dy)) * uTexel * 1.4, vec2(0.001), vec2(0.999));
      blurWash += toLinear(texture(uWash, sUv).rgb) * w;
      bWeight += w;
    }
  }
  blurWash /= bWeight;

  float lumC = lumaLinear(colorWash);
  float lumB = lumaLinear(blurWash);
  // Pooling occurs right inside darker edges next to lighter areas
  float edgeMask = clamp(abs(lumB - lumC) * 7.5 + max(0.0, lumB - lumC) * 6.0, 0.0, 1.0);

  // Black point anchor: keep bottom 10% shadow areas rich without muddy lift
  float origLum = texture(uTensor, vUv).a;
  float shadowAnchor = smoothstep(0.02, 0.18, origLum);

  colorWash = mix(
    colorWash,
    colorWash * vec3(0.82, 0.80, 0.78),
    edgeMask * uWetEdgeStrength * shadowAnchor
  );

  // Gentle paper wash transparency lift (anchored cleanly away from deep blacks)
  vec3 paperWhiteLin = toLinear(vec3(250.0 / 255.0, 249.0 / 255.0, 247.0 / 255.0));
  colorWash = mix(colorWash, paperWhiteLin, uWashTransparency * shadowAnchor);

  // Paper highlight margin reservation above highlightClip
  float hlMask = smoothstep(uHighlightClip - 0.06, uHighlightClip + 0.02, lumC);
  colorWash = mix(colorWash, paperWhiteLin, hlMask * 0.65);

  fragColor = vec4(toSRGB(clamp(colorWash, 0.0, 1.0)), 1.0);
}
`;

// Pass 3: DoG Ink Lines + Mode Saturation/Contrast + 3D LUT Warmth-Preserving Palette Remap + Dark Wash Relief
const PASS3_INK_PALETTE_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
uniform sampler2D uWetWash;
uniform sampler2D uTensor;
uniform sampler3D uGamutLut;
uniform vec2 uTexel;
uniform float uInkLineStrength;
uniform float uSatBoost;
uniform float uContrastBoost;
uniform float uPaletteBlend;
uniform float uReplaceDarkWash;
out vec4 fragColor;

vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSRGB(vec3 linear) {
  return pow(max(linear, vec3(0.0)), vec3(1.0 / 2.2));
}

float lumaLinear(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float lumaSrgb(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec3 washLin = toLinear(texture(uWetWash, vUv).rgb);

  // Mode Contrast & Saturation in Linear space
  float lum = lumaLinear(washLin);
  vec3 satCol = mix(vec3(lum), washLin, uSatBoost);
  vec3 midGray = vec3(0.214); // 0.5 sRGB in Linear
  vec3 gradedLin = clamp((satCol - midGray) * uContrastBoost + midGray, 0.0, 1.0);

  // Dark Wash Replacement (Section 3.2): lift L < 0.25 shadows to translucent mid-wash (0.30..0.38)
  vec3 colSrgb = toSRGB(gradedLin);
  if (uReplaceDarkWash > 0.5) {
    float sLum = lumaSrgb(colSrgb);
    if (sLum < 0.28) {
      float darkMask = 1.0 - smoothstep(0.14, 0.28, sLum);
      float targetLum = mix(0.32, 0.39, clamp(sLum / 0.28, 0.0, 1.0));
      vec3 safeCol = max(colSrgb, vec3(0.055));
      float safeLum = max(0.055, lumaSrgb(safeCol));
      vec3 lifted = clamp(safeCol * (targetLum / safeLum), 0.0, 0.94);
      colSrgb = mix(colSrgb, lifted, darkMask * 0.92);
      gradedLin = toLinear(colSrgb);
    }
  }

  // Palette 3D LUT lookup: convert Linear -> sRGB for LUT lookup, then back to Linear!
  vec3 lutCoord = (colSrgb * 15.0 + 0.5) / 16.0;
  vec4 lutSample = texture(uGamutLut, lutCoord);
  vec3 mappedLin = toLinear(lutSample.rgb);
  float granulation = lutSample.a * uPaletteBlend;

  vec3 coloredLin = mix(gradedLin, mappedLin, uPaletteBlend);

  // Keep mapped shadow wash light and translucent when dark wash relief is active
  if (uReplaceDarkWash > 0.5) {
    vec3 outSrgb = toSRGB(coloredLin);
    float outLum = lumaSrgb(outSrgb);
    if (outLum < 0.31) {
      float floorMask = 1.0 - smoothstep(0.16, 0.31, outLum);
      float targetOutLum = mix(0.31, 0.38, clamp(outLum / 0.31, 0.0, 1.0));
      vec3 safeOut = max(outSrgb, vec3(0.06));
      float safeOutLum = max(0.06, lumaSrgb(safeOut));
      vec3 floored = clamp(safeOut * (targetOutLum / safeOutLum), 0.0, 0.94);
      coloredLin = toLinear(mix(outSrgb, floored, floorMask * 0.90));
    }
  }

  // Difference of Gaussians (sigma1=0.8, sigma2=1.8) on original luminance for clean ink/sketch contours
  if (uInkLineStrength > 0.01) {
    float g1 = 0.0;
    float w1 = 0.0;
    float g2 = 0.0;
    float w2 = 0.0;

    for (int dy = -2; dy <= 2; dy++) {
      for (int dx = -2; dx <= 2; dx++) {
        float d2 = float(dx * dx + dy * dy);
        vec2 sUv = clamp(vUv + vec2(float(dx), float(dy)) * uTexel, vec2(0.001), vec2(0.999));
        float l = texture(uTensor, sUv).a;
        float k1 = exp(-d2 / (2.0 * 0.8 * 0.8));
        float k2 = exp(-d2 / (2.0 * 1.8 * 1.8));
        g1 += l * k1; w1 += k1;
        g2 += l * k2; w2 += k2;
      }
    }

    float dog = (g2 / w2) - (g1 / w1);
    float inkMask = smoothstep(0.014, 0.055, dog) * uInkLineStrength;
    vec3 inkLin = toLinear(vec3(0.14, 0.12, 0.11));
    coloredLin = mix(coloredLin, coloredLin * inkLin * 2.2, clamp(inkMask * 0.85, 0.0, 0.88));
  }

  fragColor = vec4(toSRGB(clamp(coloredLin, 0.0, 1.0)), clamp(granulation, 0.0, 1.0));
}
`;

// Pass 4: Luminance-Only Paper Tooth Multiply + Final Linear -> sRGB
const PASS4_PAPER_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uColored;
uniform sampler2D uTensor;
uniform vec2 uResolution;
uniform float uPaperStrength;
out vec4 fragColor;

vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSRGB(vec3 linear) {
  return pow(max(linear, vec3(0.0)), vec3(1.0 / 2.2));
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float paperHeight(vec2 px) {
  float coarse = noise(px * 0.16);
  float medium = noise(px * 0.45 + vec2(13.7, 7.3));
  float grain = noise(px * 1.15 + vec2(29.1, 41.9));
  return clamp(coarse * 0.45 + medium * 0.35 + grain * 0.20, 0.0, 1.0);
}

void main() {
  vec4 colSample = texture(uColored, vUv);
  vec3 colorLin = toLinear(colSample.rgb);
  float granulation = colSample.a;
  float origLum = texture(uTensor, vUv).a;

  // Black point anchor so shadows remain deep and crisp
  float shadowAnchor = smoothstep(0.02, 0.18, origLum);

  float h = paperHeight(vUv * uResolution);
  // Luminance-only multiply (Section 1.2): scale H cleanly in [0.58..1.04] so paper stays bright and temperature-pure
  float effectivePaper = uPaperStrength * (1.0 + granulation * 0.35) * shadowAnchor;
  float paperFactor = mix(1.0, 0.62 + 0.40 * h, clamp(effectivePaper, 0.0, 0.42));

  vec3 finalLin = clamp(colorLin * paperFactor, 0.0, 1.0);
  fragColor = vec4(toSRGB(finalLin), 1.0);
}
`;

// Sketch Pass S1: Separable Horizontal Gaussian Blurs (sigma, 1.6*sigma, 2.3*sigma) on Pass 1 Wash Luminance
const PASS_SKETCH_BLUR_H_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uWash;
uniform vec2 uTexel;
uniform float uSigma;
out vec4 fragColor;

float lumaSrgb(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  float s1 = max(0.85, uSigma);
  float s2 = s1 * 1.6;
  float s3 = s1 * 2.35;
  float stepPx = max(1.0, s1 * 0.42);

  float sum1 = 0.0, w1 = 0.0;
  float sum2 = 0.0, w2 = 0.0;
  float sum3 = 0.0, w3 = 0.0;

  for (int i = -6; i <= 6; i++) {
    float dx = float(i) * stepPx;
    vec2 sUv = clamp(vUv + vec2(dx * uTexel.x, 0.0), vec2(0.001), vec2(0.999));
    float l = lumaSrgb(texture(uWash, sUv).rgb);

    float k1 = exp(-(dx * dx) / (2.0 * s1 * s1));
    float k2 = exp(-(dx * dx) / (2.0 * s2 * s2));
    float k3 = exp(-(dx * dx) / (2.0 * s3 * s3));

    sum1 += l * k1; w1 += k1;
    sum2 += l * k2; w2 += k2;
    sum3 += l * k3; w3 += k3;
  }

  fragColor = vec4(sum1 / w1, sum2 / w2, sum3 / w3, 1.0);
}
`;

// Sketch Pass S2: Separable Vertical Gaussian Blurs finishing G_sigma, G_ksigma, and Shadow Field
const PASS_SKETCH_BLUR_V_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSketchH;
uniform vec2 uTexel;
uniform float uSigma;
out vec4 fragColor;

void main() {
  float s1 = max(0.85, uSigma);
  float s2 = s1 * 1.6;
  float s3 = s1 * 2.35;
  float stepPx = max(1.0, s1 * 0.42);

  float sum1 = 0.0, w1 = 0.0;
  float sum2 = 0.0, w2 = 0.0;
  float sum3 = 0.0, w3 = 0.0;

  for (int i = -6; i <= 6; i++) {
    float dy = float(i) * stepPx;
    vec2 sUv = clamp(vUv + vec2(0.0, dy * uTexel.y), vec2(0.001), vec2(0.999));
    vec3 s = texture(uSketchH, sUv).rgb;

    float k1 = exp(-(dy * dy) / (2.0 * s1 * s1));
    float k2 = exp(-(dy * dy) / (2.0 * s2 * s2));
    float k3 = exp(-(dy * dy) / (2.0 * s3 * s3));

    sum1 += s.r * k1; w1 += k1;
    sum2 += s.g * k2; w2 += k2;
    sum3 += s.b * k3; w3 += k3;
  }

  fragColor = vec4(sum1 / w1, sum2 / w2, sum3 / w3, 1.0);
}
`;

// Sketch Pass S3: XDoG Soft Threshold + Tensor Coherence + Shadow Boundary + Graphite Paper Tooth
const PASS_SKETCH_XDOG_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSketchBlur;
uniform sampler2D uTensor;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uSharpness;
uniform float uThreshold;
uniform float uWeight;
uniform float uHighlightSuppress;
uniform float uCoherenceBoost;
uniform float uShadowBoundary;
uniform float uPencilTexture;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float paperHeight(vec2 px) {
  float coarse = noise(px * 0.16);
  float medium = noise(px * 0.45 + vec2(13.7, 7.3));
  float grain = noise(px * 1.15 + vec2(29.1, 41.9));
  return clamp(coarse * 0.45 + medium * 0.35 + grain * 0.20, 0.0, 1.0);
}

int tonalZone3(float lum) {
  if (lum >= 0.68) return 2;
  if (lum >= 0.36) return 1;
  return 0;
}

void main() {
  vec3 blurSample = texture(uSketchBlur, vUv).rgb;
  float g1 = blurSample.r;
  float g2 = blurSample.g;
  float valSmooth = blurSample.b;

  float coherence = texture(uTensor, vUv).b;

  // Winnemoller XDoG centered in flat-invariant contrast form: 1 + p*(G1 - 0.992*G2)
  float xdog = 1.0 + uSharpness * (g1 - 0.992 * g2);

  float stroke = 0.0;
  if (xdog < uThreshold) {
    stroke = clamp(-tanh(5.8 * (xdog - uThreshold)), 0.0, 1.0);
  }

  // Suppress sky cloud wisps / subtle skin sheen while boosting coherent contours
  float hlFactor = 1.0 - uHighlightSuppress * smoothstep(0.66, 0.90, g2);
  float cohFactor = mix(1.0, 0.38 + 0.85 * coherence, uCoherenceBoost);

  stroke = clamp(stroke * hlFactor * cohFactor * uWeight, 0.0, 1.0);

  // Step 3: 3-stage tonal shadow boundary dashed guide
  float guideAlpha = 0.0;
  if (uShadowBoundary > 0.5) {
    int zC = tonalZone3(valSmooth);
    float off = 1.5;
    int zL = tonalZone3(texture(uSketchBlur, clamp(vUv + vec2(-off * uTexel.x, 0.0), vec2(0.001), vec2(0.999))).b);
    int zR = tonalZone3(texture(uSketchBlur, clamp(vUv + vec2(off * uTexel.x, 0.0), vec2(0.001), vec2(0.999))).b);
    int zU = tonalZone3(texture(uSketchBlur, clamp(vUv + vec2(0.0, -off * uTexel.y), vec2(0.001), vec2(0.999))).b);
    int zD = tonalZone3(texture(uSketchBlur, clamp(vUv + vec2(0.0, off * uTexel.y), vec2(0.001), vec2(0.999))).b);

    if (zC != zL || zC != zR || zC != zU || zC != zD) {
      float dash = smoothstep(0.30, 0.45, fract((gl_FragCoord.x + gl_FragCoord.y) * 0.09));
      guideAlpha = dash * 0.27;
    }
  }

  if (uPencilTexture > 0.5) {
    vec3 paperTone = vec3(250.0 / 255.0, 249.0 / 255.0, 247.0 / 255.0);
    vec3 graphiteColor = vec3(58.0 / 255.0, 61.0 / 255.0, 66.0 / 255.0);
    float h = paperHeight(vUv * uResolution);
    float toothMask = mix(0.46, 1.05, smoothstep(0.16, 0.84, h));
    float alpha = clamp(max(stroke * toothMask, guideAlpha * 0.88), 0.0, 0.94);
    fragColor = vec4(mix(paperTone, graphiteColor, alpha), 1.0);
  } else {
    vec3 paperTone = vec3(1.0);
    vec3 cleanInk = vec3(28.0 / 255.0, 30.0 / 255.0, 34.0 / 255.0);
    float alpha = clamp(max(stroke, guideAlpha), 0.0, 0.96);
    fragColor = vec4(mix(paperTone, cleanInk, alpha), 1.0);
  }
}
`;

// Pass 5: Waterproof Pigment Liner Contours (0.1 / 0.3 / 0.5) + 2-Tier 45deg / +-45deg Cross-Hatching
const PASS5_PIGMENT_LINER_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uWatercolor;
uniform sampler2D uWetWash;
uniform sampler2D uSketchBlur;
uniform sampler2D uTensor;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uSharpness;
uniform float uThreshold;
uniform float uHighlightSuppress;
uniform float uCoherenceBoost;
uniform float uNibRadiusPx;
uniform float uEnableHatching;
uniform float uHatchFreq;
uniform float uHatchDuty;
uniform float uSheetMode;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm2(vec2 p) {
  float v = 0.0;
  v += 0.65 * valueNoise(p);
  v += 0.35 * valueNoise(p * 2.07 + vec2(5.2, 1.3));
  return v;
}

float evalRawEdge(vec2 uv) {
  vec3 blurSample = texture(uSketchBlur, uv).rgb;
  float xdog = 1.0 + uSharpness * (blurSample.r - 0.992 * blurSample.g);
  float stroke = 0.0;
  if (xdog < uThreshold) {
    stroke = clamp(-tanh(6.2 * (xdog - uThreshold)), 0.0, 1.0);
  }
  float hlFactor = 1.0 - uHighlightSuppress * smoothstep(0.68, 0.92, blurSample.g);
  float coh = texture(uTensor, uv).b;
  float cohFactor = mix(1.0, 0.42 + 0.85 * coh, uCoherenceBoost);
  return clamp(stroke * hlFactor * cohFactor, 0.0, 1.0);
}

void main() {
  // 1) Morphological dilation of XDoG structural lines matched to 0.1 / 0.3 / 0.5 nib width
  float contourMask = 0.0;
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      float dist = length(vec2(float(dx), float(dy)));
      float falloff = smoothstep(uNibRadiusPx + 0.65, max(0.0, uNibRadiusPx - 0.55), dist);
      if (falloff <= 0.001) continue;
      vec2 sUv = clamp(vUv + vec2(float(dx), float(dy)) * uTexel, vec2(0.001), vec2(0.999));
      float e = evalRawEdge(sUv);
      contourMask = max(contourMask, e * falloff);
    }
  }
  contourMask = smoothstep(0.14, 0.56, contourMask);

  // 2) 2-Tier Diagonal Pen Cross-Hatching in true dark shadow regions (L < 0.28 & L < 0.14)
  float hatchMask = 0.0;
  if (uEnableHatching > 0.5) {
    vec3 wetCol = texture(uWetWash, vUv).rgb;
    float wetLum = dot(wetCol, vec3(0.299, 0.587, 0.114));
    float valSmooth = texture(uSketchBlur, vUv).b;
    float shadowLum = mix(wetLum, valSmooth, 0.45);

    float darkMask1 = 1.0 - smoothstep(0.22, 0.29, shadowLum);
    float darkMask2 = 1.0 - smoothstep(0.10, 0.16, shadowLum);

    if (darkMask1 > 0.01) {
      float normScale = 1120.0 / max(1.0, max(uResolution.x, uResolution.y));
      vec2 baseCoord = vUv * uResolution * normScale;

      float wobble1 = (fbm2(baseCoord * 0.036 + vec2(3.1, 7.4)) - 0.5) * 2.2;
      float gap1 = smoothstep(0.12, 0.30, fbm2(baseCoord * 0.022 + vec2(11.3, 2.9)));
      float coord1 = (baseCoord.x + baseCoord.y + wobble1) * uHatchFreq;
      float stripe1 = smoothstep(uHatchDuty, min(0.96, uHatchDuty + 0.16), abs(fract(coord1) - 0.5) * 2.0);
      float hatch1 = stripe1 * darkMask1 * mix(0.65, 1.0, gap1);

      float hatch2 = 0.0;
      if (darkMask2 > 0.01) {
        float wobble2 = (fbm2(baseCoord * 0.038 + vec2(19.4, 5.7)) - 0.5) * 2.2;
        float gap2 = smoothstep(0.14, 0.34, fbm2(baseCoord * 0.024 + vec2(6.7, 15.1)));
        float coord2 = (baseCoord.x - baseCoord.y + wobble2) * (uHatchFreq * 1.06);
        float stripe2 = smoothstep(uHatchDuty, min(0.96, uHatchDuty + 0.16), abs(fract(coord2) - 0.5) * 2.0);
        hatch2 = stripe2 * darkMask2 * mix(0.65, 1.0, gap2);
      }

      hatchMask = max(hatch1 * 0.88, hatch2 * 0.92);
    }
  }

  float inkAlpha = clamp(max(contourMask * 0.94, hatchMask * 0.90), 0.0, 0.96);
  vec3 waterproofInk = vec3(22.0 / 255.0, 24.0 / 255.0, 26.0 / 255.0);
  vec3 baseColor = uSheetMode > 0.5 ? vec3(1.0) : texture(uWatercolor, vUv).rgb;
  fragColor = vec4(mix(baseColor, waterproofInk, inkAlpha), 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 shader creation failed');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile error: ${info}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('WebGL2 program creation failed');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 link error: ${info}`);
  }
  return prog;
}

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

export class WebGLWatercolorEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;

  private progPass1A: WebGLProgram;
  private progPass1B: WebGLProgram;
  private progPass2: WebGLProgram;
  private progPass3: WebGLProgram;
  private progPass4: WebGLProgram;
  private progSketchH: WebGLProgram;
  private progSketchV: WebGLProgram;
  private progSketchFinal: WebGLProgram;
  private progPass5Liner: WebGLProgram;

  private srcTex: WebGLTexture;
  private lutTex: WebGLTexture;
  private fboTensor: FboTarget | null = null;
  private fboWash: FboTarget | null = null;
  private fboWetWash: FboTarget | null = null;
  private fboColored: FboTarget | null = null;
  private fboFinal: FboTarget | null = null;
  private fboSketchH: FboTarget | null = null;
  private fboSketchV: FboTarget | null = null;
  private fboSketchFinal: FboTarget | null = null;
  private fboLinerFinal: FboTarget | null = null;

  private lastPass12Key = '';
  private lastSketchBlurKey = '';
  private lastLutKey = '';
  private fboW = 0;
  private fboH = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2 unavailable');
    }
    this.gl = gl;

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) throw new Error('WebGL2 buffer allocation failed');
    this.vao = vao;
    this.vbo = vbo;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    this.progPass1A = createProgram(gl, PASS1A_TENSOR_FRAG);
    this.progPass1B = createProgram(gl, PASS1B_STROKE_FRAG);
    this.progPass2 = createProgram(gl, PASS2_WARP_WETEDGE_FRAG);
    this.progPass3 = createProgram(gl, PASS3_INK_PALETTE_FRAG);
    this.progPass4 = createProgram(gl, PASS4_PAPER_FRAG);
    this.progSketchH = createProgram(gl, PASS_SKETCH_BLUR_H_FRAG);
    this.progSketchV = createProgram(gl, PASS_SKETCH_BLUR_V_FRAG);
    this.progSketchFinal = createProgram(gl, PASS_SKETCH_XDOG_FRAG);
    this.progPass5Liner = createProgram(gl, PASS5_PIGMENT_LINER_FRAG);

    for (const prog of [
      this.progPass1A,
      this.progPass1B,
      this.progPass2,
      this.progPass3,
      this.progPass4,
      this.progSketchH,
      this.progSketchV,
      this.progSketchFinal,
      this.progPass5Liner,
    ]) {
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    const srcTex = gl.createTexture();
    const lutTex = gl.createTexture();
    if (!srcTex || !lutTex) throw new Error('WebGL2 texture allocation failed');
    this.srcTex = srcTex;
    this.lutTex = lutTex;

    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  }

  private ensureFbos(w: number, h: number) {
    if (this.fboW === w && this.fboH === h && this.fboTensor) return;
    const gl = this.gl;
    this.canvas.width = w;
    this.canvas.height = h;
    this.fboW = w;
    this.fboH = h;

    const destroy = (target: FboTarget | null) => {
      if (!target) return;
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.tex);
    };

    destroy(this.fboTensor);
    destroy(this.fboWash);
    destroy(this.fboWetWash);
    destroy(this.fboColored);
    destroy(this.fboFinal);
    destroy(this.fboSketchH);
    destroy(this.fboSketchV);
    destroy(this.fboSketchFinal);
    destroy(this.fboLinerFinal);

    const makeFbo = (): FboTarget => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { fbo, tex, width: w, height: h };
    };

    this.fboTensor = makeFbo();
    this.fboWash = makeFbo();
    this.fboWetWash = makeFbo();
    this.fboColored = makeFbo();
    this.fboFinal = makeFbo();
    this.fboSketchH = makeFbo();
    this.fboSketchV = makeFbo();
    this.fboSketchFinal = makeFbo();
    this.fboLinerFinal = makeFbo();
    this.lastPass12Key = '';
    this.lastSketchBlurKey = '';
  }

  private uploadLutIfNeeded(gamutModel: PaletteGamutModel, gamutKey: string) {
    if (this.lastLutKey === gamutKey) return;
    const gl = this.gl;
    const size = 16;
    const packed = new Uint8Array(size * size * size * 4);

    // Transpose CPU [ri][gi][bi] -> WebGL2 3D Texture (x=ri, y=gi, z=bi)
    for (let ri = 0; ri < size; ri++) {
      for (let gi = 0; gi < size; gi++) {
        for (let bi = 0; bi < size; bi++) {
          const srcIdx = (ri * size + gi) * size + bi;
          const dstIdx = (bi * size + gi) * size + ri;
          packed[dstIdx * 4] = gamutModel.lut[srcIdx * 3];
          packed[dstIdx * 4 + 1] = gamutModel.lut[srcIdx * 3 + 1];
          packed[dstIdx * 4 + 2] = gamutModel.lut[srcIdx * 3 + 2];
          packed[dstIdx * 4 + 3] = gamutModel.granulationLut[srcIdx];
        }
      }
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      size,
      size,
      size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      packed
    );
    this.lastLutKey = gamutKey;
  }

  public render(
    adjustedSourceRgba: Uint8ClampedArray,
    params: WebGLPassParams,
    gamutModel: PaletteGamutModel,
    gamutKey: string
  ): Uint8ClampedArray {
    const gl = this.gl;
    const { width, height, settings } = params;
    const mode = resolveModeConfig(params);

    this.ensureFbos(width, height);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);

    const resScale = Math.max(width, height) / 720;
    const effectiveRadius =
      mode.smoothRadiusPx * params.brushScaleRatio * Math.max(0.55, resScale);
    const effectiveEdgeThresh = Math.max(
      0.04,
      Math.min(0.35, mode.edgeThreshold + (settings.detailOffset / 100) * 0.14)
    );
    const effectiveWarpPx =
      mode.warpDisplacementPx * (0.2 + (settings.wetnessSpread / 100) * 1.45) * Math.max(0.65, resScale);
    const effectiveWetEdge =
      mode.wetEdgeStrength * (settings.wetEdgeIntensity / 55);
    const effectiveWashLift = (settings.washTransparency / 100) * 0.14;

    const pass12Key = [
      params.sourceKey,
      width,
      height,
      mode.id,
      effectiveRadius.toFixed(2),
      effectiveEdgeThresh.toFixed(3),
      mode.anisotropyStrength.toFixed(3),
      effectiveWarpPx.toFixed(2),
      mode.warpNoiseScale.toFixed(2),
      effectiveWetEdge.toFixed(3),
      mode.highlightClip.toFixed(3),
      effectiveWashLift.toFixed(3),
    ].join('|');

    if (pass12Key !== this.lastPass12Key) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      const uploadView = new Uint8Array(
        adjustedSourceRgba.buffer,
        adjustedSourceRgba.byteOffset,
        adjustedSourceRgba.byteLength
      );
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        uploadView
      );

      // Pass 1A: Structure Tensor
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboTensor!.fbo);
      gl.useProgram(this.progPass1A);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.uniform1i(gl.getUniformLocation(this.progPass1A, 'uSource'), 0);
      gl.uniform2f(gl.getUniformLocation(this.progPass1A, 'uTexel'), 1 / width, 1 / height);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 1B: Oriented Anisotropic Kuwahara + Directional Wash
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboWash!.fbo);
      gl.useProgram(this.progPass1B);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.uniform1i(gl.getUniformLocation(this.progPass1B, 'uSource'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTensor!.tex);
      gl.uniform1i(gl.getUniformLocation(this.progPass1B, 'uTensor'), 1);
      gl.uniform2f(gl.getUniformLocation(this.progPass1B, 'uTexel'), 1 / width, 1 / height);
      gl.uniform1f(gl.getUniformLocation(this.progPass1B, 'uEffectiveRadius'), effectiveRadius);
      gl.uniform1f(gl.getUniformLocation(this.progPass1B, 'uEdgeThreshold'), effectiveEdgeThresh);
      gl.uniform1f(gl.getUniformLocation(this.progPass1B, 'uAnisotropy'), mode.anisotropyStrength);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 2: fBm Domain Warping + Wet-Edge Synthesis
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboWetWash!.fbo);
      gl.useProgram(this.progPass2);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboWash!.tex);
      gl.uniform1i(gl.getUniformLocation(this.progPass2, 'uWash'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTensor!.tex);
      gl.uniform1i(gl.getUniformLocation(this.progPass2, 'uTensor'), 1);
      gl.uniform2f(gl.getUniformLocation(this.progPass2, 'uTexel'), 1 / width, 1 / height);
      gl.uniform2f(gl.getUniformLocation(this.progPass2, 'uResolution'), width, height);
      gl.uniform1f(gl.getUniformLocation(this.progPass2, 'uWarpDispPx'), effectiveWarpPx);
      gl.uniform1f(gl.getUniformLocation(this.progPass2, 'uWarpNoiseScale'), mode.warpNoiseScale);
      gl.uniform1f(gl.getUniformLocation(this.progPass2, 'uWetEdgeStrength'), effectiveWetEdge);
      gl.uniform1f(gl.getUniformLocation(this.progPass2, 'uHighlightClip'), mode.highlightClip);
      gl.uniform1f(gl.getUniformLocation(this.progPass2, 'uWashTransparency'), effectiveWashLift);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      this.lastPass12Key = pass12Key;
      this.lastSketchBlurKey = '';
    }

    // Pass 3: DoG Ink Contours (suppressed when Pass 5 Pigment Liner is active) + Palette 3D LUT + Dark Wash Relief
    this.uploadLutIfNeeded(gamutModel, gamutKey);

    const linerActive = settings.pigmentLiner.enabled;
    const effectiveInk = linerActive
      ? 0.0
      : mode.inkLineStrength * (0.4 + (settings.inkLineStrength / 100) * 0.85);
    const replaceDarkWash =
      linerActive &&
      settings.pigmentLiner.shadowMode === 'contour-with-hatching' &&
      settings.pigmentLiner.replaceDarkWashWithHatch
        ? 1.0
        : 0.0;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboColored!.fbo);
    gl.useProgram(this.progPass3);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboWetWash!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass3, 'uWetWash'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTensor!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass3, 'uTensor'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1i(gl.getUniformLocation(this.progPass3, 'uGamutLut'), 2);
    gl.uniform2f(gl.getUniformLocation(this.progPass3, 'uTexel'), 1 / width, 1 / height);
    gl.uniform1f(gl.getUniformLocation(this.progPass3, 'uInkLineStrength'), effectiveInk);
    gl.uniform1f(gl.getUniformLocation(this.progPass3, 'uSatBoost'), mode.saturationBoost);
    gl.uniform1f(gl.getUniformLocation(this.progPass3, 'uContrastBoost'), mode.contrastBoost);
    gl.uniform1f(
      gl.getUniformLocation(this.progPass3, 'uPaletteBlend'),
      settings.paletteRemapStrength / 100
    );
    gl.uniform1f(gl.getUniformLocation(this.progPass3, 'uReplaceDarkWash'), replaceDarkWash);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 4: Luminance-only Paper Tooth Multiply
    const effectivePaper = mode.paperStrength * (settings.paperGrain / 45);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFinal!.fbo);
    gl.useProgram(this.progPass4);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboColored!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass4, 'uColored'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTensor!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass4, 'uTensor'), 1);
    gl.uniform2f(gl.getUniformLocation(this.progPass4, 'uResolution'), width, height);
    gl.uniform1f(gl.getUniformLocation(this.progPass4, 'uPaperStrength'), effectivePaper);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 5 (Optional): Waterproof Pigment Liner + Cross-Hatching composite over Pass 4
    let finalTarget = this.fboFinal!;
    if (linerActive && settings.debugPass === 4) {
      this.runPass5Liner(params, false);
      finalTarget = this.fboLinerFinal!;
    }

    // Readback requested debugPass (default 4 = final composite)
    const targetFbo =
      settings.debugPass === 1
        ? this.fboWash!
        : settings.debugPass === 2
        ? this.fboWetWash!
        : settings.debugPass === 3
        ? this.fboColored!
        : finalTarget;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);

    // Guarantee opaque alpha (Pass 3 packs granulation in .a)
    for (let i = 3; i < out.length; i += 4) {
      out[i] = 255;
    }
    return new Uint8ClampedArray(out.buffer);
  }

  private ensureSketchBlur(params: WebGLPassParams, effectiveSigma: number) {
    const gl = this.gl;
    const { width, height } = params;
    const blurKey = `${this.lastPass12Key}|${effectiveSigma.toFixed(3)}`;
    if (blurKey === this.lastSketchBlurKey) return;

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);

    // Pass S1: Horizontal Separable Gaussian
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboSketchH!.fbo);
    gl.useProgram(this.progSketchH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboWash!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progSketchH, 'uWash'), 0);
    gl.uniform2f(gl.getUniformLocation(this.progSketchH, 'uTexel'), 1 / width, 1 / height);
    gl.uniform1f(gl.getUniformLocation(this.progSketchH, 'uSigma'), effectiveSigma);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass S2: Vertical Separable Gaussian
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboSketchV!.fbo);
    gl.useProgram(this.progSketchV);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboSketchH!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progSketchV, 'uSketchH'), 0);
    gl.uniform2f(gl.getUniformLocation(this.progSketchV, 'uTexel'), 1 / width, 1 / height);
    gl.uniform1f(gl.getUniformLocation(this.progSketchV, 'uSigma'), effectiveSigma);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.lastSketchBlurKey = blurKey;
  }

  private getLinerTuning(params: WebGLPassParams) {
    const { width, height, settings } = params;
    const mode = resolveModeConfig(params);
    const nib = settings.pigmentLiner.nibPreset;

    const areaCm2 = Math.max(50, settings.paperWidthCm * settings.paperHeightCm);
    const paperFineScale = Math.max(0.84, Math.min(1.18, 1.06 - (Math.sqrt(areaCm2) - 20) / 140));
    const resScale1400 = Math.max(0.45, Math.max(width, height) / 1400);
    const resScale720 = Math.max(0.75, Math.max(width, height) / 720);

    // Nib mapping: 0.1 (1.0px hairline), 0.3 (1.8px standard), 0.5 (3.0px bold) at 1400px
    const nibRadius1400 = nib === '0.1' ? 0.25 : nib === '0.3' ? 0.85 : 1.5;
    const nibRadiusPx = nibRadius1400 * resScale1400 * paperFineScale;

    const nibSigmaMult = nib === '0.1' ? 0.85 : nib === '0.3' ? 1.05 : 1.32;
    const sigma = Math.max(0.95, Math.min(3.5, mode.xdogSigma * nibSigmaMult * resScale720));

    // Higher nib 0.1 allows finer detail lines; 0.5 focuses on bold main contours
    const nibThreshOffset = nib === '0.1' ? 0.008 : nib === '0.3' ? 0.0 : -0.012;
    const threshold = mode.xdogThreshold + nibThreshOffset;
    const sharpness = mode.xdogSharpness * (nib === '0.1' ? 1.08 : nib === '0.5' ? 0.92 : 1.0);

    const hatchFreq = nib === '0.1' ? 0.185 : nib === '0.3' ? 0.155 : 0.125;
    const hatchDuty = nib === '0.1' ? 0.77 : nib === '0.3' ? 0.67 : 0.56;

    return {
      mode,
      sigma,
      threshold,
      sharpness,
      nibRadiusPx,
      hatchFreq,
      hatchDuty,
    };
  }

  private runPass5Liner(params: WebGLPassParams, sheetMode: boolean) {
    const gl = this.gl;
    const { width, height, settings } = params;
    const tuning = this.getLinerTuning(params);

    this.ensureSketchBlur(params, tuning.sigma);

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboLinerFinal!.fbo);
    gl.useProgram(this.progPass5Liner);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboFinal!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass5Liner, 'uWatercolor'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboWetWash!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass5Liner, 'uWetWash'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.fboSketchV!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass5Liner, 'uSketchBlur'), 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTensor!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progPass5Liner, 'uTensor'), 3);

    gl.uniform2f(gl.getUniformLocation(this.progPass5Liner, 'uTexel'), 1 / width, 1 / height);
    gl.uniform2f(gl.getUniformLocation(this.progPass5Liner, 'uResolution'), width, height);
    gl.uniform1f(gl.getUniformLocation(this.progPass5Liner, 'uSharpness'), tuning.sharpness);
    gl.uniform1f(gl.getUniformLocation(this.progPass5Liner, 'uThreshold'), tuning.threshold);
    gl.uniform1f(
      gl.getUniformLocation(this.progPass5Liner, 'uHighlightSuppress'),
      tuning.mode.sketchHighlightSuppress
    );
    gl.uniform1f(
      gl.getUniformLocation(this.progPass5Liner, 'uCoherenceBoost'),
      tuning.mode.sketchCoherenceBoost
    );
    gl.uniform1f(gl.getUniformLocation(this.progPass5Liner, 'uNibRadiusPx'), tuning.nibRadiusPx);
    gl.uniform1f(
      gl.getUniformLocation(this.progPass5Liner, 'uEnableHatching'),
      settings.pigmentLiner.shadowMode === 'contour-with-hatching' ? 1.0 : 0.0
    );
    gl.uniform1f(gl.getUniformLocation(this.progPass5Liner, 'uHatchFreq'), tuning.hatchFreq);
    gl.uniform1f(gl.getUniformLocation(this.progPass5Liner, 'uHatchDuty'), tuning.hatchDuty);
    gl.uniform1f(gl.getUniformLocation(this.progPass5Liner, 'uSheetMode'), sheetMode ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /**
   * Renders a pure white-background Pigment Ink & Cross-Hatching tracing sheet for export.
   */
  public renderLinerSheet(params: WebGLPassParams): Uint8ClampedArray {
    const gl = this.gl;
    const { width, height } = params;
    if (!this.fboWash || !this.fboTensor || this.fboW !== width || this.fboH !== height) {
      throw new Error('renderLinerSheet must be called after render() for matching dimensions');
    }

    this.runPass5Liner(params, true);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboLinerFinal!.fbo);
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return new Uint8ClampedArray(out.buffer);
  }

  /**
   * Renders the XDoG watercolor underdrawing using Pass 1 smoothed wash (fboWash)
   * and structure tensor (fboTensor) already populated by render().
   */
  public renderSketch(params: WebGLPassParams): Uint8ClampedArray {
    const gl = this.gl;
    const { width, height, settings } = params;
    const mode = resolveModeConfig(params);

    if (!this.fboWash || !this.fboTensor || this.fboW !== width || this.fboH !== height) {
      throw new Error('renderSketch must be called after render() for matching dimensions');
    }

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);

    const resScale = Math.max(width, height) / 720;
    const areaCm2 = Math.max(50, settings.paperWidthCm * settings.paperHeightCm);
    const paperSimplifyRatio = Math.max(0.82, Math.min(1.55, 1.32 - (Math.sqrt(areaCm2) - 14) / 55));
    const userSimplify = 0.68 + (settings.sketchSimplification / 100) * 1.15;
    const effectiveSigma = Math.max(
      0.95,
      Math.min(3.8, mode.xdogSigma * paperSimplifyRatio * userSimplify * Math.max(0.75, resScale))
    );
    const effectiveThresh =
      mode.xdogThreshold +
      ((settings.sketchSensitivity - 55) / 100) * 0.025 -
      ((settings.sketchSimplification - 52) / 100) * 0.016;
    const weight = 0.28 + (settings.sketchWeight / 100) * 0.85;

    this.ensureSketchBlur(params, effectiveSigma);

    // Pass S3: XDoG + Coherence + 3-Step Shadow Boundary + Graphite Paper Tooth
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboSketchFinal!.fbo);
    gl.useProgram(this.progSketchFinal);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboSketchV!.tex);
    gl.uniform1i(gl.getUniformLocation(this.progSketchFinal, 'uSketchBlur'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTensor.tex);
    gl.uniform1i(gl.getUniformLocation(this.progSketchFinal, 'uTensor'), 1);
    gl.uniform2f(gl.getUniformLocation(this.progSketchFinal, 'uTexel'), 1 / width, 1 / height);
    gl.uniform2f(gl.getUniformLocation(this.progSketchFinal, 'uResolution'), width, height);
    gl.uniform1f(gl.getUniformLocation(this.progSketchFinal, 'uSharpness'), mode.xdogSharpness);
    gl.uniform1f(gl.getUniformLocation(this.progSketchFinal, 'uThreshold'), effectiveThresh);
    gl.uniform1f(gl.getUniformLocation(this.progSketchFinal, 'uWeight'), weight);
    gl.uniform1f(
      gl.getUniformLocation(this.progSketchFinal, 'uHighlightSuppress'),
      mode.sketchHighlightSuppress
    );
    gl.uniform1f(
      gl.getUniformLocation(this.progSketchFinal, 'uCoherenceBoost'),
      mode.sketchCoherenceBoost
    );
    gl.uniform1f(
      gl.getUniformLocation(this.progSketchFinal, 'uShadowBoundary'),
      settings.sketchShadowBoundary ? 1.0 : 0.0
    );
    gl.uniform1f(
      gl.getUniformLocation(this.progSketchFinal, 'uPencilTexture'),
      settings.sketchPencilTexture ? 1.0 : 0.0
    );
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboSketchFinal!.fbo);
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return new Uint8ClampedArray(out.buffer);
  }

  public dispose() {
    const gl = this.gl;
    gl.deleteProgram(this.progPass1A);
    gl.deleteProgram(this.progPass1B);
    gl.deleteProgram(this.progPass2);
    gl.deleteProgram(this.progPass3);
    gl.deleteProgram(this.progPass4);
    gl.deleteProgram(this.progSketchH);
    gl.deleteProgram(this.progSketchV);
    gl.deleteProgram(this.progSketchFinal);
    gl.deleteProgram(this.progPass5Liner);
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.lutTex);
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
  }
}

export function recommendStylePresetForImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): WatercolorModeId {
  let edgeSum = 0;
  let satSum = 0;
  let warmSkinPixels = 0;
  let skyBluePixels = 0;
  let greenBotanicalPixels = 0;
  let samples = 0;

  const step = Math.max(2, Math.floor(Math.min(width, height) / 48));
  for (let y = step; y < height - step; y += step) {
    for (let x = step; x < width - step; x += step) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

      const idxR = (y * width + Math.min(width - 1, x + 2)) * 4;
      const idxD = (Math.min(height - 1, y + 2) * width + x) * 4;
      const lumR = (0.299 * rgba[idxR] + 0.587 * rgba[idxR + 1] + 0.114 * rgba[idxR + 2]) / 255;
      const lumD = (0.299 * rgba[idxD] + 0.587 * rgba[idxD + 1] + 0.114 * rgba[idxD + 2]) / 255;

      edgeSum += Math.abs(lumR - lum) + Math.abs(lumD - lum);
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      satSum += maxC > 0 ? (maxC - minC) / maxC : 0;

      if (r > 130 && g > 85 && b > 60 && r > g && g > b && r - b > 28 && r - g < 75) {
        warmSkinPixels++;
      }
      if (b > r + 24 && b > g + 8 && lum > 0.45) {
        skyBluePixels++;
      }
      if (g > r + 14 && g > b + 14) {
        greenBotanicalPixels++;
      }
      samples++;
    }
  }

  if (samples === 0) return 'standard';
  const avgEdge = edgeSum / samples;
  const avgSat = satSum / samples;

  if (warmSkinPixels / samples > 0.22 && avgEdge < 0.1) return 'portrait';
  if (avgEdge >= 0.115) return 'urban';
  if (skyBluePixels / samples > 0.22) return 'landscape';
  if (greenBotanicalPixels / samples > 0.22 || avgSat > 0.44) return 'botanical';
  if (avgSat > 0.34 && avgEdge < 0.09) return 'food';
  return 'standard';
}
