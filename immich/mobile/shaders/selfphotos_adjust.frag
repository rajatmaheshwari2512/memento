// adjust-core.glsl sha256: 3935f2aacd612096381b6eccbe228af80043b04855c10f2e7afb71989166186c
#version 460 core

#include <flutter/runtime_effect.glsl>

precision highp float;

#include "../../web/src/lib/ai-edit/adjust/adjust-core.glsl"

out vec4 fragColor;

void main() {
  fragColor = adjustPixel(FlutterFragCoord().xy);
}
