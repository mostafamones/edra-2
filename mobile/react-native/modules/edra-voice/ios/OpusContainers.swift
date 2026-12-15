import Foundation

/// Opus voice-note containers, read and written without third-party code. The server accepts only Opus in Ogg
/// (RFC 7845) or WebM, so iOS records Ogg Opus and decodes either for playback. Every reader is bounded and fails
/// closed: a file it does not fully understand is refused rather than guessed.
enum OpusContainerError: Error, Equatable {
    case tooLarge
    case malformed(String)
    case unsupported(String)
}

/// The Opus stream inside a container: its channel count, pre-skip and packets in order.
struct OpusStream: Equatable {
    var channels: Int
    var preSkip: Int
    var packets: [Data]
}

enum OpusLimits {
    /// Attachments are at most 25 MB.
    static let maxBytes = 25 * 1024 * 1024
    /// Voice notes are at most five minutes; 20 ms packets give 15,000. Allow shorter frames with headroom.
    static let maxPackets = 120_000
    /// Five minutes plus a little slack (in 48 kHz samples), for decoding.
    static let maxSamples = 48_000 * 330
}

/// Samples (48 kHz) in one Opus packet from its TOC byte (RFC 6716 §3.1–3.2), or nil when invalid.
func opusPacketSamples(_ packet: Data) -> Int? {
    guard let toc = packet.first else { return nil }
    let config = Int(toc >> 3)
    let frameTenths: Int // tenths of a millisecond
    if config < 12 { frameTenths = [100, 200, 400, 600][config % 4] }
    else if config < 16 { frameTenths = [100, 200][config % 2] }
    else { frameTenths = [25, 50, 100, 200][config % 4] }
    var frames: Int
    switch toc & 3 {
    case 0: frames = 1
    case 1, 2: frames = 2
    default:
        guard packet.count >= 2 else { return nil }
        frames = Int(packet[packet.startIndex + 1] & 0x3f)
    }
    let tenths = frameTenths * frames
    guard frames > 0, tenths <= 1200 else { return nil }
    return tenths * 48 / 10
}

// MARK: - Ogg

/// Ogg page CRC (polynomial 0x04c11db7, no reflection, initial 0), as RFC 3533 requires.
private let oggCRCTable: [UInt32] = (0..<256).map { index -> UInt32 in
    var crc = UInt32(index) << 24
    for _ in 0..<8 { crc = (crc & 0x8000_0000) != 0 ? (crc << 1) ^ 0x04c1_1db7 : crc << 1 }
    return crc
}

func oggCRC(_ bytes: [UInt8]) -> UInt32 {
    var crc: UInt32 = 0
    for byte in bytes { crc = (crc << 8) ^ oggCRCTable[Int(((crc >> 24) & 0xff) ^ UInt32(byte))] }
    return crc
}

