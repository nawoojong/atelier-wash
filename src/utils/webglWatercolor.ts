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
  isInteractiveProxy?: boolean;
}

export interface GLCapabilities {
  canRenderHalfFloat: boolean;
  canLinearFilterHalfFloat: boolean;
  maxTextureSize: number;
  internalFormatName: 'RGBA16F' | 'RGBA8';
}

export interface WebGLEngineOptions {
  onContextLost?: () => void;
  onContextRestored?: () => void;
  forceNearestHalfFloat?: boolean;
}

function resolveModeConfig(params: WebGLPassParams): ModeShaderConfig {
  const base =
    MODE_SHADER_CONFIGS.find((m) => m.id === params.settings.stylePresetId) ??
    MODE_SHADER_CONFIGS[0];
  return params.modeOverride ? { ...base, ...params.modeOverride } : base;
}

export function detectCapabilities(
  gl: WebGL2RenderingContext,
  forceNearestHalfFloat = false
): GLCapabilities {
  const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  const extColorHalf = gl.getExtension('EXT_color_buffer_half_float');
  const extColorFloat = gl.getExtension('EXT_color_buffer_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const extHalfLinear = gl.getExtension('OES_texture_half_float_linear');

  let canRenderHalfFloat = Boolean(extColorHalf || extColorFloat);
  let canLinearFilterHalfFloat =
    !forceNearestHalfFloat && Boolean(extFloatLinear || extHalfLinear);

  if (canRenderHalfFloat) {
    // Hardware completeness probe for RGBA16F FBO attachment
    const probeTex = gl.createTexture();
    const probeFbo = gl.createFramebuffer();
    if (probeTex && probeFbo) {
      gl.bindTexture(gl.TEXTURE_2D, probeTex);
      const filter = canLinearFilterHalfFloat ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null);

      gl.bindFramebuffer(gl.FRAMEBUFFER, probeFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, probeTex, 0);
      let status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

      if (status !== gl.FRAMEBUFFER_COMPLETE && canLinearFilterHalfFloat) {
        // Fallback probe: test NEAREST filtering on RGBA16F
        canLinearFilterHalfFloat = false;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      }

      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        canRenderHalfFloat = false;
        canLinearFilterHalfFloat = true;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(probeFbo);
      gl.deleteTexture(probeTex);
    } else {
      canRenderHalfFloat = false;
    }
  }

  return {
    canRenderHalfFloat,
    canLinearFilterHalfFloat: canRenderHalfFloat ? canLinearFilterHalfFloat : !forceNearestHalfFloat,
    maxTextureSize,
    internalFormatName: canRenderHalfFloat ? 'RGBA16F' : 'RGBA8',
  };
}

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const GLSL_PRELUDE = `#version 300 es
precision highp float;

vec2 safeNormalize2(vec2 v) {
  return v * inversesqrt(max(dot(v, v), 1e-6));
}

float safePow(float x, float e) {
  return pow(max(x, 0.0), e);
}

vec3 srgbToLinear(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 low = cl / 12.92;
  vec3 high = pow(max((cl + 0.055) / 1.055, vec3(0.0)), vec3(2.4));
  return mix(low, high, step(vec3(0.04045), cl));
}

vec3 linearToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 low = cl * 12.92;
  vec3 high = 1.055 * pow(max(cl, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), cl));
}

float lumaLinear(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float lumaSrgb(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 linearToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;

  float l_ = safePow(l, 1.0 / 3.0);
  float m_ = safePow(m, 1.0 / 3.0);
  float s_ = safePow(s, 1.0 / 3.0);

  return vec3(
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
  );
}

vec3 oklabToLinear(vec3 lab) {
  float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;

  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;

  return clamp(vec3(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ), 0.0, 1.0);
}

vec4 sampleSafe(sampler2D tex, vec2 uv, vec2 texSize, float hasLinear) {
  vec2 clampedUv = clamp(uv, vec2(0.0005), vec2(0.9995));
  if (hasLinear > 0.5) {
    return texture(tex, clampedUv);
  }
  vec2 tc = clampedUv * texSize - 0.5;
  vec2 f = fract(tc);
  vec2 base = floor(tc);
  vec2 halfTexel = 0.5 / texSize;
  vec2 maxUv = vec2(1.0) - halfTexel;
  vec2 uv00 = clamp((base + vec2(0.5, 0.5)) / texSize, halfTexel, maxUv);
  vec2 uv10 = clamp((base + vec2(1.5, 0.5)) / texSize, halfTexel, maxUv);
  vec2 uv01 = clamp((base + vec2(0.5, 1.5)) / texSize, halfTexel, maxUv);
  vec2 uv11 = clamp((base + vec2(1.5, 1.5)) / texSize, halfTexel, maxUv);
  vec4 c00 = texture(tex, uv00);
  vec4 c10 = texture(tex, uv10);
  vec4 c01 = texture(tex, uv01);
  vec4 c11 = texture(tex, uv11);
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

vec2 encodeTangent(vec2 t, float isSignedFbo) {
  return isSignedFbo > 0.5 ? t : t * 0.5 + 0.5;
}

vec2 decodeTangent(vec2 raw, float isSignedFbo) {
  vec2 v = isSignedFbo > 0.5 ? raw : raw * 2.0 - 1.0;
  return safeNormalize2(v);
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

float fbm2(vec2 p) {
  float v = 0.0;
  v += 0.65 * valueNoise(p);
  v += 0.35 * valueNoise(p * 2.07 + vec2(5.2, 1.3));
  return v;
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

float paperHeight(vec2 normPx) {
  float coarse = valueNoise(normPx * 0.16);
  float medium = valueNoise(normPx * 0.45 + vec2(13.7, 7.3));
  float grain = valueNoise(normPx * 1.15 + vec2(29.1, 41.9));
  return clamp(coarse * 0.45 + medium * 0.35 + grain * 0.20, 0.0, 1.0);
}

float tpdfDither(vec2 fragCoord) {
  float r1 = hash21(fragCoord);
  float r2 = hash21(fragCoord + vec2(17.13, 31.79));
  return ((r1 + r2) - 1.0) * (0.5 / 255.0);
}
`;

// Pass 1A-0: Scharr Structure Tensor in Linear / Oklab space
const PASS_ETF_INIT_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uIsSignedFbo;
out vec4 fragColor;

float readOklabL(vec2 uv) {
  vec3 lin = srgbToLinear(texture(uSource, clamp(uv, vec2(0.0005), vec2(0.9995))).rgb);
  return linearToOklab(lin).x;
}

void main() {
  // 3x3 Scharr gradient on Oklab lightness (rotational symmetry & superior edge angle accuracy)
  float tl = readOklabL(vUv + vec2(-uTexel.x, -uTexel.y));
  float tc = readOklabL(vUv + vec2(0.0, -uTexel.y));
  float tr = readOklabL(vUv + vec2(uTexel.x, -uTexel.y));
  float ml = readOklabL(vUv + vec2(-uTexel.x, 0.0));
  float mc = readOklabL(vUv);
  float mr = readOklabL(vUv + vec2(uTexel.x, 0.0));
  float bl = readOklabL(vUv + vec2(-uTexel.x, uTexel.y));
  float bc = readOklabL(vUv + vec2(0.0, uTexel.y));
  float br = readOklabL(vUv + vec2(uTexel.x, uTexel.y));

  float gx = (-3.0 * tl - 10.0 * ml - 3.0 * bl + 3.0 * tr + 10.0 * mr + 3.0 * br) / 32.0;
  float gy = (-3.0 * tl - 10.0 * tc - 3.0 * tr + 3.0 * bl + 10.0 * bc + 3.0 * br) / 32.0;

  float jxx = gx * gx;
  float jxy = gx * gy;
  float jyy = gy * gy;

  float trace = jxx + jyy;
  float angle = trace > 1e-7 ? (0.5 * atan(2.0 * jxy, jxx - jyy) + 1.5707963) : 0.0;
  vec2 tangent = trace > 1e-7 ? safeNormalize2(vec2(cos(angle), sin(angle))) : vec2(1.0, 0.0);

  // Local edge magnitude for ETF smoothing weighting + coherence
  float gradMag = clamp(sqrt(trace) * 3.5, 0.0, 1.0);
  fragColor = vec4(encodeTangent(tangent, uIsSignedFbo), gradMag, clamp(mc, 0.0, 1.0));
}
`;

// Pass 1A-1: Edge Tangent Flow (ETF) Smoothing (magnitude + directional sign-aligned kernel)
const PASS_ETF_SMOOTH_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uEtf;
uniform vec2 uTexel;
uniform vec2 uTexSize;
uniform float uHasLinear;
uniform float uIsSignedFbo;
uniform float uRadiusPx;
out vec4 fragColor;

void main() {
  vec4 center = sampleSafe(uEtf, vUv, uTexSize, uHasLinear);
  vec2 tC = decodeTangent(center.rg, uIsSignedFbo);
  float magC = center.b;
  float origL = center.a;

  vec2 sumT = tC * (magC + 0.02);
  float weightSum = magC + 0.02;
  float magAcc = magC;
  float magWeight = 1.0;

  float stepPx = max(1.0, uRadiusPx * 0.45);
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      if (dx == 0 && dy == 0) continue;
      vec2 offset = vec2(float(dx), float(dy)) * stepPx * uTexel;
      vec4 s = sampleSafe(uEtf, vUv + offset, uTexSize, uHasLinear);
      vec2 tS = decodeTangent(s.rg, uIsSignedFbo);
      float magS = s.b;

      // Sign-invariant alignment factor (Kang et al. ETF)
      float d = dot(tC, tS);
      float signFlip = d >= 0.0 ? 1.0 : -1.0;
      float wDir = abs(d);
      float wMag = clamp(1.0 + (magS - magC) * 1.6, 0.15, 2.0);
      float wSpatial = exp(-float(dx * dx + dy * dy) / 4.5);
      float w = wSpatial * wDir * wMag;

      sumT += tS * signFlip * w;
      weightSum += w;
      magAcc += magS * wSpatial;
      magWeight += wSpatial;
    }
  }

  vec2 smoothedT = safeNormalize2(sumT);
  float coh = clamp(max(magC, magAcc / max(magWeight, 1e-4)), 0.0, 1.0);
  fragColor = vec4(encodeTangent(smoothedT, uIsSignedFbo), coh, origL);
}
`;

