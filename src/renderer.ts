import { fragmentShaderSource, vertexShaderSource } from './shaders';
import { cloneQualitySettings, type QualitySettings } from './quality';
import { rotateVector } from './quaternion';
import type { ViewerState } from './types';

interface UniformLocations {
  resolution: WebGLUniformLocation;
  cameraPosition: WebGLUniformLocation;
  cameraUp: WebGLUniformLocation;
  polarOffset: WebGLUniformLocation;
  power: WebGLUniformLocation;
  iterations: WebGLUniformLocation;
  maxMarchSteps: WebGLUniformLocation;
  shadowSteps: WebGLUniformLocation;
  aoSamples: WebGLUniformLocation;
  aaSamples: WebGLUniformLocation;
}

export class MandelbulbRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vertexArray: WebGLVertexArrayObject;
  private readonly uniforms: UniformLocations;
  private inFlightFence: WebGLSync | null = null;

  private quality: QualitySettings;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    quality: Readonly<QualitySettings>,
  ) {
    const context = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });

    if (!context) {
      throw new Error('WebGL2 is unavailable.');
    }

    this.gl = context;
    this.quality = cloneQualitySettings(quality);
    this.program = this.createProgram(vertexShaderSource, fragmentShaderSource);

    const vertexArray = context.createVertexArray();
    if (!vertexArray) {
      context.deleteProgram(this.program);
      throw new Error('Unable to create a WebGL vertex array.');
    }
    this.vertexArray = vertexArray;

    this.uniforms = {
      resolution: this.getUniformLocation('uResolution'),
      cameraPosition: this.getUniformLocation('uCameraPosition'),
      cameraUp: this.getUniformLocation('uCameraUp'),
      polarOffset: this.getUniformLocation('uPolarOffset'),
      power: this.getUniformLocation('uPower'),
      iterations: this.getUniformLocation('uIterations'),
      maxMarchSteps: this.getUniformLocation('uMaxMarchSteps'),
      shadowSteps: this.getUniformLocation('uShadowSteps'),
      aoSamples: this.getUniformLocation('uAoSamples'),
      aaSamples: this.getUniformLocation('uAaSamples'),
    };

    context.disable(context.DEPTH_TEST);
    context.disable(context.CULL_FACE);
    context.clearColor(0.024, 0.027, 0.025, 1);
  }

  setQuality(quality: Readonly<QualitySettings>): void {
    this.quality = cloneQualitySettings(quality);
  }

  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    const gl = this.gl;
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const width = Math.max(1, cssWidth);
    const height = Math.max(1, cssHeight);
    const nativePixelRatio = Math.min(Math.max(1, devicePixelRatio), 2);
    const renderScale = Math.min(
      nativePixelRatio * this.quality.resolutionScale,
      2,
      maxViewport[0] / width,
      maxViewport[1] / height,
    );
    const pixelWidth = Math.max(1, Math.floor(width * renderScale));
    const pixelHeight = Math.max(1, Math.floor(height * renderScale));

    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }

    gl.viewport(0, 0, pixelWidth, pixelHeight);
  }

  canSubmitFrame(): boolean {
    if (!this.inFlightFence) return true;

    const gl = this.gl;
    const result = gl.clientWaitSync(this.inFlightFence, 0, 0);
    if (result === gl.TIMEOUT_EXPIRED) return false;

    gl.deleteSync(this.inFlightFence);
    this.inFlightFence = null;
    return true;
  }

  render(state: Readonly<ViewerState>): void {
    const gl = this.gl;
    const aspectRatio = this.canvas.width / this.canvas.height;
    const portraitFraming = Math.max(1, 0.7 / aspectRatio);
    const framedDistance = state.distance * portraitFraming;
    const cameraPosition = rotateVector(state.cameraOrientation, {
      x: 0,
      y: 0,
      z: framedDistance,
    });
    const cameraUp = rotateVector(state.cameraOrientation, { x: 0, y: 1, z: 0 });

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vertexArray);
    gl.uniform2f(this.uniforms.resolution, this.canvas.width, this.canvas.height);
    gl.uniform3f(
      this.uniforms.cameraPosition,
      cameraPosition.x,
      cameraPosition.y,
      cameraPosition.z,
    );
    gl.uniform3f(this.uniforms.cameraUp, cameraUp.x, cameraUp.y, cameraUp.z);
    gl.uniform1f(this.uniforms.polarOffset, (state.polarOffsetDeg * Math.PI) / 180);
    gl.uniform1f(this.uniforms.power, state.power);
    gl.uniform1i(this.uniforms.iterations, state.iterations);
    gl.uniform1i(this.uniforms.maxMarchSteps, this.quality.raySteps);
    gl.uniform1i(this.uniforms.shadowSteps, this.quality.shadowSteps);
    gl.uniform1i(this.uniforms.aoSamples, this.quality.aoSamples);
    gl.uniform1i(this.uniforms.aaSamples, this.quality.aaSamples);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    this.inFlightFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  dispose(): void {
    if (this.inFlightFence) {
      this.gl.deleteSync(this.inFlightFence);
      this.inFlightFence = null;
    }
    this.gl.deleteVertexArray(this.vertexArray);
    this.gl.deleteProgram(this.program);
  }

  private createProgram(vertexSource: string, fragmentSource: string): WebGLProgram {
    const gl = this.gl;
    const vertexShader = this.compileShader(gl.VERTEX_SHADER, vertexSource, 'vertex');
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, fragmentSource, 'fragment');
    const program = gl.createProgram();

    if (!program) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      throw new Error('Unable to create the WebGL shader program.');
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? 'Unknown program link error.';
      gl.deleteProgram(program);
      throw new Error(`Shader link failed: ${log}`);
    }

    return program;
  }

  private compileShader(type: number, source: string, label: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) {
      throw new Error(`Unable to create the ${label} shader.`);
    }

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compilation error.';
      gl.deleteShader(shader);
      throw new Error(`${label} shader compilation failed: ${log}`);
    }

    return shader;
  }

  private getUniformLocation(name: string): WebGLUniformLocation {
    const location = this.gl.getUniformLocation(this.program, name);
    if (!location) {
      throw new Error(`Required shader uniform "${name}" is missing.`);
    }
    return location;
  }
}