enum OggOpus {
    /// One logical stream: OpusHead, OpusTags, then audio packets. Pages are checked (CRC, sequence, flags).
    static func read(_ data: Data) throws -> OpusStream {
        guard data.count <= OpusLimits.maxBytes else { throw OpusContainerError.tooLarge }
        let bytes = [UInt8](data)
        var at = 0, page = 0, serial: UInt32? = nil
        var packet: [UInt8] = [], open = false
        var packets: [Data] = []
        var head: [UInt8]? = nil, tags = false
        func u32(_ i: Int) -> UInt32 { UInt32(bytes[i]) | UInt32(bytes[i + 1]) << 8 | UInt32(bytes[i + 2]) << 16 | UInt32(bytes[i + 3]) << 24 }
        while at < bytes.count {
            guard at + 27 <= bytes.count, bytes[at..<at + 4].elementsEqual("OggS".utf8), bytes[at + 4] == 0 else { throw OpusContainerError.malformed("page header") }
            let flags = bytes[at + 5]
            guard ((flags & 2) != 0) == (page == 0), ((flags & 1) != 0) == open else { throw OpusContainerError.malformed("page flags") }
            let stream = u32(at + 14)
            if let serial, serial != stream { throw OpusContainerError.unsupported("several streams") }
            serial = stream
            guard Int(u32(at + 18)) == page else { throw OpusContainerError.malformed("page sequence") }
            let count = Int(bytes[at + 26])
            guard at + 27 + count <= bytes.count else { throw OpusContainerError.malformed("lacing table") }
            let laces = bytes[(at + 27)..<(at + 27 + count)]
            let bodyLength = laces.reduce(0) { $0 + Int($1) }
            let end = at + 27 + count + bodyLength
            guard end <= bytes.count else { throw OpusContainerError.malformed("truncated page") }
            var check = Array(bytes[at..<end])
            let stored = u32(at + 22)
            check[22] = 0; check[23] = 0; check[24] = 0; check[25] = 0
            guard oggCRC(check) == stored else { throw OpusContainerError.malformed("page checksum") }
            var body = at + 27 + count
            for lace in laces {
                packet.append(contentsOf: bytes[body..<(body + Int(lace))])
                body += Int(lace)
                open = true
                if lace < 255 {
                    if head == nil {
                        guard packet.count >= 19, packet[0..<8].elementsEqual("OpusHead".utf8) else { throw OpusContainerError.malformed("OpusHead") }
                        head = packet
                    } else if !tags {
                        guard packet.count >= 8, packet[0..<8].elementsEqual("OpusTags".utf8) else { throw OpusContainerError.malformed("OpusTags") }
                        tags = true
                    } else {
                        guard packets.count < OpusLimits.maxPackets, opusPacketSamples(Data(packet)) != nil else { throw OpusContainerError.malformed("audio packet") }
                        packets.append(Data(packet))
                    }
                    packet = []
                    open = false
                }
            }
            at = end
            page += 1
        }
        guard !open, let head, tags, !packets.isEmpty else { throw OpusContainerError.malformed("incomplete stream") }
        return try stream(fromHead: head, packets: packets)
    }

    /// Validates an OpusHead (version 1, mapping family 0: mono or stereo) and builds the stream.
    static func stream(fromHead head: [UInt8], packets: [Data]) throws -> OpusStream {
        guard head.count >= 19, head[0..<8].elementsEqual("OpusHead".utf8), head[8] & 0xf0 == 0 else { throw OpusContainerError.malformed("OpusHead") }
        let channels = Int(head[9])
        guard (1...2).contains(channels), head[18] == 0 else { throw OpusContainerError.unsupported("channel mapping") }
        return OpusStream(channels: channels, preSkip: Int(head[10]) | Int(head[11]) << 8, packets: packets)
    }

    static func head(channels: Int, preSkip: Int, inputRate: UInt32 = 48_000) -> [UInt8] {
        var out = Array("OpusHead".utf8)
        out.append(contentsOf: [1, UInt8(channels), UInt8(preSkip & 0xff), UInt8(preSkip >> 8)] as [UInt8])
        out.append(contentsOf: le32(inputRate))
        out.append(contentsOf: [0, 0, 0] as [UInt8]) // output gain 0, mapping family 0
        return out
    }

    static func tags(vendor: String = "Edra") -> [UInt8] {
        let v = Array(vendor.utf8)
        var out = Array("OpusTags".utf8)
        out.append(contentsOf: le32(UInt32(v.count)))
        out.append(contentsOf: v)
        out.append(contentsOf: le32(0))
        return out
    }