// Pass 1A-2: Pyramid Downsample 1/2 + Medium Oriented Bilateral Wash (Linear RGBA16F)
const PASS_PYRAMID_HALF_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uEtf;
uniform vec2 uSrcTexel;
uniform vec2 uSrcSize;
uniform float uHasLinear;
uniform float uIsSignedFbo;
uniform float uEdgeThreshold;
uniform float uScaleFactor;
out vec4 fragColor;

void main() {
  // 2x2 Linear box downsample center
  vec3 centerLin = vec3(0.0);
  centerLin += srgbToLinear(texture(uSource, clamp(vUv + vec2(-0.5, -0.5) * uSrcTexel, vec2(0.0005), vec2(0.9995))).rgb);
  centerLin += srgbToLinear(texture(uSource, clamp(vUv + vec2( 0.5, -0.5) * uSrcTexel, vec2(0.0005), vec2(0.9995))).rgb);
  centerLin += srgbToLinear(texture(uSource, clamp(vUv + vec2(-0.5,  0.5) * uSrcTexel, vec2(0.0005), vec2(0.9995))).rgb);
  centerLin += srgbToLinear(texture(uSource, clamp(vUv + vec2( 0.5,  0.5) * uSrcTexel, vec2(0.0005), vec2(0.9995))).rgb);
  centerLin *= 0.25;

  vec4 etf = sampleSafe(uEtf, vUv, uSrcSize, uHasLinear);
  vec2 t = decodeTangent(etf.rg, uIsSignedFbo);
  vec2 n = vec2(-t.y, t.x);

  float rangeSigma2 = max(0.0025, uEdgeThreshold * uEdgeThreshold * 2.4);
  float stepSrc = max(1.0, 1.65 * uScaleFactor);

  vec3 sum = centerLin;
  float wSum = 1.0;

  for (int iy = -1; iy <= 1; iy++) {
    for (int ix = -2; ix <= 2; ix++) {
      if (ix == 0 && iy == 0) continue;
      vec2 off = (t * float(ix) * stepSrc + n * float(iy) * stepSrc * 0.75) * uSrcTexel;
      vec3 sLin = srgbToLinear(texture(uSource, clamp(vUv + off, vec2(0.0005), vec2(0.9995))).rgb);
      vec3 dc = sLin - centerLin;
      float wR = exp(-dot(dc, dc) / rangeSigma2);
      float wS = exp(-float(ix * ix + iy * iy) / 4.2);
      float w = wS * wR;
      sum += sLin * w;
      wSum += w;
    }
  }

  fragColor = vec4(clamp(sum / max(wSum, 1e-4), 0.0, 1.0), 1.0);
}
`;

// Pass 1B: Pyramid Downsample 1/4 + Coarse Oriented Kuwahara & Broad Anisotropic Abstraction (Linear RGBA16F)
const PASS_PYRAMID_QUARTER_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uHalf;
uniform sampler2D uEtf;
uniform vec2 uHalfTexel;
uniform vec2 uHalfSize;
uniform vec2 uFullSize;
uniform float uHasLinear;
uniform float uIsSignedFbo;
uniform float uEffectiveRadius;
uniform float uEdgeThreshold;
uniform float uAnisotropy;
out vec4 fragColor;

void main() {
  vec3 centerLin = sampleSafe(uHalf, vUv, uHalfSize, uHasLinear).rgb;
  vec4 etf = sampleSafe(uEtf, vUv, uFullSize, uHasLinear);
  vec2 tangent = decodeTangent(etf.rg, uIsSignedFbo);
  vec2 normal = vec2(-tangent.y, tangent.x);
  float coh = etf.b;

  // In 1/4 buffer (which maps to 1/2 buffer via uHalfTexel), a small radius covers massive macro brush areas cleanly
  float r = clamp(uEffectiveRadius * 0.52, 1.2, 6.2);
  float majorScale = 1.0 + uAnisotropy * (0.45 + 0.85 * coh);
  float minorScale = max(0.45, 1.0 - uAnisotropy * 0.42 * coh);

  // 1) Oriented 4-sector minimum-variance Kuwahara in Linear space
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
        float u = (float(i) * 0.5) * sx * r * 0.65 * majorScale;
        float v = (float(j) * 0.5) * sy * r * 0.65 * minorScale;
        vec2 off = (tangent * u + normal * v) * uHalfTexel;
        vec3 sLin = sampleSafe(uHalf, vUv + off, uHalfSize, uHasLinear).rgb;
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

  // 2) Wide elliptical bilateral smoothing on macro planes
  vec3 smoothSum = centerLin;
  float weightSum = 1.0;
  float rangeSigma2 = max(0.003, uEdgeThreshold * uEdgeThreshold * 2.8);
  float stepR = r * 0.34;

  for (int iy = -2; iy <= 2; iy++) {
    for (int ix = -2; ix <= 2; ix++) {
      if (ix == 0 && iy == 0) continue;
      float u = float(ix) * stepR * majorScale;
      float v = float(iy) * stepR * minorScale;
      vec2 off = (tangent * u + normal * v) * uHalfTexel;
      vec3 sLin = sampleSafe(uHalf, vUv + off, uHalfSize, uHasLinear).rgb;
      vec3 dc = sLin - centerLin;
      float wS = exp(-float(ix * ix + iy * iy) / 6.0);
      float wR = exp(-dot(dc, dc) / rangeSigma2);
      float w = wS * wR;
      smoothSum += sLin * w;
      weightSum += w;
    }
  }

  vec3 bilateralLin = smoothSum / max(weightSum, 1e-4);
  float kuwaharaBlend = clamp(0.36 + (1.0 - uEdgeThreshold * 2.0) * 0.24, 0.24, 0.58);
  vec3 coarseWash = mix(bilateralLin, bestColor, kuwaharaBlend);

  fragColor = vec4(clamp(coarseWash, 0.0, 1.0), 1.0);
}
`;

// Pass 1C: Edge-Guided Bilateral Upsample & Local-Variance Adaptive Merge -> fboFullA (Linear RGB + Oklab L in .a)
const PASS_EDGE_UP_MERGE_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uHalf;
uniform sampler2D uQuarter;
uniform sampler2D uEtf;
uniform vec2 uFullTexel;
uniform vec2 uFullSize;
uniform vec2 uHalfSize;
uniform vec2 uQuarterSize;
uniform vec2 uQuarterTexel;
uniform float uHasLinear;
uniform float uDetailPreserve;
uniform float uEdgeThreshold;
out vec4 fragColor;

void main() {
  vec3 srcLin = srgbToLinear(texture(uSource, vUv).rgb);
  vec3 srcLab = linearToOklab(srcLin);

  // 4-tap Joint Bilateral Upsample from Quarter (1/4) guided by Full-res Oklab lightness & chroma
  vec2 qUv = vUv;
  vec2 qOffsets[4] = vec2[4](
    vec2(-0.5, -0.5) * uQuarterTexel,
    vec2( 0.5, -0.5) * uQuarterTexel,
    vec2(-0.5,  0.5) * uQuarterTexel,
    vec2( 0.5,  0.5) * uQuarterTexel
  );

  vec3 coarseAcc = vec3(0.0);
  float coarseW = 0.0;
  float guideSigma2 = max(0.0022, uEdgeThreshold * uEdgeThreshold * 0.9);

  for (int i = 0; i < 4; i++) {
    vec2 sUv = clamp(qUv + qOffsets[i], vec2(0.001), vec2(0.999));
    vec3 cLin = sampleSafe(uQuarter, sUv, uQuarterSize, uHasLinear).rgb;
    vec3 refLin = srgbToLinear(texture(uSource, sUv).rgb);
    vec3 refLab = linearToOklab(refLin);
    vec3 dLab = refLab - srcLab;
    float d2 = dLab.x * dLab.x * 1.4 + dot(dLab.yz, dLab.yz) * 2.2;
    float w = exp(-d2 / guideSigma2);
    coarseAcc += cLin * w;
    coarseW += w;
  }

  vec3 upsampledQuarter = coarseW > 1e-4
    ? coarseAcc / coarseW
    : sampleSafe(uQuarter, qUv, uQuarterSize, uHasLinear).rgb;
  vec3 upsampledHalf = sampleSafe(uHalf, vUv, uHalfSize, uHasLinear).rgb;

  // Local variance estimation at full-res (cross pattern) to separate broad washes from fine structure
  float lC = srcLab.x;
  float lL = linearToOklab(srgbToLinear(texture(uSource, clamp(vUv + vec2(-2.0, 0.0) * uFullTexel, vec2(0.0005), vec2(0.9995))).rgb)).x;
  float lR = linearToOklab(srgbToLinear(texture(uSource, clamp(vUv + vec2( 2.0, 0.0) * uFullTexel, vec2(0.0005), vec2(0.9995))).rgb)).x;
  float lU = linearToOklab(srgbToLinear(texture(uSource, clamp(vUv + vec2(0.0, -2.0) * uFullTexel, vec2(0.0005), vec2(0.9995))).rgb)).x;
  float lD = linearToOklab(srgbToLinear(texture(uSource, clamp(vUv + vec2(0.0,  2.0) * uFullTexel, vec2(0.0005), vec2(0.9995))).rgb)).x;

  float meanL = (lC + lL + lR + lU + lD) * 0.2;
  float localVar = ((lC - meanL)*(lC - meanL) + (lL - meanL)*(lL - meanL) + (lR - meanL)*(lR - meanL) + (lU - meanL)*(lU - meanL) + (lD - meanL)*(lD - meanL)) * 0.2;

  float coh = sampleSafe(uEtf, vUv, uFullSize, uHasLinear).b;
  // Flat areas (sky/walls/roads) get more macro Quarter simplification; crisp edges keep Half + edge guidance
  float flatRatio = 1.0 - smoothstep(0.0004, 0.0055, localVar);
  float macroWeight = clamp(mix(0.32, 0.82, flatRatio) * (1.0 - coh * 0.25), 0.18, 0.86);
  vec3 abstractedLin = mix(upsampledHalf, upsampledQuarter, macroWeight);

  // Subtle detail anchor along high-contrast features based on user detail/simplification slider
  float edgeDetail = smoothstep(0.0012, 0.012, localVar) * clamp(uDetailPreserve, 0.0, 0.45);
  vec3 outLin = mix(abstractedLin, srcLin, edgeDetail);

  float outOklabL = clamp(linearToOklab(outLin).x, 0.0, 1.0);
  fragColor = vec4(clamp(outLin, 0.0, 1.0), outOklabL);
}
`;

// Pass 2: fBm Domain Warp + Oklab Highlight Reserve + 2-Stage Beer-Lambert/Kubelka-Munk Wash + Backrun + Warmth-Preserving Oklab Harmonization
const PASS_WASH_PHYSICS_FRAG = `${GLSL_PRELUDE}
precision highp sampler3D;
in vec2 vUv;
uniform sampler2D uAbstract;
uniform sampler2D uEtf;
uniform sampler3D uGamutLut;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uHasLinear;
uniform float uScaleFactor;
uniform float uWarpDispPx;
uniform float uWarpNoiseScale;
uniform float uWetEdgeStrength;
uniform float uHighlightClip;
uniform float uWashTransparency;
uniform float uSatBoost;
uniform float uContrastBoost;
uniform float uPaletteBlend;
uniform float uReplaceDarkWash;
out vec4 fragColor;

