import AVFoundation
import Foundation

/// Opus encoding and decoding through the system codec (AudioToolbox's Opus, iOS 11+), with bounded buffers.
enum OpusCodecError: Error {
    case codecUnavailable
    case conversion(String)
    case tooLong
    case sourceGone
}

enum OpusCodec {
    static let sampleRate = 48_000.0
    static let frames: AVAudioFrameCount = 960 // 20 ms

    static func opusFormat(channels: Int, framesPerPacket: UInt32 = 960) -> AVAudioFormat? {
        var description = AudioStreamBasicDescription(
            mSampleRate: sampleRate, mFormatID: kAudioFormatOpus, mFormatFlags: 0, mBytesPerPacket: 0,
            mFramesPerPacket: framesPerPacket, mBytesPerFrame: 0, mChannelsPerFrame: UInt32(channels), mBitsPerChannel: 0, mReserved: 0)
        return AVAudioFormat(streamDescription: &description)
    }

    static func pcmFormat(channels: Int) -> AVAudioFormat? {
        AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: AVAudioChannelCount(channels), interleaved: true)
    }

    /// Decodes the stream to 16-bit PCM in a CAF file (playable by AVPlayer). Returns the duration in seconds.
    @discardableResult
    static func decode(_ stream: OpusStream, to url: URL) throws -> Double {
        // A fixed packet size is declared when every packet has it (the usual 20 ms); otherwise each packet names
        // its own frame count.
        let sizes = stream.packets.map { opusPacketSamples($0) ?? 0 }
        let total = sizes.reduce(0, +)
        guard total <= OpusLimits.maxSamples else { throw OpusCodecError.tooLong }
        let fixed = Set(sizes).count == 1 ? UInt32(sizes[0]) : 0
        guard let input = opusFormat(channels: stream.channels, framesPerPacket: fixed), let output = pcmFormat(channels: stream.channels),
              let converter = AVAudioConverter(from: input, to: output) else { throw OpusCodecError.codecUnavailable }
        try? FileManager.default.removeItem(at: url)
        let file = try AVAudioFile(forWriting: url, settings: output.settings, commonFormat: .pcmFormatInt16, interleaved: true)
        var index = 0
        var written = 0
        let maxPacket = stream.packets.map(\.count).max() ?? 1
        while true {
            guard let buffer = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: 5760) else { throw OpusCodecError.conversion("buffer") }
            var failure: NSError?
            let status = converter.convert(to: buffer, error: &failure) { _, outStatus in
                guard index < stream.packets.count else {
                    outStatus.pointee = .endOfStream
                    return nil
                }
                let packet = stream.packets[index]
                let compressed = AVAudioCompressedBuffer(format: input, packetCapacity: 1, maximumPacketSize: max(maxPacket, 1))
                packet.withUnsafeBytes { raw in
                    if let base = raw.baseAddress { compressed.data.copyMemory(from: base, byteCount: packet.count) }
                }
                compressed.packetDescriptions?.pointee = AudioStreamPacketDescription(
                    mStartOffset: 0, mVariableFramesInPacket: fixed == 0 ? UInt32(sizes[index]) : 0, mDataByteSize: UInt32(packet.count))
                compressed.packetCount = 1
                compressed.byteLength = UInt32(packet.count)
                index += 1
                outStatus.pointee = .haveData
                return compressed
            }
            if status == .error { throw OpusCodecError.conversion(failure?.localizedDescription ?? "decode") }
            if buffer.frameLength > 0 {
                try file.write(from: buffer)
                written += Int(buffer.frameLength)
                guard written <= OpusLimits.maxSamples + 48_000 else { throw OpusCodecError.tooLong }
            }
            if status == .endOfStream || (status == .inputRanDry && index >= stream.packets.count) { break }
        }
        return Double(written) / sampleRate
    }

    /// Encodes interleaved 16-bit mono PCM at 48 kHz into 20 ms Opus packets (tests and offline encoding).
    /// A playable copy of an Ogg or WebM Opus file at `target`, reused while it exists (nil seconds then). The copy is
    /// decoded into a private temporary file and published only while the source still exists, so a note deleted during
    /// decoding (discarded, conversation closed, downloads cleared) leaves nothing behind, and a concurrent call never
    /// sees a half-written copy. `beforePublish` is a test seam.
    static func playableCopy(of source: URL, at target: URL, beforePublish: () -> Void = {}) throws -> Double? {
        let files = FileManager.default
        if files.fileExists(atPath: target.path) { return nil }
        let partial = target.deletingLastPathComponent().appendingPathComponent(".\(UUID().uuidString).partial.caf")
        defer { try? files.removeItem(at: partial) }
        let data = try Data(contentsOf: source, options: .mappedIfSafe)
        let seconds = try decode(readOpusStream(data), to: partial)
        beforePublish()
        guard files.fileExists(atPath: source.path) else { throw OpusCodecError.sourceGone }
        if files.fileExists(atPath: target.path) { return nil }
        do { try files.moveItem(at: partial, to: target) } catch {
            if files.fileExists(atPath: target.path) { return nil }
            throw error
        }
        // Deleted between the check and the move: take the copy with it.
        guard files.fileExists(atPath: source.path) else {
            try? files.removeItem(at: target)
            throw OpusCodecError.sourceGone
        }
        return seconds
    }

    static func encode(pcm: [Int16], bitRate: Int = 32_000) throws -> (packets: [Data], primingFrames: Int) {
        let encoder = try OpusEncoder(bitRate: bitRate)
        var packets: [Data] = []
        var offset = 0
        while offset < pcm.count {
            let chunk = Array(pcm[offset..<min(pcm.count, offset + 4800)])
            packets += try encoder.push(chunk)
            offset += chunk.count
        }
        packets += try encoder.finish()
        return (packets, encoder.primingFrames)
    }
}