    /// A complete Ogg Opus file: header pages, then audio pages of up to `perPage` packets with end granules.
    static func write(channels: Int, preSkip: Int, packets: [Data], serial: UInt32 = UInt32.random(in: 1...UInt32.max), perPage: Int = 50) -> Data {
        var out = Data()
        var sequence: UInt32 = 0
        func page(_ items: [[UInt8]], granule: Int64, flags: UInt8) {
            var laces: [UInt8] = []
            var body: [UInt8] = []
            for item in items {
                var left = item.count
                while left >= 255 { laces.append(255); left -= 255 }
                laces.append(UInt8(left))
                body += item
            }
            var header: [UInt8] = Array("OggS".utf8)
            header.append(0)
            header.append(flags)
            header.append(contentsOf: le64(UInt64(bitPattern: granule)))
            header.append(contentsOf: le32(serial))
            header.append(contentsOf: le32(sequence))
            header.append(contentsOf: [0, 0, 0, 0] as [UInt8]) // checksum, filled below
            header.append(UInt8(laces.count))
            header.append(contentsOf: laces)
            var full = header + body
            let crc = oggCRC(full)
            full[22] = UInt8(crc & 0xff); full[23] = UInt8((crc >> 8) & 0xff); full[24] = UInt8((crc >> 16) & 0xff); full[25] = UInt8(crc >> 24)
            out.append(contentsOf: full)
            sequence += 1
        }
        page([head(channels: channels, preSkip: preSkip)], granule: 0, flags: 2)
        page([tags()], granule: 0, flags: 0)
        var granule = Int64(0)
        var index = 0
        while index < packets.count {
            // A page holds at most 255 lacing values.
            var items: [[UInt8]] = []
            var laces = 0
            while index < packets.count, items.count < perPage {
                let needed = packets[index].count / 255 + 1
                if laces + needed > 255, !items.isEmpty { break }
                items.append([UInt8](packets[index]))
                laces += needed
                granule += Int64(opusPacketSamples(packets[index]) ?? 960)
                index += 1
            }
            page(items, granule: granule, flags: index >= packets.count ? 4 : 0)
        }
        return out
    }
}

private func le32(_ value: UInt32) -> [UInt8] { [UInt8(value & 0xff), UInt8((value >> 8) & 0xff), UInt8((value >> 16) & 0xff), UInt8(value >> 24)] }
private func le64(_ value: UInt64) -> [UInt8] { (0..<8).map { UInt8((value >> (8 * UInt64($0))) & 0xff) } }

// MARK: - WebM

/// A single-track Matroska/WebM Opus stream (what browsers record): EBML header with doc type webm or matroska,
/// one A_OPUS audio track, SimpleBlocks or Blocks without lacing. Unknown-size Segment and Cluster are allowed;
/// encrypted, laced or multi-track files are refused.
enum WebMOpus {
    private static let ebml: UInt32 = 0x1a45dfa3, segment: UInt32 = 0x18538067, tracks: UInt32 = 0x1654ae6b, trackEntry: UInt32 = 0xae
    private static let cluster: UInt32 = 0x1f43b675, blockGroup: UInt32 = 0xa0, simpleBlock: UInt32 = 0xa3, block: UInt32 = 0xa1
    private static let masters: Set<UInt32> = [segment, 0x1549a966, tracks, trackEntry, cluster, blockGroup]
    private static let refused: Set<UInt32> = [0x6d80, 0xaf, 0xa2, 0x8e]

