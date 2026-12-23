import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { MediaStreamTrack, RTCPeerConnection, RtpPacket, useVP8 } from 'werift';
import type { PerformanceMode } from '../src/lib/types.ts';
import { appConfig } from './config.ts';

interface StreamEncodingProfile {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
}

export function getWebRtcEncodingProfile(mode: PerformanceMode): StreamEncodingProfile {
  // All presets maintain the exact 16:10 Samsung Galaxy Tab S7+ aspect ratio (2800x1752)
  switch (mode) {
    case 'low_bandwidth':
      return { width: 800, height: 500, fps: 12, bitrateKbps: 1200 };
    case 'smooth':
      return { width: 1120, height: 700, fps: 20, bitrateKbps: 3500 };
    case 'high_quality':
      return { width: 1400, height: 876, fps: 15, bitrateKbps: 5000 };
    case 'balanced':
    default:
      return { width: 1120, height: 700, fps: 15, bitrateKbps: 2500 };
  }
}

interface ViewerPeer {
  sessionId: string;
  guestId: string;
  pc: RTCPeerConnection;
  track: MediaStreamTrack;
  connected: boolean;
}

export interface EmulatorStatusSnapshot {
  uptimeMs: number;
  booted: boolean;
  heartbeat: number;
  version: string;
}

export class WebRtcVideoBridge {
  private grpcClient: any = null;
  private grpcPort: number | null = null;
  private screenshotStream: any = null;
  private ffmpegProc: ChildProcessWithoutNullStreams | null = null;
  private udpSocket: dgram.Socket | null = null;
  private framePumpTimer: NodeJS.Timeout | null = null;

  private latestFrame: Buffer | null = null;
  private currentProfile: StreamEncodingProfile = getWebRtcEncodingProfile('balanced');
  private activeMode: PerformanceMode = 'balanced';
  private pipelineRunning = false;
  private frameSeq = 0;
  private droppedFrames = 0;
  private lastFrameTimestamp = 0;
  private waitingDrain = false;

  private viewers = new Map<string, ViewerPeer>();
  private onConnectionCountChange?: (connectedCount: number, totalViewers: number) => void;
  private onBridgeLog?: (level: 'INFO' | 'WARN' | 'ERROR', message: string) => void;

  setCallbacks(callbacks: {
    onConnectionCountChange?: (connectedCount: number, totalViewers: number) => void;
    onBridgeLog?: (level: 'INFO' | 'WARN' | 'ERROR', message: string) => void;
  }): void {
    this.onConnectionCountChange = callbacks.onConnectionCountChange;
    this.onBridgeLog = callbacks.onBridgeLog;
  }