void main() {
  vec2 normPx = vUv * (uResolution / max(uScaleFactor, 0.35));
  vec2 aspectUv = vUv * (uResolution / min(uResolution.x, uResolution.y));
  float noiseScale = max(10.0, uWarpNoiseScale * 0.35);

  float nx = fbm3(aspectUv * noiseScale + vec2(1.7, 9.2));
  float ny = fbm3(aspectUv * noiseScale + vec2(8.3, 2.8));
  vec2 disp = (vec2(nx, ny) * 2.0 - 1.0) * (uWarpDispPx * uTexel);

  vec2 warpedUV = clamp(vUv + disp, vec2(0.001), vec2(0.999));
  vec3 baseLin = sampleSafe(uAbstract, warpedUV, uResolution, uHasLinear).rgb;

  // Low-frequency blurred neighborhood for authentic drying Backrun / Wet-Edge pigment pooling
  vec3 blurLin = vec3(0.0);
  float bW = 0.0;
  float stepBlur = max(1.0, 1.55 * uScaleFactor);
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      float w = exp(-float(dx * dx + dy * dy) / 4.2);
      vec2 sUv = clamp(warpedUV + vec2(float(dx), float(dy)) * uTexel * stepBlur, vec2(0.001), vec2(0.999));
      blurLin += sampleSafe(uAbstract, sUv, uResolution, uHasLinear).rgb * w;
      bW += w;
    }
  }
  blurLin /= max(bW, 1e-4);

  // Mode Contrast & Saturation in Linear space
  float lum = lumaLinear(baseLin);
  vec3 satCol = mix(vec3(lum), baseLin, uSatBoost);
  vec3 midGray = vec3(0.214);
  vec3 gradedLin = clamp((satCol - midGray) * uContrastBoost + midGray, 0.0, 1.0);

  // Dark wash relief when Pen + Cross-hatching is active
  if (uReplaceDarkWash > 0.5) {
    vec3 colSrgb = linearToSrgb(gradedLin);
    float sLum = lumaSrgb(colSrgb);
    if (sLum < 0.28) {
      float darkMask = 1.0 - smoothstep(0.14, 0.28, sLum);
      float targetLum = mix(0.32, 0.39, clamp(sLum / 0.28, 0.0, 1.0));
      vec3 safeCol = max(colSrgb, vec3(0.055));
      float safeLum = max(0.055, lumaSrgb(safeCol));
      vec3 lifted = clamp(safeCol * (targetLum / safeLum), 0.0, 0.94);
      colSrgb = mix(colSrgb, lifted, darkMask * 0.92);
      gradedLin = srgbToLinear(colSrgb);
    }
  }

  // Palette Harmonization in Oklab space (preserves original Lightness L and guards warmth b* >= -0.014)
  float granulation = 0.0;
  if (uPaletteBlend > 0.001) {
    vec3 origSrgb = linearToSrgb(gradedLin);
    vec3 origLab = linearToOklab(gradedLin);

    vec3 lutCoord = (origSrgb * 15.0 + 0.5) / 16.0;
    vec4 lutSample = texture(uGamutLut, lutCoord);
    vec3 lutLin = srgbToLinear(lutSample.rgb);
    vec3 lutLab = linearToOklab(lutLin);
    granulation = lutSample.a * uPaletteBlend;

    float chromaBlend = uPaletteBlend * 0.58;
    float harmA = origLab.y + (lutLab.y - origLab.y) * chromaBlend;
    float harmB = origLab.z + (lutLab.z - origLab.z) * chromaBlend;

    // Warmth guardrail: prevent cold cyan/blue drift on warm & neutral pixels
    float minAllowedB = origLab.z >= -0.015 ? max(-0.015, origLab.z - 0.014) : origLab.z - 0.020;
    harmB = max(harmB, minAllowedB);

    vec3 harmLin = oklabToLinear(vec3(origLab.x, harmA, harmB));
    gradedLin = mix(gradedLin, harmLin, 0.92);
  }

  // Oklab Highlight Paper Reserve Mask M_paper: high Lightness & low Chroma reveals pure paper white
  vec3 washLab = linearToOklab(gradedLin);
  float C = length(washLab.yz);
  float L_high = clamp(uHighlightClip, 0.82, 0.99);
  float L_low = max(0.70, L_high - 0.11);
  float M_paper = smoothstep(L_low, L_high, washLab.x) * (1.0 - smoothstep(0.035, 0.135, C));

  // Paper Tooth Height & Valley Granulation
  float hPaper = paperHeight(normPx);
  float valleyPooling = (1.0 - hPaper) * (0.28 + granulation * 0.65);

  // Backrun & Wet-Edge Pooling (directional gradient out toward bright edges + low-freq fBm bloom)
  float lC = linearToOklab(baseLin).x;
  float lB = linearToOklab(blurLin).x;
  float outwardDiff = max(0.0, lB - lC);
  float boundaryDiff = abs(lB - lC);
  float cauliflower = smoothstep(0.32, 0.78, fbm2(aspectUv * (noiseScale * 0.55) + vec2(4.2, 1.9)));
  float edgePool = clamp((boundaryDiff * 5.2 + outwardDiff * 7.8) * mix(0.75, 1.35, cauliflower), 0.0, 1.0);

  // Shadow anchor prevents crushed black areas from muddying or blooming unnaturally
  float origOklabL = sampleSafe(uEtf, vUv, uResolution, uHasLinear).a;
  float shadowAnchor = smoothstep(0.06, 0.28, origOklabL);

  // 2-Stage Beer-Lambert / Kubelka-Munk Transparent Subtractive Wash
  vec3 paperWhiteLin = srgbToLinear(vec3(250.0 / 255.0, 249.0 / 255.0, 247.0 / 255.0));
  vec3 absorptionK = -log(clamp(gradedLin / max(paperWhiteLin, vec3(0.05)), vec3(0.025), vec3(1.0)));

  // Water transparency modulates pigment optical thickness d (preserve paper negative space via M_paper)
  float baseThickness = mix(1.0, 1.0 - uWashTransparency * 0.85, shadowAnchor) * (1.0 - M_paper * 0.82);
  // Stage 1: Base Wash + slight valley granulation settling
  float dBase = baseThickness * (0.72 + valleyPooling * 0.14 * shadowAnchor);
  // Stage 2: Second Glaze + Backrun coffee-ring border concentration
  float dGlaze = baseThickness * (0.28 + edgePool * uWetEdgeStrength * 0.62 * shadowAnchor);

  vec3 washOut = paperWhiteLin * exp(-absorptionK * (dBase + dGlaze));

  // Ensure true highlight paper reserve gently converges to warm paper base
  washOut = mix(washOut, paperWhiteLin, M_paper * 0.76);

  if (uReplaceDarkWash > 0.5) {
    vec3 outSrgb = linearToSrgb(washOut);
    float outLum = lumaSrgb(outSrgb);
    if (outLum < 0.31) {
      float floorMask = 1.0 - smoothstep(0.16, 0.31, outLum);
      float targetOutLum = mix(0.31, 0.38, clamp(outLum / 0.31, 0.0, 1.0));
      vec3 safeOut = max(outSrgb, vec3(0.06));
      float safeOutLum = max(0.06, lumaSrgb(safeOut));
      vec3 floored = clamp(safeOut * (targetOutLum / safeOutLum), 0.0, 0.94);
      washOut = srgbToLinear(mix(outSrgb, floored, floorMask * 0.90));
    }
  }

  fragColor = vec4(clamp(washOut, 0.0, 1.0), clamp(granulation, 0.0, 1.0));
}
`;

// Pass Final: ETF 1D Flow-Guided DoG Ink + Aperiodic Short-Stroke Hatching + Luminance Paper Tooth + IEC sRGB + TPDF Dither
const PASS_FINAL_FDOG_COMPOSITE_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uWash;
uniform sampler2D uAbstract;
uniform sampler2D uEtf;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uHasLinear;
uniform float uIsSignedFbo;
uniform float uScaleFactor;
uniform float uPaperStrength;
uniform float uFdogStrength;
uniform float uFdogSigmaC;
uniform float uFdogRho;
uniform float uFdogSharpness;
uniform float uHighlightSuppress;
uniform float uCoherenceBoost;
uniform float uDryBrushSkip;
uniform float uEnableHatching;
uniform float uHatchDensity;
uniform float uHatchStrokeWidth;
uniform float uIsProxy;
uniform float uSheetMode;
uniform float uDebugPass;
out vec4 fragColor;

float evalCrossFlowDoG(vec2 uv, vec2 nDir, float sigmaC, float rho) {
  float s1 = max(0.55, sigmaC);
  float s2 = s1 * 1.6;
  float stepCross = max(0.75, s1 * 0.72) * uScaleFactor;

  float g1 = 0.0, w1 = 0.0;
  float g2 = 0.0, w2 = 0.0;

  for (int k = -2; k <= 2; k++) {
    float dist = float(k) * stepCross;
    vec2 sUv = clamp(uv + nDir * dist * uTexel, vec2(0.0005), vec2(0.9995));
    // Blend 65% abstracted Oklab L + 35% original Oklab L so micro texture noise is ignored while architectural lines hold sharp
    float lAbs = sampleSafe(uAbstract, sUv, uResolution, uHasLinear).a;
    float lOrig = sampleSafe(uEtf, sUv, uResolution, uHasLinear).a;
    float l = mix(lAbs, lOrig, 0.38);

    float dNorm = float(k) * max(0.65, s1 * 0.72);
    float k1 = exp(-(dNorm * dNorm) / (2.0 * s1 * s1));
    float k2 = exp(-(dNorm * dNorm) / (2.0 * s2 * s2));
    g1 += l * k1; w1 += k1;
    g2 += l * k2; w2 += k2;
  }

  return (g1 / max(w1, 1e-4)) - rho * (g2 / max(w2, 1e-4));
}

float computeFDoGLine(vec2 uv, float hPaper) {
  if (uFdogStrength <= 0.005) return 0.0;

  vec2 currUv = uv;
  vec4 etf0 = sampleSafe(uEtf, currUv, uResolution, uHasLinear);
  vec2 t0 = decodeTangent(etf0.rg, uIsSignedFbo);
  vec2 n0 = vec2(-t0.y, t0.x);
  float coh0 = etf0.b;

  float stepFlow = 1.25 * uScaleFactor;
  float dogSum = evalCrossFlowDoG(currUv, n0, uFdogSigmaC, uFdogRho);
  float weightSum = 1.0;

  int flowSteps = uIsProxy > 0.5 ? 1 : 2;

  // Forward Euler walk along tangent field +t
  vec2 fUv = currUv;
  vec2 fDir = t0;
  for (int s = 1; s <= 2; s++) {
    if (s > flowSteps) break;
    fUv = clamp(fUv + fDir * stepFlow * uTexel, vec2(0.0005), vec2(0.9995));
    vec2 tNext = decodeTangent(sampleSafe(uEtf, fUv, uResolution, uHasLinear).rg, uIsSignedFbo);
    if (dot(fDir, tNext) < 0.0) tNext = -tNext;
    fDir = tNext;
    vec2 nNext = vec2(-fDir.y, fDir.x);
    float w = exp(-float(s * s) / 2.6);
    dogSum += evalCrossFlowDoG(fUv, nNext, uFdogSigmaC, uFdogRho) * w;
    weightSum += w;
  }

  // Backward Euler walk along tangent field -t
  vec2 bUv = currUv;
  vec2 bDir = -t0;
  for (int s = 1; s <= 2; s++) {
    if (s > flowSteps) break;
    bUv = clamp(bUv + bDir * stepFlow * uTexel, vec2(0.0005), vec2(0.9995));
    vec2 tNext = decodeTangent(sampleSafe(uEtf, bUv, uResolution, uHasLinear).rg, uIsSignedFbo);
    if (dot(bDir, tNext) < 0.0) tNext = -tNext;
    bDir = tNext;
    vec2 nNext = vec2(-bDir.y, bDir.x);
    float w = exp(-float(s * s) / 2.6);
    dogSum += evalCrossFlowDoG(bUv, nNext, uFdogSigmaC, uFdogRho) * w;
    weightSum += w;
  }

  float fdog = dogSum / max(weightSum, 1e-4);
  // Threshold negative valleys (dark edge sides) smoothly via tanh
  float edgeResp = fdog < 0.0 ? clamp(-tanh(uFdogSharpness * fdog), 0.0, 1.0) : 0.0;
  edgeResp = smoothstep(0.08, 0.54, edgeResp);

  float hlSuppress = 1.0 - uHighlightSuppress * smoothstep(0.76, 0.95, etf0.a);
  float cohBoost = mix(1.0, 0.38 + 0.88 * coh0, uCoherenceBoost);

  // Subtle paper-tooth dry-brush skip along strokes (no artificial gaps in deep contours)
  float toothSkip = mix(1.0, smoothstep(0.14, 0.56, hPaper + 0.16), uDryBrushSkip);

  return clamp(edgeResp * hlSuppress * cohBoost * toothSkip * uFdogStrength, 0.0, 0.96);
}

float evalAperiodicHatchLayer(vec2 coord, float angleRad, float cellSize, float strokeWidth, float seedOff) {
  float c = cos(angleRad);
  float s = sin(angleRad);
  vec2 rotP = vec2(c * coord.x - s * coord.y, s * coord.x + c * coord.y);

  vec2 cell = floor(rotP / cellSize);
  vec2 local = fract(rotP / cellSize) - 0.5;

  float r1 = hash21(cell + vec2(seedOff, 11.3));
  float r2 = hash21(cell + vec2(37.1, seedOff * 1.7));
  float r3 = hash21(cell + vec2(71.9, 19.7 + seedOff));

  // Randomly omit ~25% of cells so hatching feels genuinely hand-sketched rather than mechanical
  if (r3 < 0.24) return 0.0;

  // Jitter stroke position & slight wobble within cell
  float posY = (r1 - 0.5) * 0.42;
  float posX = (r2 - 0.5) * 0.22;
  float halfLen = mix(0.24, 0.46, r2);
  float wobble = sin((local.x - posX) * 6.28 + r1 * 6.28) * 0.035;

  float dY = abs((local.y - posY) + wobble);
  float dX = abs(local.x - posX);

  float lineMask = 1.0 - smoothstep(strokeWidth * 0.45, strokeWidth, dY);
  float lenEnvelope = 1.0 - smoothstep(halfLen * 0.55, halfLen, dX);
  return lineMask * lenEnvelope * mix(0.65, 1.0, r1);
}

float computeAperiodicHatching(vec2 uv, vec2 normPx, float shadowL, float coh, vec2 etfT) {
  if (uEnableHatching < 0.5) return 0.0;

  // Suppress flat open areas (sky / calm water) so hatching anchors strictly to structured shadows
  vec4 absL = sampleSafe(uAbstract, clamp(uv + vec2(2.0, 0.0) * uTexel, vec2(0.0005), vec2(0.9995)), uResolution, uHasLinear);
  vec4 absU = sampleSafe(uAbstract, clamp(uv + vec2(0.0, 2.0) * uTexel, vec2(0.0005), vec2(0.9995)), uResolution, uHasLinear);
  float localRelief = abs(absL.a - shadowL) + abs(absU.a - shadowL);
  float structMask = smoothstep(0.04, 0.24, coh + localRelief * 4.5);

  float dark1 = (1.0 - smoothstep(0.24, 0.36, shadowL)) * structMask;
  if (dark1 <= 0.01) return 0.0;

  // Slightly align stroke tilt toward local ETF orientation while retaining classic sketch diagonal
  float etfAngle = atan(etfT.y, etfT.x);
  float baseAngle = mix(0.7854, etfAngle * 0.35 + 0.62, coh * 0.55);

  float cellSize = mix(17.0, 12.0, clamp(uHatchDensity, 0.0, 1.0));
  float h1 = evalAperiodicHatchLayer(normPx, baseAngle, cellSize, uHatchStrokeWidth, 3.1);
  float h1Overlap = evalAperiodicHatchLayer(normPx + vec2(cellSize * 0.48, cellSize * 0.31), baseAngle + 0.08, cellSize * 1.08, uHatchStrokeWidth, 14.7);
  float layer1 = max(h1, h1Overlap) * dark1;

  float dark2 = (1.0 - smoothstep(0.11, 0.21, shadowL)) * structMask;
  float layer2 = 0.0;
  if (dark2 > 0.01) {
    float h2 = evalAperiodicHatchLayer(normPx, baseAngle - 1.48, cellSize * 1.06, uHatchStrokeWidth * 0.95, 29.4);
    layer2 = h2 * dark2;
  }

  return clamp(max(layer1 * 0.85, layer2 * 0.92), 0.0, 0.92);
}

void main() {
  vec4 washSample = sampleSafe(uWash, vUv, uResolution, uHasLinear);
  vec3 washLin = washSample.rgb;
  float granulation = washSample.a;

  vec4 etf0 = sampleSafe(uEtf, vUv, uResolution, uHasLinear);
  vec2 etfT = decodeTangent(etf0.rg, uIsSignedFbo);
  float coh = etf0.b;
  float origOklabL = etf0.a;

  vec2 normPx = vUv * (uResolution / max(uScaleFactor, 0.35));
  float hPaper = paperHeight(normPx);

  // Contour FDoG Ink
  float inkContour = computeFDoGLine(vUv, hPaper);

  // Aperiodic short-stroke shadow hatching
  float absOklabL = sampleSafe(uAbstract, vUv, uResolution, uHasLinear).a;
  float shadowL = mix(linearToOklab(washLin).x, absOklabL, 0.35);
  float hatchAlpha = computeAperiodicHatching(vUv, normPx, shadowL, coh, etfT);

  float combinedInk = clamp(max(inkContour, hatchAlpha), 0.0, 0.96);
  vec3 waterproofInkLin = srgbToLinear(vec3(24.0 / 255.0, 25.0 / 255.0, 27.0 / 255.0));

  vec3 baseLin = uSheetMode > 0.5 ? srgbToLinear(vec3(1.0)) : washLin;
  vec3 inkedLin = mix(baseLin, waterproofInkLin, combinedInk);

  // Pass 3 debug outputs wash + ink before paper tooth; Pass 4 applies paper tooth + TPDF dither
  if (uSheetMode < 0.5 && uDebugPass > 3.5) {
    float shadowAnchor = smoothstep(0.05, 0.26, origOklabL);
    float effectivePaper = uPaperStrength * (1.0 + granulation * 0.35) * shadowAnchor;
    float paperFactor = mix(1.0, 0.64 + 0.38 * hPaper, clamp(effectivePaper, 0.0, 0.40));
    inkedLin = clamp(inkedLin * paperFactor, 0.0, 1.0);
  }

  vec3 outSrgb = linearToSrgb(inkedLin) + tpdfDither(gl_FragCoord.xy);
  fragColor = vec4(clamp(outSrgb, 0.0, 1.0), 1.0);
}
`;

