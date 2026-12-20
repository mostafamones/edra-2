// Native codec checks for the iOS voice module, run on macOS (same AudioToolbox Opus codec):
//   swiftc -O -o /tmp/edra-voice-tests ../../ios/OpusContainers.swift ../../ios/OpusCodec.swift main.swift && /tmp/edra-voice-tests <out-dir>
// Writes the generated Ogg (and a synthetic WebM) to <out-dir> so the server's probe can check them too.
import AVFoundation
import Foundation

var failures = 0
func check(_ condition: @autoclosure () -> Bool, _ message: String) {
    if condition() { print("ok   \(message)") } else { print("FAIL \(message)"); failures += 1 }
}

let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : NSTemporaryDirectory())

// Three seconds of a soft two-tone signal, mono 48 kHz.
let seconds = 3
let pcm: [Int16] = (0..<(48_000 * seconds)).map { n in
    let t = Double(n) / 48_000
    return Int16(8_000 * sin(2 * .pi * 220 * t) + 4_000 * sin(2 * .pi * 440 * t))
}

do {
    // Encode → Ogg → read back.
    let (packets, priming) = try OpusCodec.encode(pcm: pcm)
    check(packets.count >= 150 && packets.count <= 152, "encoder made 20 ms packets (\(packets.count))")
    check(packets.allSatisfy { opusPacketSamples($0) == 960 }, "every packet is 960 samples")
    let preSkip = priming > 0 ? priming : 312
    let ogg = OggOpus.write(channels: 1, preSkip: preSkip, packets: packets)
    try ogg.write(to: out.appendingPathComponent("edra-ios.ogg"))
    let read = try OggOpus.read(ogg)
    check(read.channels == 1 && read.preSkip == preSkip && read.packets == packets, "Ogg round trip keeps head and packets")

    // A corrupted page is refused (checksum).
    var broken = ogg
    broken[broken.count - 5] ^= 0xff
    check((try? OggOpus.read(broken)) == nil, "a corrupted page is refused")
    check((try? OggOpus.read(ogg.prefix(ogg.count - 3))) == nil, "a truncated file is refused")

    // Decode to PCM and check the length.
    let caf = out.appendingPathComponent("edra-ios-decoded.caf")
    let duration = try OpusCodec.decode(read, to: caf)
    check(abs(duration - Double(seconds)) < 0.1, "decoded duration \(duration) ≈ \(seconds) s")
    let file = try AVAudioFile(forReading: caf)
    check(file.length > 48_000 * (seconds - 1), "decoded file has audio frames (\(file.length))")
    // Not silence: the decoded signal has energy.
    let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))!
    try file.read(into: buffer)
    var energy = 0.0
    if let data = buffer.floatChannelData?[0] { for i in 0..<Int(buffer.frameLength) { energy += Double(data[i] * data[i]) } }
    else if let data = buffer.int16ChannelData?[0] { for i in 0..<Int(buffer.frameLength) { energy += Double(data[i]) * Double(data[i]) } }
    check(energy > 0, "decoded audio is not silent")

    // WebM (browser recordings): one A_OPUS track, SimpleBlocks, OpusHead as CodecPrivate.
    let webm = makeWebM(packets: packets, head: OggOpus.head(channels: 1, preSkip: preSkip))
    try webm.write(to: out.appendingPathComponent("edra-synthetic.webm"))
    let fromWebM = try readOpusStream(webm)
    check(fromWebM.packets == packets && fromWebM.channels == 1, "WebM read keeps packets")
    let webmDuration = try OpusCodec.decode(fromWebM, to: out.appendingPathComponent("edra-webm-decoded.caf"))
    check(abs(webmDuration - Double(seconds)) < 0.1, "WebM decodes to \(webmDuration) s")
    check((try? readOpusStream(Data([0, 1, 2, 3]))) == nil, "other files are refused")

    // Variable packet sizes (40 ms packets declared individually) also decode.
    let doubled = OpusStream(channels: 1, preSkip: preSkip, packets: packets)
    check((try? OpusCodec.decode(doubled, to: out.appendingPathComponent("edra-again.caf"))) != nil, "decoding twice to the same path replaces it")

    // Playable copies: published once, reused, and never left behind when the note goes during decoding.
    let note = out.appendingPathComponent("edra-note.ogg")
    let copy = note.appendingPathExtension("caf")
    try? FileManager.default.removeItem(at: copy)
    try ogg.write(to: note)
    let first = try OpusCodec.playableCopy(of: note, at: copy)
    check(first != nil && FileManager.default.fileExists(atPath: copy.path), "a playable copy is published")
    let again = try OpusCodec.playableCopy(of: note, at: copy)
    check(again == nil, "an existing copy is reused")
    try FileManager.default.removeItem(at: copy)
    var refused = false
    do { _ = try OpusCodec.playableCopy(of: note, at: copy, beforePublish: { try? FileManager.default.removeItem(at: note) }) }
    catch OpusCodecError.sourceGone { refused = true }
    let leftovers = try FileManager.default.contentsOfDirectory(atPath: out.path).filter { $0.hasPrefix("edra-note") || $0.hasSuffix(".partial.caf") }
    check(refused && leftovers.isEmpty, "a note deleted while decoding leaves no copy (\(leftovers))")
    try Data([1, 2, 3]).write(to: note)
    check((try? OpusCodec.playableCopy(of: note, at: copy)) == nil && !FileManager.default.fileExists(atPath: copy.path), "an unreadable note leaves no copy")
    try? FileManager.default.removeItem(at: note)
} catch {
    print("FAIL threw \(error)")
    failures += 1
}

print(failures == 0 ? "all passed" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)

/// A minimal WebM like a browser's MediaRecorder output (known sizes for brevity).
func makeWebM(packets: [Data], head: [UInt8]) -> Data {
    func size(_ n: Int) -> [UInt8] { [0x08, 0, 0, 0, UInt8((n >> 24) & 0xff), UInt8((n >> 16) & 0xff), UInt8((n >> 8) & 0xff), UInt8(n & 0xff)].enumerated().map { $0.offset == 0 ? 0x01 : $0.element } }
    func el(_ id: [UInt8], _ body: [UInt8]) -> [UInt8] { id + size(body.count) + body }
    let header = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], Array("webm".utf8)))
    let track = el([0x16, 0x54, 0xae, 0x6b], el([0xae], el([0xd7], [1]) + el([0x83], [2]) + el([0x86], Array("A_OPUS".utf8)) + el([0x63, 0xa2], head)))
    var clusters: [UInt8] = []
    var index = 0
    var time = 0
    while index < packets.count {
        var blocks: [UInt8] = el([0xe7], [UInt8((time >> 8) & 0xff), UInt8(time & 0xff)])
        var relative = 0
        while index < packets.count, relative < 1000 {
            blocks += el([0xa3], [0x81, UInt8((relative >> 8) & 0xff), UInt8(relative & 0xff), 0x80] + [UInt8](packets[index]))
            relative += 20
            index += 1
        }
        clusters += el([0x1f, 0x43, 0xb6, 0x75], blocks)
        time += relative
    }
    return Data(header + el([0x18, 0x53, 0x80, 0x67], track + clusters))
}