  private emitLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
    this.onBridgeLog?.(level, message);
  }

  connectGrpc(port: number): boolean {
    const protoDir = path.resolve(appConfig.runtimeDir, 'emulator', 'lib');
    const protoFile = path.join(protoDir, 'emulator_controller.proto');
    if (!fs.existsSync(protoFile)) {
      return false;
    }

    if (this.grpcClient && this.grpcPort === port) {
      return true;
    }

    this.disconnectGrpc();
    const pkgDef = protoLoader.loadSync(protoFile, {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
      includeDirs: [protoDir],
    });
    const proto = grpc.loadPackageDefinition(pkgDef) as any;
    const ServiceCtor = proto?.android?.emulation?.control?.EmulatorController;
    if (!ServiceCtor) {
      return false;
    }

    this.grpcClient = new ServiceCtor(`127.0.0.1:${port}`, grpc.credentials.createInsecure(), {
      'grpc.max_receive_message_length': 32 * 1024 * 1024,
    });
    this.grpcPort = port;
    return true;
  }

  disconnectGrpc(): void {
    this.stopMediaPipeline();
    if (this.grpcClient) {
      try {
        this.grpcClient.close?.();
      } catch {
        // Ignore close error
      }
      this.grpcClient = null;
    }
    this.grpcPort = null;
  }

  async getStatus(timeoutMs = 2500): Promise<EmulatorStatusSnapshot | null> {
    if (!this.grpcClient) return null;
    return new Promise((resolve) => {
      const deadline = new Date(Date.now() + timeoutMs);
      this.grpcClient.getStatus({}, { deadline }, (err: any, res: any) => {
        if (err || !res) {
          resolve(null);
          return;
        }
        resolve({
          uptimeMs: Number(res.uptime ?? 0),
          booted: Boolean(res.booted),
          heartbeat: Number(res.heartbeat ?? 0),
          version: String(res.version ?? ''),
        });
      });
    });
  }

  async sendTouch(
    touches: Array<{ identifier: number; x: number; y: number; pressure: number }>
  ): Promise<boolean> {
    if (!this.grpcClient || touches.length === 0) return false;
    return new Promise((resolve) => {
      this.grpcClient.sendTouch(
        {
          display: 0,
          touches: touches.map((t) => ({
            identifier: Math.max(0, Math.min(9, Math.floor(t.identifier))),
            x: Math.max(0, Math.min(2800, Math.round(t.x))),
            y: Math.max(0, Math.min(1752, Math.round(t.y))),
            pressure: Math.max(0, Math.min(1024, Math.round(t.pressure))),
          })),
        },
        (err: any) => resolve(!err)
      );
    });
  }

  async sendKey(params: {
    key?: string;
    text?: string;
    eventType?: 'keydown' | 'keyup' | 'keypress';
  }): Promise<boolean> {
    if (!this.grpcClient) return false;
    return new Promise((resolve) => {
      this.grpcClient.sendKey(
        {
          key: params.key ?? '',
          text: params.text ?? '',
          eventType: params.eventType ?? 'keypress',
        },
        (err: any) => resolve(!err)
      );
    });
  }

  async setClipboard(text: string): Promise<boolean> {
    if (!this.grpcClient) return false;
    return new Promise((resolve) => {
      this.grpcClient.setClipboard({ text }, (err: any) => resolve(!err));
    });
  }

  async captureSingleFrameRgb(width: number, height: number): Promise<Buffer | null> {
    if (!this.grpcClient) return null;
    return new Promise((resolve) => {
      const deadline = new Date(Date.now() + 4000);
      this.grpcClient.getScreenshot(
        { format: 'RGB888', width, height, display: 0 },
        { deadline },
        (err: any, img: any) => {
          if (err || !img?.image || img.image.length !== width * height * 3) {
            resolve(null);
            return;
          }
          resolve(Buffer.from(img.image));
        }
      );
    });
  }

  isStreamingReady(): boolean {
    return this.pipelineRunning && this.latestFrame !== null;
  }

  getConnectedViewerCount(): number {
    let count = 0;
    for (const v of this.viewers.values()) {
      if (v.connected) count += 1;
    }
    return count;
  }

  getMetrics(): {
    streamingActive: boolean;
    hasFrame: boolean;
    frameSeq: number;
    droppedFrames: number;
    fps: number;
    bitrateKbps: number;
    connectedViewers: number;
  } {
    return {
      streamingActive: this.pipelineRunning,
      hasFrame: this.latestFrame !== null,
      frameSeq: this.frameSeq,
      droppedFrames: this.droppedFrames,
      fps: this.pipelineRunning && this.latestFrame ? this.currentProfile.fps : 0,
      bitrateKbps: this.pipelineRunning && this.latestFrame ? this.currentProfile.bitrateKbps : 0,
      connectedViewers: this.getConnectedViewerCount(),
    };
  }

  async ensureMediaPipeline(mode: PerformanceMode = this.activeMode): Promise<boolean> {
    if (!this.grpcClient) return false;
    if (this.pipelineRunning && this.activeMode === mode) {
      return true;
    }

    if (this.pipelineRunning && this.activeMode !== mode) {
      this.stopMediaPipeline();
    }

    this.activeMode = mode;
    this.currentProfile = getWebRtcEncodingProfile(mode);
    const { width, height, fps, bitrateKbps } = this.currentProfile;

    // Grab an initial frame if available before starting pipeline
    const initial = await this.captureSingleFrameRgb(width, height);
    if (initial) {
      this.latestFrame = initial;
      this.lastFrameTimestamp = Date.now();
    }

    const udp = dgram.createSocket('udp4');
    this.udpSocket = udp;

    const rtpPort = await new Promise<number>((resolve, reject) => {
      udp.once('error', reject);
      udp.bind(0, '127.0.0.1', () => {
        const addr = udp.address();
        if (typeof addr === 'object' && addr) {
          resolve(addr.port);
        } else {
          reject(new Error('Failed to bind local RTP intake UDP socket.'));
        }
      });
    });

    udp.on('message', (packet) => {
      if (this.viewers.size === 0) return;
      try {
        const rtp = RtpPacket.deSerialize(packet);
        for (const viewer of this.viewers.values()) {
          try {
            viewer.track.writeRtp(rtp);
          } catch {
            // Ignore transient write errors on closing peer
          }
        }
      } catch {
        // Ignore malformed RTP packet
      }
    });

    const ffmpegArgs = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgb24',
      '-video_size',
      `${width}x${height}`,
      '-framerate',
      String(fps),
      '-i',
      'pipe:0',
      '-c:v',
      'libvpx',
      '-b:v',
      `${bitrateKbps}k`,
      '-maxrate',
      `${bitrateKbps}k`,
      '-bufsize',
      `${bitrateKbps * 2}k`,
      '-deadline',
      'realtime',
      '-cpu-used',
      '8',
      '-lag-in-frames',
      '0',
      '-g',
      String(fps),
      '-keyint_min',
      String(fps),
      '-error-resilient',
      '1',
      '-an',
      '-f',
      'rtp',
      '-payload_type',
      '96',
      `rtp://127.0.0.1:${rtpPort}`,
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, { shell: false });
    this.ffmpegProc = ffmpeg;
    this.waitingDrain = false;

    ffmpeg.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        this.emitLog('WARN', `VP8 encoder: ${text}`);
      }
    });

    ffmpeg.on('close', (code) => {
      if (this.pipelineRunning) {
        this.emitLog('WARN', `FFmpeg WebRTC RTP encoder exited with code ${code ?? 'null'}.`);
        this.pipelineRunning = false;
      }
    });

    ffmpeg.stdin.on('drain', () => {
      this.waitingDrain = false;
    });

    // Subscribe to gRPC streamScreenshot for instant live updates from Android SurfaceFlinger
    this.startScreenshotStream(width, height);

    // Steady framerate feeder to ffmpeg so browser WebRTC stream receives continuous VP8 frames & keyframes
    const expectedBytes = width * height * 3;
    const intervalMs = Math.max(33, Math.round(1000 / fps));
    this.framePumpTimer = setInterval(() => {
      if (!this.pipelineRunning || !this.ffmpegProc || !this.latestFrame) return;
      if (this.latestFrame.length !== expectedBytes) return;
      if (this.waitingDrain) {
        this.droppedFrames += 1;
        return;
      }
      const ok = this.ffmpegProc.stdin.write(this.latestFrame);
      if (!ok) {
        this.waitingDrain = true;
      }
    }, intervalMs);
    this.framePumpTimer.unref();

    this.pipelineRunning = true;
    this.emitLog(
      'INFO',
      `Started Android 13 VP8 WebRTC media pipeline (${width}x${height} @ ${fps} fps, ${bitrateKbps} kbps).`
    );
    return true;
  }

  private startScreenshotStream(width: number, height: number): void {
    if (!this.grpcClient) return;
    if (this.screenshotStream) {
      try {
        this.screenshotStream.cancel?.();
      } catch {
        // Ignore cancel failure
      }
      this.screenshotStream = null;
    }

    const expectedBytes = width * height * 3;
    const stream = this.grpcClient.streamScreenshot({
      format: 'RGB888',
      width,
      height,
      display: 0,
    });
    this.screenshotStream = stream;

    stream.on('data', (img: any) => {
      const buf = img?.image as Buffer | undefined;
      if (buf && buf.length === expectedBytes) {
        this.latestFrame = buf;
        this.frameSeq = Number(img.seq ?? this.frameSeq + 1);
        this.lastFrameTimestamp = Date.now();
      }
    });

    stream.on('error', (err: any) => {
      if (!this.pipelineRunning) return;
      const msg = String(err?.message || '');
      if (!msg.includes('CANCELLED')) {
        this.emitLog('WARN', `Emulator streamScreenshot interrupted: ${msg}`);
        setTimeout(() => {
          if (this.pipelineRunning && this.grpcClient) {
            this.startScreenshotStream(this.currentProfile.width, this.currentProfile.height);
          }
        }, 1500);
      }
    });
  }

  stopMediaPipeline(): void {
    this.pipelineRunning = false;
    if (this.framePumpTimer) {
      clearInterval(this.framePumpTimer);
      this.framePumpTimer = null;
    }
    if (this.screenshotStream) {
      try {
        this.screenshotStream.cancel?.();
      } catch {
        // Ignore
      }
      this.screenshotStream = null;
    }
    if (this.ffmpegProc) {
      try {
        this.ffmpegProc.stdin.end();
        this.ffmpegProc.kill('SIGTERM');
      } catch {
        // Ignore
      }
      this.ffmpegProc = null;
    }
    if (this.udpSocket) {
      try {
        this.udpSocket.close();
      } catch {
        // Ignore
      }
      this.udpSocket = null;
    }
  }

  private notifyViewerChange(): void {
    this.onConnectionCountChange?.(this.getConnectedViewerCount(), this.viewers.size);
  }

  async handleViewerOffer(
    sessionId: string,
    guestId: string,
    offer: { type: 'offer'; sdp: string },
    sendSignal: (payload: Record<string, unknown>) => void
  ): Promise<void> {
    await this.closeViewer(sessionId);

    const pc = new RTCPeerConnection({
      codecs: { video: [useVP8()] },
    });
    const track = new MediaStreamTrack({ kind: 'video' });
    pc.addTrack(track);

    const peer: ViewerPeer = {
      sessionId,
      guestId,
      pc,
      track,
      connected: false,
    };
    this.viewers.set(sessionId, peer);

    pc.onIceCandidate.subscribe((candidate) => {
      if (candidate) {
        sendSignal({
          type: 'webrtc:ice',
          candidate: candidate.toJSON(),
        });
      }
    });

    pc.connectionStateChange.subscribe((state) => {
      const current = this.viewers.get(sessionId);
      if (!current) return;
      const isConnected = state === 'connected';
      if (current.connected !== isConnected) {
        current.connected = isConnected;
        this.notifyViewerChange();
      }
      if (state === 'failed' || state === 'closed') {
        void this.closeViewer(sessionId);
      }
    });

    await pc.setRemoteDescription(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    sendSignal({
      type: 'webrtc:answer',
      sdp: pc.localDescription,
    });
    this.notifyViewerChange();
  }

  async handleViewerIce(sessionId: string, candidate: any): Promise<void> {
    const peer = this.viewers.get(sessionId);
    if (!peer || !candidate) return;
    try {
      await peer.pc.addIceCandidate(candidate);
    } catch {
      // Ignore late or duplicate ICE candidate
    }
  }

  async closeViewer(sessionId: string): Promise<void> {
    const existing = this.viewers.get(sessionId);
    if (!existing) return;
    this.viewers.delete(sessionId);
    try {
      await existing.pc.close();
    } catch {
      // Ignore
    }
    this.notifyViewerChange();
  }

  async shutdownAll(): Promise<void> {
    for (const sessionId of Array.from(this.viewers.keys())) {
      await this.closeViewer(sessionId);
    }
    this.disconnectGrpc();
  }
}

export const webrtcBridge = new WebRtcVideoBridge();