/// Streaming PCM (48 kHz mono Int16) → Opus packets. Partial frames wait inside the converter between pushes.
final class OpusEncoder {
    private let converter: AVAudioConverter
    private let pcm: AVAudioFormat
    private let opus: AVAudioFormat
    private var pending: [AVAudioPCMBuffer] = []
    private var ended = false

    init(bitRate: Int) throws {
        guard let pcm = OpusCodec.pcmFormat(channels: 1), let opus = OpusCodec.opusFormat(channels: 1),
              let converter = AVAudioConverter(from: pcm, to: opus) else { throw OpusCodecError.codecUnavailable }
        converter.bitRate = bitRate
        self.pcm = pcm
        self.opus = opus
        self.converter = converter
    }

    var primingFrames: Int { Int(converter.primeInfo.leadingFrames) }

    func push(_ samples: [Int16]) throws -> [Data] {
        guard !samples.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: pcm, frameCapacity: AVAudioFrameCount(samples.count)) else { return [] }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { source in
            buffer.int16ChannelData![0].update(from: source.baseAddress!, count: samples.count)
        }
        pending.append(buffer)
        return try drain()
    }

    func finish() throws -> [Data] {
        ended = true
        return try drain()
    }

    private func drain() throws -> [Data] {
        var out: [Data] = []
        while true {
            let compressed = AVAudioCompressedBuffer(format: opus, packetCapacity: 16, maximumPacketSize: max(converter.maximumOutputPacketSize, 1500))
            var failure: NSError?
            let status = converter.convert(to: compressed, error: &failure) { [weak self] _, outStatus in
                guard let self else { outStatus.pointee = .endOfStream; return nil }
                if !self.pending.isEmpty {
                    outStatus.pointee = .haveData
                    return self.pending.removeFirst()
                }
                outStatus.pointee = self.ended ? .endOfStream : .noDataNow
                return nil
            }
            if status == .error { throw OpusCodecError.conversion(failure?.localizedDescription ?? "encode") }
            for i in 0..<Int(compressed.packetCount) {
                guard let description = compressed.packetDescriptions?[i] else { continue }
                let start = compressed.data.advanced(by: Int(description.mStartOffset))
                out.append(Data(bytes: start, count: Int(description.mDataByteSize)))
            }
            if compressed.packetCount == 0 || status == .endOfStream || status == .inputRanDry { break }
        }
        return out
    }
}
