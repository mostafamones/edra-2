// Container checks that need no audio codec (run anywhere Swift runs, e.g. Linux CI):
//   swiftc -o /tmp/edra-voice-containers ../../ios/OpusContainers.swift main.swift && /tmp/edra-voice-containers <out-dir>
// Writes generated Ogg/WebM files to <out-dir> so the server's probe can check them.
import Foundation

var failures = 0
func check(_ condition: @autoclosure () -> Bool, _ message: String) {
    if condition() { print("ok   \(message)") } else { print("FAIL \(message)"); failures += 1 }
}
let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : NSTemporaryDirectory())

// 20 ms packets: TOC config 1 (SILK NB 20 ms), code 0, with varied payloads (one over 255 bytes to test lacing).
func packet(_ i: Int) -> Data {
    let length: Int = i == 7 ? 600 : 40 + i % 30
    var bytes: [UInt8] = [0x08]
    for n in 0..<length { bytes.append(UInt8((n + i) & 0xff)) }
    return Data(bytes)
}
let packets: [Data] = (0..<150).map(packet)
check(packets.allSatisfy { opusPacketSamples($0) == 960 }, "TOC parser reads 20 ms packets")
check(opusPacketSamples(Data([0x0b, 0x03])) == 2880, "code 3 packets count their frames")
check(opusPacketSamples(Data([0x0b])) == nil, "a code 3 packet without its count byte is refused")

let ogg = OggOpus.write(channels: 1, preSkip: 312, packets: packets, serial: 0x1234)
try! ogg.write(to: out.appendingPathComponent("edra-containers.ogg"))
do {
    let read = try OggOpus.read(ogg)
    check(read == OpusStream(channels: 1, preSkip: 312, packets: packets), "Ogg round trip")
} catch { check(false, "Ogg read threw \(error)") }
// The first page's checksum matches the RFC 3533 algorithm (recomputed independently with the stored bytes zeroed).
var first = [UInt8](ogg.prefix(27 + 1 + 19))
let stored = UInt32(first[22]) | UInt32(first[23]) << 8 | UInt32(first[24]) << 16 | UInt32(first[25]) << 24
first[22] = 0; first[23] = 0; first[24] = 0; first[25] = 0
check(oggCRC(first) == stored, "page checksum")
check(oggCRC(Array("123456789".utf8)) == 0x89a1897f, "CRC-32/MPEG-2 style check value")
var corrupt = ogg; corrupt[corrupt.count - 3] ^= 0x55
check((try? OggOpus.read(corrupt)) == nil, "corrupted page refused")
check((try? OggOpus.read(ogg.prefix(ogg.count - 1))) == nil, "truncated file refused")
check((try? OggOpus.read(Data(count: 10))) == nil, "garbage refused")
let stereo = OggOpus.write(channels: 2, preSkip: 0, packets: packets)
check((try? OggOpus.read(stereo))?.channels == 2, "stereo head accepted")

// WebM (as a browser's MediaRecorder writes it, with unknown-size Segment and Cluster).
func vsize(_ n: Int) -> [UInt8] {
    var out: [UInt8] = [0x01, 0, 0, 0]
    for shift in [24, 16, 8, 0] { out.append(UInt8((n >> shift) & 0xff)) }
    return out
}
func el(_ id: [UInt8], _ body: [UInt8]) -> [UInt8] {
    var out = id
    out.append(contentsOf: vsize(body.count))
    out.append(contentsOf: body)
    return out
}
func cat(_ parts: [UInt8]...) -> [UInt8] { parts.flatMap { $0 } }
let ascii: (String) -> [UInt8] = { Array($0.utf8) }
let unknown: [UInt8] = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
let header: [UInt8] = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], ascii("webm")))
let entry: [UInt8] = cat(el([0xd7], [1]), el([0x83], [2]), el([0x86], ascii("A_OPUS")), el([0x63, 0xa2], OggOpus.head(channels: 1, preSkip: 312)))
var webm: [UInt8] = header
webm += cat([0x18, 0x53, 0x80, 0x67], unknown)
webm += el([0x16, 0x54, 0xae, 0x6b], el([0xae], entry))
webm += cat([0x1f, 0x43, 0xb6, 0x75], unknown, el([0xe7], [0]))
for (i, p) in packets.enumerated() {
    let time: Int = i * 20
    let block: [UInt8] = cat([0x81, UInt8((time >> 8) & 0xff), UInt8(time & 0xff), 0x80], [UInt8](p))
    webm += el([0xa3], block)
}
let webmData = Data(webm)
try! webmData.write(to: out.appendingPathComponent("edra-containers.webm"))
do {
    let read = try readOpusStream(webmData)
    check(read == OpusStream(channels: 1, preSkip: 312, packets: packets), "WebM read")
} catch { check(false, "WebM read threw \(error)") }
// A laced SimpleBlock (flags 0x02) is refused.
func single(codec: String, blockFlags: UInt8) -> Data {
    let track: [UInt8] = el([0x16, 0x54, 0xae, 0x6b], el([0xae], cat(el([0xd7], [1]), el([0x83], [2]), el([0x86], ascii(codec)))))
    let cluster: [UInt8] = el([0x1f, 0x43, 0xb6, 0x75], cat(el([0xe7], [0]), el([0xa3], [0x81, 0, 0, blockFlags, 0x08, 1, 2])))
    return Data(cat(header, el([0x18, 0x53, 0x80, 0x67], cat(track, cluster))))
}
check((try? readOpusStream(single(codec: "A_OPUS", blockFlags: 0x80))) != nil, "minimal WebM accepted")
check((try? readOpusStream(single(codec: "A_OPUS", blockFlags: 0x82))) == nil, "laced WebM block refused")
check((try? readOpusStream(single(codec: "A_VORBIS", blockFlags: 0x80))) == nil, "non-Opus WebM refused")

print(failures == 0 ? "all passed" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
