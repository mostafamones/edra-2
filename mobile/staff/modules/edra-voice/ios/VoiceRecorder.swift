import AVFoundation
import Foundation

/// Microphone → 48 kHz mono PCM → Opus packets, held in memory (five minutes at 32 kbit/s is about 1.2 MB) and
/// written as one Ogg Opus file when stopped. Capture stops by itself at the maximum duration. One at a time.
final class VoiceRecorder {
    private var engine: AVAudioEngine?
    private let encoder: OpusEncoder
    private let queue = DispatchQueue(label: "edra.voice.recorder")
    private let metricsLock = NSLock()
    private let target: AVAudioFormat
    private let maxSamples: Int
    private var converter: AVAudioConverter?
    private var packets: [Data] = []
    private var samples = 0
    private var tapped = false
    private var currentLevel = 0.0
    private var limit = false

    init(maxSeconds: Int) throws {
        guard let target = OpusCodec.pcmFormat(channels: 1) else { throw OpusCodecError.codecUnavailable }
        self.target = target
        self.maxSamples = max(1, maxSeconds) * 48_000
        self.encoder = try OpusEncoder(bitRate: 32_000)
    }

    var level: Double {
        metricsLock.lock(); defer { metricsLock.unlock() }
        return currentLevel
    }
    var elapsed: Double {
        metricsLock.lock(); defer { metricsLock.unlock() }
        return Double(samples) / OpusCodec.sampleRate
    }
    var reachedLimit: Bool {
        metricsLock.lock(); defer { metricsLock.unlock() }
        return limit
    }

    func start() throws {
        // expo-audio selects playAndRecord, but the input route may still be inactive.
        // Activate before creating the engine so it sees the negotiated microphone format.
        try AVAudioSession.sharedInstance().setActive(true)
        let engine = AVAudioEngine()
        self.engine = engine
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: target) else {
            throw OpusCodecError.conversion("no microphone input")
        }
        self.converter = converter
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            guard let self, let copy = buffer.copy() as? AVAudioPCMBuffer else { return }
            self.queue.async { self.consume(copy) }
        }
        tapped = true
        engine.prepare()
        try engine.start()
    }

    private func consume(_ buffer: AVAudioPCMBuffer) {
        guard !limit, let converter else { return }
        // Peak level of the first channel for the live meter.
        if let data = buffer.floatChannelData?[0] {
            var peak: Float = 0
            for i in 0..<Int(buffer.frameLength) { peak = max(peak, abs(data[i])) }
            metricsLock.lock()
            currentLevel = Double(min(1, peak))
            metricsLock.unlock()
        }
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * target.sampleRate / buffer.format.sampleRate) + 64
        guard let converted = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
        var given = false
        var failure: NSError?
        _ = converter.convert(to: converted, error: &failure) { _, status in
            if given { status.pointee = .noDataNow; return nil }
            given = true
            status.pointee = .haveData
            return buffer
        }
        guard converted.frameLength > 0, let channel = converted.int16ChannelData?[0] else { return }
        var count = Int(converted.frameLength)
        metricsLock.lock()
        if samples + count >= maxSamples {
            count = max(0, maxSamples - samples)
            limit = true
        }
        samples += count
        metricsLock.unlock()
        let chunk = Array(UnsafeBufferPointer(start: channel, count: count))
        if let out = try? encoder.push(chunk) { packets += out }
    }

    /// Stops capture and writes the Ogg Opus file; nil when nothing usable was recorded.
    func stop(to url: URL) throws -> Int? {
        halt()
        return try queue.sync {
            packets += (try? encoder.finish()) ?? []
            guard samples >= 24_000, !packets.isEmpty else { return nil } // under half a second
            let preSkip = encoder.primingFrames > 0 ? encoder.primingFrames : 312
            let data = OggOpus.write(channels: 1, preSkip: preSkip, packets: packets)
            try data.write(to: url, options: .atomic)
            packets = []
            return data.count
        }
    }

    func halt() {
        guard let engine else { return }
        if tapped {
            engine.inputNode.removeTap(onBus: 0)
            tapped = false
        }
        engine.stop()
        self.engine = nil
    }
}
