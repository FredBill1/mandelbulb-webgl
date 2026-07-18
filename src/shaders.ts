export const vertexShaderSource = `#version 300 es
precision highp float;

const vec2 POSITIONS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

void main() {
  gl_Position = vec4(POSITIONS[gl_VertexID], 0.0, 1.0);
}
`;

export const fragmentShaderSource = `#version 300 es
precision highp float;

out vec4 outColor;

uniform vec2 uResolution;
uniform vec3 uCameraPosition;
uniform vec3 uCameraUp;
uniform float uPolarOffset;
uniform float uPower;
uniform int uIterations;
uniform int uMaxMarchSteps;
uniform int uShadowSteps;
uniform int uAoSamples;
uniform int uAaSamples;

const float PI = 3.14159265359;
const float MAX_DISTANCE = 12.0;
const float BOUND_RADIUS = 1.62;
const int MAX_MARCH_STEPS = 192;
const int MAX_FRACTAL_ITERATIONS = 20;
const int MAX_SHADOW_STEPS = 64;
const int MAX_AO_SAMPLES = 5;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float valueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  return mix(
    mix(
      mix(hash31(i + vec3(0, 0, 0)), hash31(i + vec3(1, 0, 0)), f.x),
      mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x),
      f.y
    ),
    mix(
      mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
      mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm(vec3 p) {
  float sum = 0.0;
  float amplitude = 0.5;
  mat3 rotation = mat3(
     0.00,  0.80,  0.60,
    -0.80,  0.36, -0.48,
    -0.60, -0.48,  0.64
  );

  for (int i = 0; i < 4; i++) {
    sum += amplitude * valueNoise(p);
    p = rotation * p * 2.03 + vec3(1.7, 4.1, 2.6);
    amplitude *= 0.5;
  }
  return sum;
}

float mandelbulbDE(vec3 worldPosition) {
  // Reorient the canonical bulb so its axis is aligned to world Y.
  vec3 position = worldPosition.xzy;
  vec3 z = position;
  float derivative = 1.0;
  float radius = 0.0;

  for (int i = 0; i < MAX_FRACTAL_ITERATIONS; i++) {
    if (i >= uIterations) break;

    radius = length(z);
    if (radius > 4.0) break;

    float safeRadius = max(radius, 0.000001);
    float latitude = asin(clamp(z.z / safeRadius, -1.0, 1.0)) + uPolarOffset;
    float azimuth = atan(z.y, z.x);
    float poweredRadius = pow(safeRadius, uPower);

    derivative = pow(safeRadius, uPower - 1.0) * uPower * derivative + 1.0;
    latitude *= uPower;
    azimuth *= uPower;

    z = poweredRadius * vec3(
      cos(azimuth) * cos(latitude),
      sin(azimuth) * cos(latitude),
      sin(latitude)
    ) + position;
  }

  return 0.5 * log(max(radius, 0.000001)) * radius / derivative;
}

bool intersectBoundingSphere(vec3 rayOrigin, vec3 rayDirection, out float nearT, out float farT) {
  float b = dot(rayOrigin, rayDirection);
  float c = dot(rayOrigin, rayOrigin) - BOUND_RADIUS * BOUND_RADIUS;
  float discriminant = b * b - c;
  if (discriminant < 0.0) return false;

  float root = sqrt(discriminant);
  nearT = max(0.0, -b - root);
  farT = -b + root;
  return farT > nearT;
}

float rayMarch(vec3 rayOrigin, vec3 rayDirection, out float stepRatio) {
  float nearT;
  float farT;
  if (!intersectBoundingSphere(rayOrigin, rayDirection, nearT, farT)) {
    stepRatio = 0.0;
    return -1.0;
  }

  float distanceAlongRay = nearT;
  for (int i = 0; i < MAX_MARCH_STEPS; i++) {
    if (i >= uMaxMarchSteps) break;
    vec3 position = rayOrigin + rayDirection * distanceAlongRay;
    float distanceToSurface = mandelbulbDE(position);
    float epsilon = max(0.00022, distanceAlongRay * 0.000075);

    if (distanceToSurface < epsilon) {
      stepRatio = float(i) / float(max(uMaxMarchSteps, 1));
      return distanceAlongRay;
    }

    distanceAlongRay += max(distanceToSurface * 0.72, epsilon * 0.6);
    if (distanceAlongRay > min(farT, MAX_DISTANCE)) break;
  }

  stepRatio = 1.0;
  return -1.0;
}

vec3 estimateNormal(vec3 position, float epsilon) {
  vec2 e = vec2(1.0, -1.0) * 0.5773 * epsilon;
  return normalize(
    e.xyy * mandelbulbDE(position + e.xyy) +
    e.yyx * mandelbulbDE(position + e.yyx) +
    e.yxy * mandelbulbDE(position + e.yxy) +
    e.xxx * mandelbulbDE(position + e.xxx)
  );
}

float ambientOcclusion(vec3 position, vec3 normal) {
  float occlusion = 0.0;
  float weight = 1.0;

  for (int i = 1; i <= MAX_AO_SAMPLES; i++) {
    if (i > uAoSamples) break;
    float sampleDistance = 0.035 * float(i);
    float fieldDistance = mandelbulbDE(position + normal * sampleDistance);
    occlusion += (sampleDistance - fieldDistance) * weight;
    weight *= 0.58;
  }

  return clamp(1.0 - occlusion * 2.3, 0.19, 1.0);
}

float softShadow(vec3 rayOrigin, vec3 lightDirection) {
  float visibility = 1.0;
  float distanceAlongRay = 0.025;

  for (int i = 0; i < MAX_SHADOW_STEPS; i++) {
    if (i >= uShadowSteps) break;
    float distanceToSurface = mandelbulbDE(rayOrigin + lightDirection * distanceAlongRay);
    visibility = min(visibility, 13.0 * max(distanceToSurface, 0.0) / distanceAlongRay);
    distanceAlongRay += clamp(distanceToSurface, 0.012, 0.12);
    if (distanceAlongRay > 3.0 || visibility < 0.015) break;
  }

  return smoothstep(0.02, 0.95, visibility);
}

vec3 environmentColor(vec3 direction) {
  float skyAmount = smoothstep(-0.55, 0.85, direction.y);
  vec3 lower = vec3(0.024, 0.027, 0.025);
  vec3 upper = vec3(0.19, 0.195, 0.185);
  vec3 environment = mix(lower, upper, skyAmount);

  vec3 lightDirection = normalize(vec3(-0.52, 0.74, 0.42));
  float broadGlow = pow(max(dot(direction, lightDirection), 0.0), 18.0);
  float focusedGlow = pow(max(dot(direction, lightDirection), 0.0), 220.0);
  environment += vec3(0.62, 0.59, 0.51) * broadGlow * 0.34;
  environment += vec3(1.0, 0.94, 0.82) * focusedGlow * 1.7;
  return environment;
}

float distributionGGX(float nDotH, float roughness) {
  float alpha = roughness * roughness;
  float alpha2 = alpha * alpha;
  float denominator = nDotH * nDotH * (alpha2 - 1.0) + 1.0;
  return alpha2 / max(PI * denominator * denominator, 0.00001);
}

float geometrySmith(float nDotV, float nDotL, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  float view = nDotV / mix(nDotV, 1.0, k);
  float light = nDotL / mix(nDotL, 1.0, k);
  return view * light;
}

vec3 fresnelSchlick(float cosine, vec3 f0) {
  return f0 + (1.0 - f0) * pow(1.0 - cosine, 5.0);
}

vec3 shadeSurface(vec3 position, vec3 normal, vec3 viewDirection, float marchRatio) {
  vec3 lightDirection = normalize(vec3(-0.52, 0.74, 0.42));
  vec3 halfVector = normalize(viewDirection + lightDirection);

  float nDotV = max(dot(normal, viewDirection), 0.001);
  float nDotL = max(dot(normal, lightDirection), 0.0);
  float nDotH = max(dot(normal, halfVector), 0.0);
  float vDotH = max(dot(viewDirection, halfVector), 0.0);

  // Monochrome micro-variation keeps the material tactile without visible veining.
  float fineGrain = fbm(position * 5.5);
  float microGrain = valueNoise(position * 25.0);
  float surfaceVariation = mix(0.99, 1.012, fineGrain) * mix(0.997, 1.003, microGrain);
  vec3 ivory = vec3(0.90, 0.845, 0.72) * surfaceVariation;
  float roughness = clamp(0.31 + (fineGrain - 0.5) * 0.035, 0.28, 0.35);

  vec3 f0 = vec3(0.045);
  vec3 fresnel = fresnelSchlick(vDotH, f0);
  float distribution = distributionGGX(nDotH, roughness);
  float geometry = geometrySmith(nDotV, nDotL, roughness);
  vec3 specular = distribution * geometry * fresnel / max(4.0 * nDotV * nDotL, 0.001);

  float shadow = softShadow(position + normal * 0.0022, lightDirection);
  float ao = ambientOcclusion(position, normal);
  vec3 keyLight = vec3(1.0, 0.965, 0.89) * 3.3;
  vec3 direct = ((vec3(1.0) - fresnel) * ivory / PI + specular) * keyLight * nDotL * shadow;

  vec3 fillDirection = normalize(vec3(0.72, 0.16, -0.68));
  float fill = max(dot(normal, fillDirection), 0.0);
  vec3 ambientBasis = vec3(0.105) + environmentColor(normal) * (0.69 + fill * 0.16);
  vec3 ambient = ivory * ambientBasis * (0.4 + 0.6 * ao);

  vec3 reflectionDirection = reflect(-viewDirection, normal);
  vec3 reflection = environmentColor(reflectionDirection);
  vec3 grazingFresnel = fresnelSchlick(nDotV, f0);

  float rim = pow(1.0 - nDotV, 3.0);
  vec3 rimLight = vec3(0.88, 0.89, 0.85) * rim * 0.24 * ao;
  vec3 depthTint = ivory * (1.0 - marchRatio) * 0.025;

  return direct + ambient + reflection * grazingFresnel * 0.78 + rimLight + depthTint;
}

vec3 acesToneMap(vec3 color) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
}

vec3 renderSample(vec2 fragmentPosition) {
  vec3 cameraTarget = vec3(0.0, -0.03, 0.0);
  vec3 forward = normalize(cameraTarget - uCameraPosition);
  vec3 right = normalize(cross(forward, uCameraUp));
  vec3 up = normalize(cross(right, forward));

  vec2 screenPosition = (fragmentPosition * 2.0 - uResolution) / uResolution.y;
  float fieldOfView = tan(radians(21.0));
  vec3 rayDirection = normalize(
    forward + right * screenPosition.x * fieldOfView + up * screenPosition.y * fieldOfView
  );

  float marchRatio;
  float hitDistance = rayMarch(uCameraPosition, rayDirection, marchRatio);
  if (hitDistance < 0.0) {
    return environmentColor(rayDirection);
  }

  vec3 position = uCameraPosition + rayDirection * hitDistance;
  float normalEpsilon = max(0.00045, hitDistance * 0.00011);
  vec3 normal = estimateNormal(position, normalEpsilon);
  return shadeSurface(position, normal, -rayDirection, marchRatio);
}

void main() {
  vec2 pixel = gl_FragCoord.xy;
  vec3 color = vec3(0.0);

  if (uAaSamples <= 1) {
    color = renderSample(pixel);
  } else if (uAaSamples <= 2) {
    color += renderSample(pixel + vec2(-0.25,  0.25));
    color += renderSample(pixel + vec2( 0.25, -0.25));
    color *= 0.5;
  } else {
    color += renderSample(pixel + vec2(-0.25, -0.25));
    color += renderSample(pixel + vec2( 0.25, -0.25));
    color += renderSample(pixel + vec2(-0.25,  0.25));
    color += renderSample(pixel + vec2( 0.25,  0.25));
    color *= 0.25;
  }

  vec2 uv = gl_FragCoord.xy / uResolution;
  float vignette = 1.0 - 0.18 * dot(uv - 0.5, uv - 0.5);
  color *= vignette;
  color = acesToneMap(color);

  float dither = (hash31(vec3(gl_FragCoord.xy, 0.5)) - 0.5) / 255.0;
  color = pow(color, vec3(1.0 / 2.2)) + dither;
  outColor = vec4(color, 1.0);
}
`;
