import ExpoModulesCore
import Foundation

/// iOS voice notes for concern messages: records Ogg Opus (the format the server accepts besides WebM Opus) and
/// turns a downloaded or recorded Ogg/WebM Opus note into a private PCM file AVPlayer can play. Files live in the
/// app cache; JS deletes them when they are no longer shown or sent.
public final class EdraVoiceModule: Module {
    private var recorder: VoiceRecorder?
    private var file: URL?

    public func definition() -> ModuleDefinition {
        Name("EdraVoice")

        Function("isSupported") { OpusCodec.opusFormat(channels: 1) != nil }

        AsyncFunction("start") { (maxSeconds: Int) -> String in
            self.discard()
            // Library/Caches/voice-notes: the folder the app clears of leftovers at startup.
            guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("voice-notes", isDirectory: true) else {
                throw Exception(name: "NO_CACHE", description: "No cache folder.")
            }
            try FileManager.default.createDirectory(at: caches, withIntermediateDirectories: true)
            let target = caches.appendingPathComponent("\(UUID().uuidString).ogg")
            let recorder = try VoiceRecorder(maxSeconds: maxSeconds)
            do {
                try recorder.start()
            } catch {
                recorder.halt()
                throw Exception(name: "START_FAILED", description: "Couldn't start recording.")
            }
            self.recorder = recorder
            self.file = target
            return target.absoluteString
        }

        Function("level") { self.recorder?.level ?? 0 }
        Function("elapsed") { self.recorder?.elapsed ?? 0 }
        Function("reachedLimit") { self.recorder?.reachedLimit ?? false }

        AsyncFunction("stop") { () -> [String: Any]? in
            guard let recorder = self.recorder, let file = self.file else { return nil }
            self.recorder = nil
            self.file = nil
            guard let bytes = try? recorder.stop(to: file) else {
                try? FileManager.default.removeItem(at: file)
                return nil
            }
            return ["uri": file.absoluteString, "bytes": Double(bytes)]
        }

        AsyncFunction("discard") { self.discard() }

        /// A playable copy of an Ogg or WebM Opus note: `<file>.caf` beside it (reused while it exists).
        AsyncFunction("playable") { (uri: String) -> [String: Any] in
            guard let source = URL(string: uri), source.isFileURL else { throw Exception(name: "BAD_URI", description: "Not a file.") }
            let target = source.appendingPathExtension("caf")
            do {
                guard let seconds = try OpusCodec.playableCopy(of: source, at: target) else { return ["uri": target.absoluteString] }
                return ["uri": target.absoluteString, "seconds": seconds]
            } catch {
                throw Exception(name: "UNPLAYABLE", description: "This voice note can't be played.")
            }
        }

        OnDestroy { self.discard() }
    }

    private func discard() {
        recorder?.halt()
        recorder = nil
        if let file {
            try? FileManager.default.removeItem(at: file)
            try? FileManager.default.removeItem(at: file.appendingPathExtension("caf"))
        }
        file = nil
    }
}