// Sketch Pass: Single-pass ETF Flow-Guided Underdrawing + 3-Step Tonal Shadow Boundary + Graphite Paper Tooth
const PASS_SKETCH_XDOG_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uAbstract;
uniform sampler2D uEtf;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform float uHasLinear;
uniform float uIsSignedFbo;
uniform float uScaleFactor;
uniform float uSigma;
uniform float uSharpness;
uniform float uThreshold;
uniform float uWeight;
uniform float uHighlightSuppress;
uniform float uCoherenceBoost;
uniform float uShadowBoundary;
uniform float uPencilTexture;
out vec4 fragColor;

float evalSketchCross(vec2 uv, vec2 nDir, float sigmaC, float threshold, float sharpness, out float outG2) {
  float s1 = max(0.75, sigmaC);
  float s2 = s1 * 1.65;
  float stepCross = max(0.85, s1 * 0.72) * uScaleFactor;

  float g1 = 0.0, w1 = 0.0;
  float g2 = 0.0, w2 = 0.0;

  for (int k = -2; k <= 2; k++) {
    vec2 sUv = clamp(uv + nDir * float(k) * stepCross * uTexel, vec2(0.0005), vec2(0.9995));
    float l = mix(
      sampleSafe(uAbstract, sUv, uResolution, uHasLinear).a,
      sampleSafe(uEtf, sUv, uResolution, uHasLinear).a,
      0.32
    );
    float dNorm = float(k) * max(0.7, s1 * 0.72);
    float k1 = exp(-(dNorm * dNorm) / (2.0 * s1 * s1));
    float k2 = exp(-(dNorm * dNorm) / (2.0 * s2 * s2));
    g1 += l * k1; w1 += k1;
    g2 += l * k2; w2 += k2;
  }

  float mean1 = g1 / max(w1, 1e-4);
  float mean2 = g2 / max(w2, 1e-4);
  outG2 = mean2;
  float xdog = 1.0 + sharpness * (mean1 - 0.992 * mean2);
  return xdog < threshold ? clamp(-tanh(5.8 * (xdog - threshold)), 0.0, 1.0) : 0.0;
}