    static func read(_ data: Data) throws -> OpusStream {
        guard data.count <= OpusLimits.maxBytes else { throw OpusContainerError.tooLarge }
        let bytes = [UInt8](data)
        func vint(_ at: Int, id: Bool) throws -> (value: UInt64, length: Int, unknown: Bool) {
            guard at < bytes.count, bytes[at] != 0 else { throw OpusContainerError.malformed("vint") }
            let length = bytes[at].leadingZeroBitCount + 1
            guard at + length <= bytes.count, length <= (id ? 4 : 8) else { throw OpusContainerError.malformed("vint") }
            var value = UInt64(id ? bytes[at] : bytes[at] & (0xff >> length))
            var unknown = !id && value == UInt64(0xff >> length)
            for i in 1..<max(length, 1) where length > 1 {
                value = value << 8 | UInt64(bytes[at + i])
                unknown = unknown && bytes[at + i] == 0xff
            }
            return (value, length, unknown)
        }
        var at = 0, entries = 0, trackNumber: UInt64? = nil, trackType: UInt64? = nil, codec = "", docType = ""
        var codecPrivate: [UInt8]? = nil
        var packets: [Data] = []
        while at < bytes.count {
            let id = try vint(at, id: true)
            let size = try vint(at + id.length, id: false)
            let body = at + id.length + size.length
            let tag = UInt32(id.value)
            if at == 0, tag != ebml { throw OpusContainerError.malformed("not EBML") }
            if masters.contains(tag) {
                if size.unknown, tag != segment, tag != cluster { throw OpusContainerError.malformed("unknown size") }
                if tag == trackEntry { entries += 1; if entries > 1 { throw OpusContainerError.unsupported("several tracks") } }
                at = body
                continue
            }
            guard !size.unknown, body + Int(size.value) <= bytes.count else { throw OpusContainerError.malformed("truncated element") }
            if refused.contains(tag) { throw OpusContainerError.unsupported("encoded or laced content") }
            let end = body + Int(size.value)
            func uint() -> UInt64 { bytes[body..<end].reduce(0) { $0 << 8 | UInt64($1) } }
            switch tag {
            case ebml:
                var inner = body
                while inner < end {
                    let child = try vint(inner, id: true)
                    let childSize = try vint(inner + child.length, id: false)
                    let start = inner + child.length + childSize.length
                    guard !childSize.unknown, start + Int(childSize.value) <= end else { throw OpusContainerError.malformed("EBML header") }
                    if child.value == 0x4282 { docType = String(decoding: bytes[start..<(start + Int(childSize.value))], as: UTF8.self).trimmingCharacters(in: .controlCharacters) }
                    inner = start + Int(childSize.value)
                }
            case 0xd7:
                if trackNumber != nil { throw OpusContainerError.unsupported("several tracks") }
                trackNumber = uint()
            case 0x83: trackType = uint()
            case 0x86: codec = String(decoding: bytes[body..<end], as: UTF8.self).trimmingCharacters(in: .controlCharacters)
            case 0x63a2: codecPrivate = Array(bytes[body..<end])
            case simpleBlock, block:
                guard entries == 1, let trackNumber, trackType == 2, codec == "A_OPUS" else { throw OpusContainerError.unsupported("not a single Opus track") }
                let track = try vint(body, id: false)
                let header = body + track.length + 3
                guard track.value == trackNumber, header <= end else { throw OpusContainerError.malformed("block header") }
                guard bytes[header - 1] & 0x06 == 0 else { throw OpusContainerError.unsupported("laced block") }
                let packet = Data(bytes[header..<end])
                guard packets.count < OpusLimits.maxPackets, opusPacketSamples(packet) != nil else { throw OpusContainerError.malformed("audio packet") }
                packets.append(packet)
            default: break
            }
            at = end
        }
        guard docType == "webm" || docType == "matroska", entries == 1, !packets.isEmpty else { throw OpusContainerError.malformed("incomplete stream") }
        // Browsers store the OpusHead as CodecPrivate; without one, a mono stream with no pre-skip is assumed.
        if let codecPrivate { return try OggOpus.stream(fromHead: codecPrivate, packets: packets) }
        return OpusStream(channels: 1, preSkip: 0, packets: packets)
    }
}

/// Reads whichever container the bytes are (by magic), or throws.
func readOpusStream(_ data: Data) throws -> OpusStream {
    if data.starts(with: Array("OggS".utf8)) { return try OggOpus.read(data) }
    if data.starts(with: [0x1a, 0x45, 0xdf, 0xa3]) { return try WebMOpus.read(data) }
    throw OpusContainerError.unsupported("not Ogg or WebM")
}