int tonalZone3(float lum) {
  if (lum >= 0.72) return 2;
  if (lum >= 0.44) return 1;
  return 0;
}

void main() {
  vec4 etf0 = sampleSafe(uEtf, vUv, uResolution, uHasLinear);
  vec2 t0 = decodeTangent(etf0.rg, uIsSignedFbo);
  vec2 n0 = vec2(-t0.y, t0.x);
  float coh = etf0.b;

  float g2Center = 0.5;
  float stroke = evalSketchCross(vUv, n0, uSigma, uThreshold, uSharpness, g2Center);

  // Along-flow continuity blend (-1, +1 steps along tangent)
  float dummy = 0.0;
  float stepFlow = 1.35 * uScaleFactor;
  float sFwd = evalSketchCross(clamp(vUv + t0 * stepFlow * uTexel, vec2(0.0005), vec2(0.9995)), n0, uSigma, uThreshold, uSharpness, dummy);
  float sBwd = evalSketchCross(clamp(vUv - t0 * stepFlow * uTexel, vec2(0.0005), vec2(0.9995)), n0, uSigma, uThreshold, uSharpness, dummy);
  stroke = stroke * 0.52 + (sFwd + sBwd) * 0.24;

  float hlFactor = 1.0 - uHighlightSuppress * smoothstep(0.70, 0.92, g2Center);
  float cohFactor = mix(1.0, 0.38 + 0.85 * coh, uCoherenceBoost);
  stroke = clamp(stroke * hlFactor * cohFactor * uWeight, 0.0, 1.0);

  // 3-step tonal shadow boundary guide (stochastic dashed touch, no global grid)
  float guideAlpha = 0.0;
  if (uShadowBoundary > 0.5) {
    float off = 1.6 * uScaleFactor;
    int zC = tonalZone3(sampleSafe(uAbstract, vUv, uResolution, uHasLinear).a);
    int zL = tonalZone3(sampleSafe(uAbstract, clamp(vUv + vec2(-off, 0.0) * uTexel, vec2(0.0005), vec2(0.9995)), uResolution, uHasLinear).a);
    int zR = tonalZone3(sampleSafe(uAbstract, clamp(vUv + vec2( off, 0.0) * uTexel, vec2(0.0005), vec2(0.9995)), uResolution, uHasLinear).a);
    int zU = tonalZone3(sampleSafe(uAbstract, clamp(vUv + vec2(0.0, -off) * uTexel, vec2(0.0005), vec2(0.9995)), uResolution, uHasLinear).a);
    int zD = tonalZone3(sampleSafe(uAbstract, clamp(vUv + vec2(0.0,  off) * uTexel, vec2(0.0005), vec2(0.9995)), uResolution, uHasLinear).a);
    if (zC != zL || zC != zR || zC != zU || zC != zD) {
      vec2 normPx = vUv * (uResolution / max(uScaleFactor, 0.35));
      float dash = smoothstep(0.32, 0.65, valueNoise(normPx * 0.14));
      guideAlpha = dash * 0.28;
    }
  }

  vec2 normPx = vUv * (uResolution / max(uScaleFactor, 0.35));
  if (uPencilTexture > 0.5) {
    vec3 paperToneLin = srgbToLinear(vec3(250.0 / 255.0, 249.0 / 255.0, 247.0 / 255.0));
    vec3 graphiteLin = srgbToLinear(vec3(58.0 / 255.0, 61.0 / 255.0, 66.0 / 255.0));
    float h = paperHeight(normPx);
    float toothMask = mix(0.46, 1.05, smoothstep(0.16, 0.84, h));
    float alpha = clamp(max(stroke * toothMask, guideAlpha * 0.88), 0.0, 0.94);
    vec3 outSrgb = linearToSrgb(mix(paperToneLin, graphiteLin, alpha)) + tpdfDither(gl_FragCoord.xy);
    fragColor = vec4(clamp(outSrgb, 0.0, 1.0), 1.0);
  } else {
    vec3 paperToneLin = srgbToLinear(vec3(1.0));
    vec3 cleanInkLin = srgbToLinear(vec3(28.0 / 255.0, 30.0 / 255.0, 34.0 / 255.0));
    float alpha = clamp(max(stroke, guideAlpha), 0.0, 0.96);
    vec3 outSrgb = linearToSrgb(mix(paperToneLin, cleanInkLin, alpha)) + tpdfDither(gl_FragCoord.xy);
    fragColor = vec4(clamp(outSrgb, 0.0, 1.0), 1.0);
  }
}
`;

// Debug Blit Pass: Encodes Linear RGBA16F pass buffer -> sRGB RGBA8 with TPDF dithering for readPixels
const PASS_LINEAR_DEBUG_BLIT_FRAG = `${GLSL_PRELUDE}
in vec2 vUv;
uniform sampler2D uLinearTex;
uniform vec2 uTexSize;
uniform float uHasLinear;
out vec4 fragColor;

void main() {
  vec3 lin = sampleSafe(uLinearTex, vUv, uTexSize, uHasLinear).rgb;
  vec3 outSrgb = linearToSrgb(clamp(lin, 0.0, 1.0)) + tpdfDither(gl_FragCoord.xy);
  fragColor = vec4(clamp(outSrgb, 0.0, 1.0), 1.0);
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
  bytesPerPixel: number;
}

export class WebGLWatercolorEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private options: WebGLEngineOptions;
  private capabilities: GLCapabilities;
  private contextLost = false;

  private vao!: WebGLVertexArrayObject;
  private vbo!: WebGLBuffer;

  private progEtfInit!: WebGLProgram;
  private progEtfSmooth!: WebGLProgram;
  private progPyramidHalf!: WebGLProgram;
  private progPyramidQuarter!: WebGLProgram;
  private progEdgeUpMerge!: WebGLProgram;
  private progWashPhysics!: WebGLProgram;
  private progFinalFdog!: WebGLProgram;
  private progSketch!: WebGLProgram;
  private progDebugBlit!: WebGLProgram;

  private uniformCache = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  private srcTex!: WebGLTexture;
  private lutTex!: WebGLTexture;

  // Strict 6-FBO Ping-Pong Pool (total <= 64 MB VRAM)
  private fboFullA: FboTarget | null = null;
  private fboFullB: FboTarget | null = null;
  private fboEtf: FboTarget | null = null;
  private fboHalf: FboTarget | null = null;
  private fboQuarter: FboTarget | null = null;
  private fboOutput: FboTarget | null = null;

  private lastPass1Key = '';
  private lastPass2Key = '';
  private lastLutKey = '';
  private fboW = 0;
  private fboH = 0;
  private vramBytes = 0;

  private handleContextLostBound = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.options.onContextLost?.();
  };

  private handleContextRestoredBound = () => {
    this.contextLost = false;
    this.fboFullA = null;
    this.fboFullB = null;
    this.fboEtf = null;
    this.fboHalf = null;
    this.fboQuarter = null;
    this.fboOutput = null;
    this.fboW = 0;
    this.fboH = 0;
    this.vramBytes = 0;
    this.lastPass1Key = '';
    this.lastPass2Key = '';
    this.lastLutKey = '';
    this.initResources();
    this.options.onContextRestored?.();
  };

  constructor(options: WebGLEngineOptions = {}) {
    this.options = options;
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', this.handleContextLostBound, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestoredBound, false);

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
    this.capabilities = detectCapabilities(gl, Boolean(options.forceNearestHalfFloat));
    this.initResources();
  }

  public getCapabilities(): GLCapabilities {
    return { ...this.capabilities };
  }

  public getVramUsageBytes(): number {
    return this.vramBytes;
  }

  public isContextLostState(): boolean {
    return this.contextLost || this.gl.isContextLost();
  }

  private initResources() {
    const gl = this.gl;
    this.capabilities = detectCapabilities(gl, Boolean(this.options.forceNearestHalfFloat));

    // Enforce deterministic color & Straight Alpha state
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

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

    this.progEtfInit = createProgram(gl, PASS_ETF_INIT_FRAG);
    this.progEtfSmooth = createProgram(gl, PASS_ETF_SMOOTH_FRAG);
    this.progPyramidHalf = createProgram(gl, PASS_PYRAMID_HALF_FRAG);
    this.progPyramidQuarter = createProgram(gl, PASS_PYRAMID_QUARTER_FRAG);
    this.progEdgeUpMerge = createProgram(gl, PASS_EDGE_UP_MERGE_FRAG);
    this.progWashPhysics = createProgram(gl, PASS_WASH_PHYSICS_FRAG);
    this.progFinalFdog = createProgram(gl, PASS_FINAL_FDOG_COMPOSITE_FRAG);
    this.progSketch = createProgram(gl, PASS_SKETCH_XDOG_FRAG);
    this.progDebugBlit = createProgram(gl, PASS_LINEAR_DEBUG_BLIT_FRAG);

    for (const prog of [
      this.progEtfInit,
      this.progEtfSmooth,
      this.progPyramidHalf,
      this.progPyramidQuarter,
      this.progEdgeUpMerge,
      this.progWashPhysics,
      this.progFinalFdog,
      this.progSketch,
      this.progDebugBlit,
    ]) {
      this.uniformCache.set(prog, new Map());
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

  private getUniformLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let map = this.uniformCache.get(prog);
    if (!map) {
      map = new Map();
      this.uniformCache.set(prog, map);
    }
    if (map.has(name)) return map.get(name)!;
    const loc = this.gl.getUniformLocation(prog, name);
    map.set(name, loc);
    return loc;
  }

  private set1i(prog: WebGLProgram, name: string, val: number) {
    this.gl.uniform1i(this.getUniformLoc(prog, name), val);
  }

  private set1f(prog: WebGLProgram, name: string, val: number) {
    this.gl.uniform1f(this.getUniformLoc(prog, name), val);
  }

  private set2f(prog: WebGLProgram, name: string, x: number, y: number) {
    this.gl.uniform2f(this.getUniformLoc(prog, name), x, y);
  }

  private destroyFboPool() {
    const gl = this.gl;
    const destroy = (target: FboTarget | null) => {
      if (!target) return;
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.tex);
    };
    destroy(this.fboFullA);
    destroy(this.fboFullB);
    destroy(this.fboEtf);
    destroy(this.fboHalf);
    destroy(this.fboQuarter);
    destroy(this.fboOutput);
    this.fboFullA = null;
    this.fboFullB = null;
    this.fboEtf = null;
    this.fboHalf = null;
    this.fboQuarter = null;
    this.fboOutput = null;
    this.vramBytes = 0;
  }

  private ensureFbos(w: number, h: number) {
    if (this.fboW === w && this.fboH === h && this.fboFullA && this.fboOutput) return;
    const gl = this.gl;
    this.canvas.width = w;
    this.canvas.height = h;
    this.fboW = w;
    this.fboH = h;

    this.destroyFboPool();

    const useHalfFloat = this.capabilities.canRenderHalfFloat;
    const fboFilter = useHalfFloat
      ? this.capabilities.canLinearFilterHalfFloat
        ? gl.LINEAR
        : gl.NEAREST
      : gl.LINEAR;

    const makeFbo = (fw: number, fh: number, forceRgba8 = false): FboTarget => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const isRgba8 = forceRgba8 || !useHalfFloat;
      const filter = isRgba8 ? gl.LINEAR : fboFilter;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      if (isRgba8) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.HALF_FLOAT, null);
      }

      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

      const bytesPerPixel = isRgba8 ? 4 : 8;
      return { fbo, tex, width: fw, height: fh, bytesPerPixel };
    };

    const hw = Math.max(16, Math.ceil(w / 2));
    const hh = Math.max(16, Math.ceil(h / 2));
    const qw = Math.max(16, Math.ceil(w / 4));
    const qh = Math.max(16, Math.ceil(h / 4));

    this.fboFullA = makeFbo(w, h, false);
    this.fboFullB = makeFbo(w, h, false);
    this.fboEtf = makeFbo(w, h, false);
    this.fboHalf = makeFbo(hw, hh, false);
    this.fboQuarter = makeFbo(qw, qh, false);
    this.fboOutput = makeFbo(w, h, true);

    this.vramBytes =
      (w * h * this.fboFullA.bytesPerPixel) * 3 +
      hw * hh * this.fboHalf.bytesPerPixel +
      qw * qh * this.fboQuarter.bytesPerPixel +
      w * h * this.fboOutput.bytesPerPixel;

    this.lastPass1Key = '';
    this.lastPass2Key = '';
  }

  private uploadLutIfNeeded(gamutModel: PaletteGamutModel, gamutKey: string) {
    if (this.lastLutKey === gamutKey) return;
    const gl = this.gl;
    const size = 16;
    const packed = new Uint8Array(size * size * size * 4);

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

  private getLinerTuning(params: WebGLPassParams) {
    const { width, height, settings } = params;
    const mode = resolveModeConfig(params);
    const linerActive = settings.pigmentLiner.enabled;
    const nib = settings.pigmentLiner.nibPreset;
    const scaleFactor = Math.max(width, height) / 1120;

    const areaCm2 = Math.max(50, settings.paperWidthCm * settings.paperHeightCm);
    const paperFineScale = Math.max(0.84, Math.min(1.18, 1.06 - (Math.sqrt(areaCm2) - 20) / 140));

    let fdogStrength = 0.0;
    let fdogSigmaC = 0.9;
    let fdogRho = 0.985;
    let fdogSharpness = 16.0;
    let dryBrushSkip = 0.14;
    let hatchDensity = 0.55;
    let hatchStrokeWidth = 0.068;

    if (linerActive) {
      fdogStrength = 0.92;
      fdogSigmaC =
        (nib === '0.1' ? 0.72 : nib === '0.3' ? 0.95 : 1.28) *
        paperFineScale *
        Math.max(0.82, Math.min(1.22, mode.xdogSigma / 1.15));
      fdogRho = nib === '0.1' ? 0.988 : nib === '0.3' ? 0.984 : 0.978;
      fdogSharpness = mode.xdogSharpness * (nib === '0.1' ? 1.15 : nib === '0.5' ? 0.92 : 1.02);
      dryBrushSkip = nib === '0.1' ? 0.10 : nib === '0.3' ? 0.16 : 0.22;
      hatchDensity = nib === '0.1' ? 0.78 : nib === '0.3' ? 0.55 : 0.34;
      hatchStrokeWidth = nib === '0.1' ? 0.054 : nib === '0.3' ? 0.072 : 0.095;
    } else if (mode.inkLineStrength > 0.01 && settings.inkLineStrength > 1) {
      fdogStrength = clamp(
        mode.inkLineStrength * (0.35 + (settings.inkLineStrength / 100) * 0.8),
        0,
        0.92
      );
      fdogSigmaC = Math.max(0.75, Math.min(1.4, mode.xdogSigma * 0.85));
      fdogRho = 0.983;
      fdogSharpness = mode.xdogSharpness * 0.92;
      dryBrushSkip = 0.18;
    }

    return {
      mode,
      scaleFactor,
      fdogStrength,
      fdogSigmaC,
      fdogRho,
      fdogSharpness,
      dryBrushSkip,
      hatchDensity,
      hatchStrokeWidth,
    };
  }

  public render(
    adjustedSourceRgba: Uint8ClampedArray,
    params: WebGLPassParams,
    gamutModel: PaletteGamutModel,
    gamutKey: string
  ): Uint8ClampedArray {
    if (this.isContextLostState()) {
      throw new Error('WebGL2 context lost');
    }

    const gl = this.gl;
    const { width, height, settings } = params;
    const isProxy = Boolean(params.isInteractiveProxy);
    const mode = resolveModeConfig(params);

    this.ensureFbos(width, height);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);

    const scaleFactor = Math.max(width, height) / 1120;
    const hasLinearFlag = this.capabilities.canLinearFilterHalfFloat ? 1.0 : 0.0;
    const isSignedFboFlag = this.capabilities.canRenderHalfFloat ? 1.0 : 0.0;

    // Resolution-independent parameters scaled consistently between 560px proxy, 1120px HQ, and 1400px export
    const effectiveRadius =
      mode.smoothRadiusPx * params.brushScaleRatio * Math.max(0.55, scaleFactor * 1.45);
    const effectiveEdgeThresh = clamp(
      mode.edgeThreshold + (settings.detailOffset / 100) * 0.14,
      0.04,
      0.35
    );
    const detailPreserve = clamp(
      0.16 + (settings.detailOffset / 100) * 0.22 - (settings.brushOffset / 100) * 0.12,
      0.04,
      0.42
    );

    const pass1Key = [
      params.sourceKey,
      width,
      height,
      mode.id,
      effectiveRadius.toFixed(2),
      effectiveEdgeThresh.toFixed(3),
      detailPreserve.toFixed(3),
      mode.anisotropyStrength.toFixed(3),
      isProxy ? 1 : 0,
    ].join('|');

    if (pass1Key !== this.lastPass1Key) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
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

      // 1) ETF Init + Smooth (HQ: 2 smooth passes; Proxy: 1 smooth pass; result always lands in fboEtf)
      gl.viewport(0, 0, width, height);
      if (isProxy) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFullA!.fbo);
        gl.useProgram(this.progEtfInit);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
        this.set1i(this.progEtfInit, 'uSource', 0);
        this.set2f(this.progEtfInit, 'uTexel', 1 / width, 1 / height);
        this.set1f(this.progEtfInit, 'uIsSignedFbo', isSignedFboFlag);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboEtf!.fbo);
        gl.useProgram(this.progEtfSmooth);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fboFullA!.tex);
        this.set1i(this.progEtfSmooth, 'uEtf', 0);
        this.set2f(this.progEtfSmooth, 'uTexel', 1 / width, 1 / height);
        this.set2f(this.progEtfSmooth, 'uTexSize', width, height);
        this.set1f(this.progEtfSmooth, 'uHasLinear', hasLinearFlag);
        this.set1f(this.progEtfSmooth, 'uIsSignedFbo', isSignedFboFlag);
        this.set1f(this.progEtfSmooth, 'uRadiusPx', Math.max(1.5, 3.2 * scaleFactor));
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboEtf!.fbo);
        gl.useProgram(this.progEtfInit);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
        this.set1i(this.progEtfInit, 'uSource', 0);
        this.set2f(this.progEtfInit, 'uTexel', 1 / width, 1 / height);
        this.set1f(this.progEtfInit, 'uIsSignedFbo', isSignedFboFlag);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFullA!.fbo);
        gl.useProgram(this.progEtfSmooth);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fboEtf!.tex);
        this.set1i(this.progEtfSmooth, 'uEtf', 0);
        this.set2f(this.progEtfSmooth, 'uTexel', 1 / width, 1 / height);
        this.set2f(this.progEtfSmooth, 'uTexSize', width, height);
        this.set1f(this.progEtfSmooth, 'uHasLinear', hasLinearFlag);
        this.set1f(this.progEtfSmooth, 'uIsSignedFbo', isSignedFboFlag);
        this.set1f(this.progEtfSmooth, 'uRadiusPx', Math.max(1.6, 3.6 * scaleFactor));
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboEtf!.fbo);
        gl.useProgram(this.progEtfSmooth);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fboFullA!.tex);
        this.set1i(this.progEtfSmooth, 'uEtf', 0);
        this.set2f(this.progEtfSmooth, 'uTexel', 1 / width, 1 / height);
        this.set2f(this.progEtfSmooth, 'uTexSize', width, height);
        this.set1f(this.progEtfSmooth, 'uHasLinear', hasLinearFlag);
        this.set1f(this.progEtfSmooth, 'uIsSignedFbo', isSignedFboFlag);
        this.set1f(this.progEtfSmooth, 'uRadiusPx', Math.max(1.4, 2.8 * scaleFactor));
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      // 2) Pyramid Downsample 1/2 + Medium Oriented Bilateral Wash -> fboHalf
      const hw = this.fboHalf!.width;
      const hh = this.fboHalf!.height;
      gl.viewport(0, 0, hw, hh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboHalf!.fbo);
      gl.useProgram(this.progPyramidHalf);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      this.set1i(this.progPyramidHalf, 'uSource', 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fboEtf!.tex);
      this.set1i(this.progPyramidHalf, 'uEtf', 1);
      this.set2f(this.progPyramidHalf, 'uSrcTexel', 1 / width, 1 / height);
      this.set2f(this.progPyramidHalf, 'uSrcSize', width, height);
      this.set1f(this.progPyramidHalf, 'uHasLinear', hasLinearFlag);
      this.set1f(this.progPyramidHalf, 'uIsSignedFbo', isSignedFboFlag);
      this.set1f(this.progPyramidHalf, 'uEdgeThreshold', effectiveEdgeThresh);
      this.set1f(this.progPyramidHalf, 'uScaleFactor', scaleFactor);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 3) Pyramid Downsample 1/4 + Coarse Kuwahara & Broad Anisotropic Wash -> fboQuarter
      const qw = this.fboQuarter!.width;
      const qh = this.fboQuarter!.height;
      gl.viewport(0, 0, qw, qh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboQuarter!.fbo);
      gl.useProgram(this.progPyramidQuarter);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboHalf!.tex);
      this.set1i(this.progPyramidQuarter, 'uHalf', 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fboEtf!.tex);
      this.set1i(this.progPyramidQuarter, 'uEtf', 1);
      this.set2f(this.progPyramidQuarter, 'uHalfTexel', 1 / hw, 1 / hh);
      this.set2f(this.progPyramidQuarter, 'uHalfSize', hw, hh);
      this.set2f(this.progPyramidQuarter, 'uFullSize', width, height);
      this.set1f(this.progPyramidQuarter, 'uHasLinear', hasLinearFlag);
      this.set1f(this.progPyramidQuarter, 'uIsSignedFbo', isSignedFboFlag);
      this.set1f(this.progPyramidQuarter, 'uEffectiveRadius', effectiveRadius);
      this.set1f(this.progPyramidQuarter, 'uEdgeThreshold', effectiveEdgeThresh);
      this.set1f(this.progPyramidQuarter, 'uAnisotropy', mode.anisotropyStrength);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 4) Edge-Guided Oklab Bilateral Upsample + Local-Variance Merge -> fboFullA
      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFullA!.fbo);
      gl.useProgram(this.progEdgeUpMerge);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      this.set1i(this.progEdgeUpMerge, 'uSource', 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fboHalf!.tex);
      this.set1i(this.progEdgeUpMerge, 'uHalf', 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.fboQuarter!.tex);
      this.set1i(this.progEdgeUpMerge, 'uQuarter', 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.fboEtf!.tex);
      this.set1i(this.progEdgeUpMerge, 'uEtf', 3);
      this.set2f(this.progEdgeUpMerge, 'uFullTexel', 1 / width, 1 / height);
      this.set2f(this.progEdgeUpMerge, 'uFullSize', width, height);
      this.set2f(this.progEdgeUpMerge, 'uHalfSize', hw, hh);
      this.set2f(this.progEdgeUpMerge, 'uQuarterSize', qw, qh);
      this.set2f(this.progEdgeUpMerge, 'uQuarterTexel', 1 / qw, 1 / qh);
      this.set1f(this.progEdgeUpMerge, 'uHasLinear', hasLinearFlag);
      this.set1f(this.progEdgeUpMerge, 'uDetailPreserve', detailPreserve);
      this.set1f(this.progEdgeUpMerge, 'uEdgeThreshold', effectiveEdgeThresh);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      this.lastPass1Key = pass1Key;
      this.lastPass2Key = '';
    }

    // Pass 2: Wash Physics + Oklab Highlight Reserve + Beer-Lambert Glazing + Warmth-Preserving Harmonization -> fboFullB
    this.uploadLutIfNeeded(gamutModel, gamutKey);

    const effectiveWarpPx =
      mode.warpDisplacementPx * (0.2 + (settings.wetnessSpread / 100) * 1.45) * Math.max(0.55, scaleFactor * 1.35);
    const effectiveWetEdge = mode.wetEdgeStrength * (settings.wetEdgeIntensity / 55);
    const effectiveWashLift = (settings.washTransparency / 100) * 0.15;
    const linerActive = settings.pigmentLiner.enabled;
    const replaceDarkWash =
      linerActive &&
      settings.pigmentLiner.shadowMode === 'contour-with-hatching' &&
      settings.pigmentLiner.replaceDarkWashWithHatch
        ? 1.0
        : 0.0;

    const pass2Key = [
      this.lastPass1Key,
      gamutKey,
      effectiveWarpPx.toFixed(2),
      mode.warpNoiseScale.toFixed(2),
      effectiveWetEdge.toFixed(3),
      mode.highlightClip.toFixed(3),
      effectiveWashLift.toFixed(3),
      mode.saturationBoost.toFixed(3),
      mode.contrastBoost.toFixed(3),
      settings.paletteRemapStrength,
      replaceDarkWash,
    ].join('|');

    gl.viewport(0, 0, width, height);
    if (pass2Key !== this.lastPass2Key) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFullB!.fbo);
      gl.useProgram(this.progWashPhysics);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboFullA!.tex);
      this.set1i(this.progWashPhysics, 'uAbstract', 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.fboEtf!.tex);
      this.set1i(this.progWashPhysics, 'uEtf', 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      this.set1i(this.progWashPhysics, 'uGamutLut', 2);

      this.set2f(this.progWashPhysics, 'uTexel', 1 / width, 1 / height);
      this.set2f(this.progWashPhysics, 'uResolution', width, height);
      this.set1f(this.progWashPhysics, 'uHasLinear', hasLinearFlag);
      this.set1f(this.progWashPhysics, 'uScaleFactor', scaleFactor);
      this.set1f(this.progWashPhysics, 'uWarpDispPx', effectiveWarpPx);
      this.set1f(this.progWashPhysics, 'uWarpNoiseScale', mode.warpNoiseScale);
      this.set1f(this.progWashPhysics, 'uWetEdgeStrength', effectiveWetEdge);
      this.set1f(this.progWashPhysics, 'uHighlightClip', mode.highlightClip);
      this.set1f(this.progWashPhysics, 'uWashTransparency', effectiveWashLift);
      this.set1f(this.progWashPhysics, 'uSatBoost', mode.saturationBoost);
      this.set1f(this.progWashPhysics, 'uContrastBoost', mode.contrastBoost);
      this.set1f(this.progWashPhysics, 'uPaletteBlend', settings.paletteRemapStrength / 100);
      this.set1f(this.progWashPhysics, 'uReplaceDarkWash', replaceDarkWash);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      this.lastPass2Key = pass2Key;
    }

    // Debug Pass 1 (Abstracted Pyramid) or Pass 2 (Wash Physics without Ink/Paper) -> encode to RGBA8 fboOutput
    if (settings.debugPass === 1 || settings.debugPass === 2) {
      const linearSource = settings.debugPass === 1 ? this.fboFullA!.tex : this.fboFullB!.tex;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOutput!.fbo);
      gl.useProgram(this.progDebugBlit);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, linearSource);
      this.set1i(this.progDebugBlit, 'uLinearTex', 0);
      this.set2f(this.progDebugBlit, 'uTexSize', width, height);
      this.set1f(this.progDebugBlit, 'uHasLinear', hasLinearFlag);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else {
      // Pass Final (Debug Pass 3 = Wash + FDoG/Hatching without Paper; Debug Pass 4 = Full Composite) -> RGBA8 fboOutput
      this.runFinalComposite(params, false);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOutput!.fbo);
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return new Uint8ClampedArray(out.buffer);
  }

  private runFinalComposite(params: WebGLPassParams, sheetMode: boolean) {
    const gl = this.gl;
    const { width, height, settings } = params;
    const tuning = this.getLinerTuning(params);
    const hasLinearFlag = this.capabilities.canLinearFilterHalfFloat ? 1.0 : 0.0;
    const isSignedFboFlag = this.capabilities.canRenderHalfFloat ? 1.0 : 0.0;
    const effectivePaper = tuning.mode.paperStrength * (settings.paperGrain / 45);
    const enableHatching =
      settings.pigmentLiner.enabled &&
      settings.pigmentLiner.shadowMode === 'contour-with-hatching'
        ? 1.0
        : 0.0;

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOutput!.fbo);
    gl.useProgram(this.progFinalFdog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboFullB!.tex);
    this.set1i(this.progFinalFdog, 'uWash', 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboFullA!.tex);
    this.set1i(this.progFinalFdog, 'uAbstract', 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.fboEtf!.tex);
    this.set1i(this.progFinalFdog, 'uEtf', 2);

    this.set2f(this.progFinalFdog, 'uTexel', 1 / width, 1 / height);
    this.set2f(this.progFinalFdog, 'uResolution', width, height);
    this.set1f(this.progFinalFdog, 'uHasLinear', hasLinearFlag);
    this.set1f(this.progFinalFdog, 'uIsSignedFbo', isSignedFboFlag);
    this.set1f(this.progFinalFdog, 'uScaleFactor', tuning.scaleFactor);
    this.set1f(this.progFinalFdog, 'uPaperStrength', effectivePaper);
    this.set1f(this.progFinalFdog, 'uFdogStrength', tuning.fdogStrength);
    this.set1f(this.progFinalFdog, 'uFdogSigmaC', tuning.fdogSigmaC);
    this.set1f(this.progFinalFdog, 'uFdogRho', tuning.fdogRho);
    this.set1f(this.progFinalFdog, 'uFdogSharpness', tuning.fdogSharpness);
    this.set1f(this.progFinalFdog, 'uHighlightSuppress', tuning.mode.sketchHighlightSuppress);
    this.set1f(this.progFinalFdog, 'uCoherenceBoost', tuning.mode.sketchCoherenceBoost);
    this.set1f(this.progFinalFdog, 'uDryBrushSkip', tuning.dryBrushSkip);
    this.set1f(this.progFinalFdog, 'uEnableHatching', enableHatching);
    this.set1f(this.progFinalFdog, 'uHatchDensity', tuning.hatchDensity);
    this.set1f(this.progFinalFdog, 'uHatchStrokeWidth', tuning.hatchStrokeWidth);
    this.set1f(this.progFinalFdog, 'uIsProxy', params.isInteractiveProxy ? 1.0 : 0.0);
    this.set1f(this.progFinalFdog, 'uSheetMode', sheetMode ? 1.0 : 0.0);
    this.set1f(this.progFinalFdog, 'uDebugPass', settings.debugPass);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /**
   * Renders a pure white-background Pigment Ink & Aperiodic Cross-Hatching tracing sheet for export.
   */
  public renderLinerSheet(params: WebGLPassParams): Uint8ClampedArray {
    if (this.isContextLostState()) {
      throw new Error('WebGL2 context lost');
    }
    const gl = this.gl;
    const { width, height } = params;
    if (!this.fboFullA || !this.fboEtf || this.fboW !== width || this.fboH !== height) {
      throw new Error('renderLinerSheet must be called after render() for matching dimensions');
    }

    this.runFinalComposite(params, true);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOutput!.fbo);
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return new Uint8ClampedArray(out.buffer);
  }

  /**
   * Renders the ETF flow-guided underdrawing using Pass 1 abstracted Oklab lightness (fboFullA)
   * and smoothed ETF (fboEtf) populated by render(), leaving all Pass 1/Pass 2 caches intact.
   */
  public renderSketch(params: WebGLPassParams): Uint8ClampedArray {
    if (this.isContextLostState()) {
      throw new Error('WebGL2 context lost');
    }
    const gl = this.gl;
    const { width, height, settings } = params;
    const mode = resolveModeConfig(params);

    if (!this.fboFullA || !this.fboEtf || !this.fboOutput || this.fboW !== width || this.fboH !== height) {
      throw new Error('renderSketch must be called after render() for matching dimensions');
    }

    const scaleFactor = Math.max(width, height) / 1120;
    const areaCm2 = Math.max(50, settings.paperWidthCm * settings.paperHeightCm);
    const paperSimplifyRatio = Math.max(0.82, Math.min(1.55, 1.32 - (Math.sqrt(areaCm2) - 14) / 55));
    const userSimplify = 0.68 + (settings.sketchSimplification / 100) * 1.15;
    const effectiveSigma = clamp(mode.xdogSigma * paperSimplifyRatio * userSimplify, 0.85, 3.2);
    const effectiveThresh =
      mode.xdogThreshold +
      ((settings.sketchSensitivity - 55) / 100) * 0.025 -
      ((settings.sketchSimplification - 52) / 100) * 0.016;
    const weight = 0.28 + (settings.sketchWeight / 100) * 0.85;
    const hasLinearFlag = this.capabilities.canLinearFilterHalfFloat ? 1.0 : 0.0;
    const isSignedFboFlag = this.capabilities.canRenderHalfFloat ? 1.0 : 0.0;

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOutput.fbo);
    gl.useProgram(this.progSketch);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboFullA.tex);
    this.set1i(this.progSketch, 'uAbstract', 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboEtf.tex);
    this.set1i(this.progSketch, 'uEtf', 1);

    this.set2f(this.progSketch, 'uTexel', 1 / width, 1 / height);
    this.set2f(this.progSketch, 'uResolution', width, height);
    this.set1f(this.progSketch, 'uHasLinear', hasLinearFlag);
    this.set1f(this.progSketch, 'uIsSignedFbo', isSignedFboFlag);
    this.set1f(this.progSketch, 'uScaleFactor', scaleFactor);
    this.set1f(this.progSketch, 'uSigma', effectiveSigma);
    this.set1f(this.progSketch, 'uSharpness', mode.xdogSharpness);
    this.set1f(this.progSketch, 'uThreshold', effectiveThresh);
    this.set1f(this.progSketch, 'uWeight', weight);
    this.set1f(this.progSketch, 'uHighlightSuppress', mode.sketchHighlightSuppress);
    this.set1f(this.progSketch, 'uCoherenceBoost', mode.sketchCoherenceBoost);
    this.set1f(this.progSketch, 'uShadowBoundary', settings.sketchShadowBoundary ? 1.0 : 0.0);
    this.set1f(this.progSketch, 'uPencilTexture', settings.sketchPencilTexture ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOutput.fbo);
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return new Uint8ClampedArray(out.buffer);
  }

  public dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLostBound, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestoredBound, false);

    const gl = this.gl;
    this.destroyFboPool();
    gl.deleteProgram(this.progEtfInit);
    gl.deleteProgram(this.progEtfSmooth);
    gl.deleteProgram(this.progPyramidHalf);
    gl.deleteProgram(this.progPyramidQuarter);
    gl.deleteProgram(this.progEdgeUpMerge);
    gl.deleteProgram(this.progWashPhysics);
    gl.deleteProgram(this.progFinalFdog);
    gl.deleteProgram(this.progSketch);
    gl.deleteProgram(this.progDebugBlit);
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.lutTex);
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
  }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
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
